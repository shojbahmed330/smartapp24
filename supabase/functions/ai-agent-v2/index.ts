// ═══════════════════════════════════════════════════════════════════════════
// AI AGENT V2 — Background-job orchestrator (planner → executor)
// ═══════════════════════════════════════════════════════════════════════════
// HOW IT WORKS NOW (option C — queue + background worker):
//
//   1. Client POSTs message → we create an `agent_runs` row, kick off the
//      planner+executor inside `EdgeRuntime.waitUntil`, and IMMEDIATELY
//      return `{ run_id }`. The HTTP request closes in <1s, so no streaming
//      timeout / nested-fetch hangs.
//   2. The background task appends every event into `agent_runs.events`
//      (jsonb array) and bumps `last_event_seq`. RLS already restricts the
//      row to the owning user.
//   3. The client subscribes to Supabase Realtime on `agent_runs` (filtered
//      by id) and replays new events from `payload.new.events`. Frontend
//      converts those to the same `AgentEvent` type the v1 SSE stream emits,
//      so existing UI keeps working unchanged.
//
// This eliminates the "Agent stream closed unexpectedly" error caused by
// edge→edge nested fetches exceeding wall-clock / CPU limits.
// ═══════════════════════════════════════════════════════════════════════════

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const PRIMARY_MODEL = "google/gemini-2.5-flash";
const FALLBACK_EXECUTOR_MODEL = "google/gemini-2.5-flash";
const PLANNER_MODEL = "google/gemini-2.5-flash";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY");

const MAX_RETRIES = 1;
// Do not abort code-generation at ~2 minutes. The screenshot error
// "The signal has been aborted" was caused by this local AbortController, not
// by Kimi itself. Paid Supabase Edge workers can run up to ~400s, so keep a
// safety margin while still publishing a clean terminal error if it overruns.
const EXECUTOR_TOTAL_TIMEOUT_MS = 360_000;
const EXECUTOR_IDLE_HEARTBEAT_MS = 15_000;
const EXECUTOR_FIRST_EVENT_TIMEOUT_MS = 60_000;
const EXECUTOR_NEXT_EVENT_TIMEOUT_MS = 75_000;
const EXECUTOR_IDLE_NOTICE_MS = 30_000;
const PLANNER_TIMEOUT_MS = 8_000;

// ───────────────────────── Plan types ─────────────────────────
type PlanStep = {
  id: string;
  title: string;
  description: string;
  agent: "frontend" | "backend" | "design" | "general";
  parallelizable: boolean;
  depends_on: string[];
};
type Plan = {
  intent: string;
  scope: "scratch_build" | "edit" | "fix" | "refactor" | "discussion";
  steps: PlanStep[];
  notes: string;
};

function detectScope(request: string, isEmpty: boolean): Plan["scope"] {
  const m = request.toLowerCase();
  const hasExplicitFix = /(^|[\s.,!?])(fix|bug|error|crash|broken|hang|stuck)(?=$|[\s.,!?])|somossa|সমস্যা|ঠিক কর|thik kor/i.test(m);
  const hasBuildIntent = /(^|[\s.,!?])(create|build|make|generate|new)(?=$|[\s.,!?]).*(app|website|tool|page|screen)|বানাও|তৈরি/i.test(m);
  if (isEmpty && (hasBuildIntent || !hasExplicitFix)) return "scratch_build";
  if (hasExplicitFix) return "fix";
  if (/(^|[\s.,!?])(refactor|cleanup|optimi[sz]e)(?=$|[\s.,!?])/i.test(m)) return "refactor";
  return "edit";
}

function generateLocalPlan(opts: {
  userMessage: string;
  fileTree: string[];
  isEmpty: boolean;
}): Plan {
  const request = opts.userMessage.trim();
  const scope = detectScope(request, opts.isEmpty);
  const steps: PlanStep[] = scope === "discussion" ? [] : [
    {
      id: "s1",
      title: scope === "scratch_build" ? "Build the requested app" : scope === "fix" ? "Find and fix the issue" : "Apply the requested changes",
      description: scope === "scratch_build"
        ? "Generate all required files (routes, pages, components, styles) for the new app from scratch and ensure it runs."
        : scope === "fix"
        ? "Locate the root cause, apply the minimal fix, and confirm the issue is resolved."
        : "Make the requested file changes and keep the implementation complete and verifiable.",
      agent: "general",
      parallelizable: false,
      depends_on: [],
    },
    {
      id: "s2",
      title: "Validate the result",
      description: "Run the available project validation/type checks and fix any blocking errors before finishing.",
      agent: "general",
      parallelizable: false,
      depends_on: ["s1"],
    },
  ];
  return {
    intent: request,
    scope,
    steps,
    notes: "Planner is deterministic to avoid spending the Edge Function time budget before code generation starts.",
  };
}

async function generatePlannerPlan(opts: {
  userMessage: string;
  fileTree: string[];
  isEmpty: boolean;
}): Promise<Plan> {
  const fallback = generateLocalPlan(opts);
  if (!OPENROUTER_API_KEY) return fallback;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PLANNER_TIMEOUT_MS);
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://lovable.dev",
        "X-Title": "Lovable Agent Planner",
      },
      body: JSON.stringify({
        model: PLANNER_MODEL,
        messages: [
          { role: "system", content: "Return ONLY a compact JSON plan: { intent, scope, steps:[{id,title,description,agent,parallelizable,depends_on}], notes }. scope ∈ scratch_build|edit|fix|refactor|discussion. EVERY step MUST have a concrete, specific description (min 30 chars) explaining what files/features will be built — never placeholder text. Do not infer 'fix' from words like 'fixed/fixing' unless the user is repairing a bug." },
          { role: "user", content: JSON.stringify({ request: opts.userMessage, isEmpty: opts.isEmpty, files: opts.fileTree.slice(0, 120) }) },
        ],
        response_format: { type: "json_object" },
        temperature: 0,
        max_tokens: 800,
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return fallback;
    const json = await res.json();
    const parsed = JSON.parse(json?.choices?.[0]?.message?.content ?? "{}");
    const scope = ["scratch_build", "edit", "fix", "refactor", "discussion"].includes(parsed.scope)
      ? parsed.scope as Plan["scope"]
      : fallback.scope;

    // Only accept LLM steps when they contain meaningful, populated descriptions.
    // Otherwise (empty/short/missing description) fall back to the deterministic
    // local plan so the UI never shows "Complete this part of the request." rows.
    const rawSteps = Array.isArray(parsed.steps) ? parsed.steps.slice(0, 5) : [];
    const usableSteps = rawSteps
      .map((s: any, i: number) => ({
        id: String(s?.id || `s${i + 1}`),
        title: String(s?.title || "").trim().slice(0, 80),
        description: String(s?.description || "").trim().slice(0, 220),
        agent: ["frontend", "backend", "design", "general"].includes(s?.agent) ? s.agent : "general",
        parallelizable: Boolean(s?.parallelizable),
        depends_on: Array.isArray(s?.depends_on) ? s.depends_on.map(String) : [],
      }))
      .filter((s: PlanStep) => s.title.length >= 20 && s.description.length >= 50);

    const steps: PlanStep[] = usableSteps.length > 0 ? usableSteps : fallback.steps;

    return {
      intent: String(parsed.intent || fallback.intent).slice(0, 500),
      scope,
      steps,
      notes: String(parsed.notes || fallback.notes).slice(0, 300),
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

function buildPlanPreamble(plan: Plan): string {
  if (plan.scope === "discussion" || plan.steps.length === 0) return "";
  const lines = [
    `## V2 Orchestrator Plan (follow this — adjust only if you find new info)`,
    `**Intent:** ${plan.intent}`,
    `**Scope:** ${plan.scope}`,
    `**Steps:**`,
    ...plan.steps.map((s, i) => `${i + 1}. **${s.title}** [${s.agent}] — ${s.description}` + (s.parallelizable ? " (parallelizable)" : "")),
  ];
  if (plan.notes) lines.push(`**Notes:** ${plan.notes}`);
  return lines.join("\n");
}

// ───────────────────────── Event publisher ─────────────────────────
// Appends an event into agent_runs.events. Realtime UPDATE fires →
// frontend picks it up. We bump last_event_seq for ordering.
function makePublisher(admin: SupabaseClient, runId: string) {
  let seq = 0;
  // Serialise writes — append is read-modify-write, so concurrent calls
  // could lose events. A simple promise chain prevents that.
  let chain: Promise<void> = Promise.resolve();
  return (event: any) => {
    const mySeq = seq++;
    chain = chain.then(async () => {
      try {
        const { data: row } = await admin
          .from("agent_runs")
          .select("events")
          .eq("id", runId)
          .single();
        const cur = Array.isArray(row?.events) ? row!.events : [];
        const next = [...cur, { ...event, seq: mySeq, ts: Date.now() }];
        await admin
          .from("agent_runs")
          .update({ events: next, last_event_seq: mySeq, updated_at: new Date().toISOString() })
          .eq("id", runId);
      } catch (e) {
        console.error("[v2] publish failed", e);
      }
    });
    return chain;
  };
}

async function updateRun(admin: SupabaseClient, runId: string, patch: Record<string, unknown>) {
  try {
    await admin.from("agent_runs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", runId);
  } catch (e) { console.error("[v2] updateRun failed", e); }
}

// ───────────────────────── Executor (calls v1 ai-agent) ─────────────────────────
async function runExecutor(opts: {
  admin: SupabaseClient;
  runId: string;
  authToken: string;
  body: Record<string, unknown>;
  publish: (e: any) => Promise<void>;
  suppressTerminalErrors?: boolean;
}): Promise<{ sawError: boolean; errorMsg?: string }> {
  const url = `${SUPABASE_URL}/functions/v1/ai-agent`;
  let res: Response;
  const startedAt = Date.now();
  const ctrl = new AbortController();
  const totalTimer = setTimeout(() => ctrl.abort(), EXECUTOR_TOTAL_TIMEOUT_MS);
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.authToken}`,
        apikey: SUPABASE_ANON_KEY,
      },
      body: JSON.stringify(opts.body),
      signal: ctrl.signal,
    });
  } catch (e: any) {
    clearTimeout(totalTimer);
    const msg = `Executor invocation error: ${e?.name === "AbortError" ? "timeout before response" : (e?.message ?? e)}`;
    await opts.publish(opts.suppressTerminalErrors ? { type: "thinking", text: `${msg}. Switching executor strategy…` } : { type: "error", message: msg });
    return { sawError: true, errorMsg: msg };
  }

  if (!res.ok || !res.body) {
    const txt = await res.text().catch(() => "");
    const msg = `Executor HTTP ${res.status}: ${txt.slice(0, 300)}`;
    await opts.publish(opts.suppressTerminalErrors ? { type: "thinking", text: `${msg}. Switching executor strategy…` } : { type: "error", message: msg });
    return { sawError: true, errorMsg: msg };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawError = false;
  let errorMsg: string | undefined;
  let sawTerminal = false;
  let sawProductiveEvent = false;
  let lastProductiveEventAt = startedAt;
  let lastRawEventAt = startedAt;
  let lastIdleNoticeAt = 0;

  try {
    while (true) {
      const remaining = EXECUTOR_TOTAL_TIMEOUT_MS - (Date.now() - startedAt);
      if (remaining <= 0) throw new Error("Executor exceeded the Supabase Edge-safe execution window");
      let idleTimer: number | undefined;
      const chunk = await Promise.race([
        reader.read().then((result) => ({ kind: "read" as const, result })),
        new Promise<{ kind: "idle" }>((resolve) => {
          idleTimer = setTimeout(
            () => resolve({ kind: "idle" }),
            Math.min(EXECUTOR_IDLE_HEARTBEAT_MS, remaining),
          );
        }),
      ]);
      if (idleTimer !== undefined) clearTimeout(idleTimer);
      if (chunk.kind === "idle") {
        const elapsed = Date.now() - startedAt;
        const idleFor = Date.now() - lastProductiveEventAt;
        const rawIdleFor = Date.now() - lastRawEventAt;
        console.warn(`[v2 executor] still waiting for first/next SSE chunk after ${Math.round(elapsed / 1000)}s`);
        if (!sawProductiveEvent && rawIdleFor >= EXECUTOR_FIRST_EVENT_TIMEOUT_MS) {
          throw new Error(`No code-generation events after ${Math.round(elapsed / 1000)}s from ${String(opts.body.model ?? "model")}`);
        }
        if (sawProductiveEvent && idleFor >= EXECUTOR_NEXT_EVENT_TIMEOUT_MS) {
          throw new Error(`No further code-generation events for ${Math.round(idleFor / 1000)}s from ${String(opts.body.model ?? "model")}`);
        }
        if (Date.now() - lastIdleNoticeAt >= EXECUTOR_IDLE_NOTICE_MS) {
          lastIdleNoticeAt = Date.now();
          await opts.publish({ type: "thinking", text: sawProductiveEvent ? "Still waiting for the model to continue…" : `Waiting for ${String(opts.body.model ?? "the model")} to start code generation…` });
        }
        continue;
      }
      const { value, done } = chunk.result;
      if (done) {
        if (buffer.trim()) {
          const trimmed = buffer.trim();
          if (trimmed.startsWith("data:")) {
            const payload = trimmed.slice(5).trim();
            try {
              const evt = JSON.parse(payload);
              const isIdleNotice = evt.type === "thinking" && /^\s*(Still waiting for|Waiting for )/.test(String(evt.text ?? ""));
              if (!isIdleNotice) {
                sawProductiveEvent = true;
                lastProductiveEventAt = Date.now();
              }
              lastRawEventAt = Date.now();
              await opts.publish(evt);
              if (evt.type === "error") {
                sawError = true;
                errorMsg = evt.message ?? "executor error";
              }
              if (evt.type === "done" || evt.type === "paused") sawTerminal = true;
            } catch { /* ignore incomplete trailing frame */ }
          }
        }
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload) continue;
        let evt: any;
        try { evt = JSON.parse(payload); } catch { continue; }
        const isIdleNotice = evt.type === "thinking" && /^\s*(Still waiting for|Waiting for )/.test(String(evt.text ?? ""));
        if (!isIdleNotice) {
          sawProductiveEvent = true;
          lastProductiveEventAt = Date.now();
        }
        lastRawEventAt = Date.now();

        // Forward every executor event to the run log
        await opts.publish(evt);

        if (evt.type === "error") {
          sawError = true;
          errorMsg = evt.message ?? "executor error";
        }
        if (evt.type === "done" || evt.type === "paused") {
          sawTerminal = true;
        }
      }
    }
  } catch (e: any) {
    sawError = true;
    errorMsg = ctrl.signal.aborted || e?.name === "AbortError"
      ? `Executor exceeded ${Math.round(EXECUTOR_TOTAL_TIMEOUT_MS / 1000)}s while waiting for code-generation output`
      : (e?.message ?? "executor stream timeout");
    await opts.publish(opts.suppressTerminalErrors ? { type: "thinking", text: `${errorMsg}. Switching executor strategy…` } : { type: "error", message: errorMsg });
  } finally {
    clearTimeout(totalTimer);
    try { reader.cancel().catch(() => {}); } catch { /* noop */ }
  }
  if (!sawError && !sawTerminal) {
    sawError = true;
    errorMsg = "Executor stream closed before completion";
    await opts.publish(opts.suppressTerminalErrors ? { type: "thinking", text: `${errorMsg}. Switching executor strategy…` } : { type: "error", message: errorMsg });
  }
  return { sawError, errorMsg };
}

// ───────────────────────── Background worker ─────────────────────────
async function runJob(opts: {
  admin: SupabaseClient;
  runId: string;
  userId: string;
  authToken: string;
  body: any;
  userMessage: string;
  files: Array<{ path: string; content: string }>;
}) {
  const { admin, runId, body, userMessage, files } = opts;
  const publish = makePublisher(admin, runId);
  const isEmpty = files.length === 0;

  try {
    await publish({ type: "v2_run", run_id: runId });
    await publish({ type: "v2_phase", phase: "planning" });

    let plan: Plan;
    try {
      plan = await generatePlannerPlan({
        userMessage,
        fileTree: files.map((f) => f.path),
        isEmpty,
      });
    } catch (e: any) {
      await publish({ type: "thinking", text: `Planner unavailable (${e?.message ?? "error"}); proceeding without structured plan.` });
      plan = { intent: userMessage, scope: isEmpty ? "scratch_build" : "edit", steps: [], notes: "" };
    }

    await updateRun(admin, runId, { plan: plan as any, mode: plan.scope });
    await publish({ type: "v2_plan", run_id: runId, plan });

    await publish({ type: "v2_phase", phase: "executing" });

    const planPreamble = buildPlanPreamble(plan);
    const augmentedMessage = planPreamble
      ? `${planPreamble}\n\n---\n\n## User Message\n${userMessage}`
      : userMessage;

    let attempt = 0;
    let lastErr = "";

    while (attempt <= MAX_RETRIES) {
      const messageForExecutor =
        attempt === 0
          ? augmentedMessage
          : `${augmentedMessage}\n\n---\n\n## Previous executor stalled\n${lastErr}\n\nContinue the same task, but start by reading/writing files immediately. Do not spend time narrating hidden reasoning.`;
      const executorModel = attempt === 0 ? PRIMARY_MODEL : FALLBACK_EXECUTOR_MODEL;
      await publish({ type: "thinking", text: `Starting code generation with ${executorModel}…` });

      const { sawError, errorMsg } = await runExecutor({
        admin,
        runId,
        authToken: opts.authToken,
        body: { ...body, message: messageForExecutor, model: executorModel },
        publish,
        suppressTerminalErrors: attempt < MAX_RETRIES,
      });

      if (sawError && attempt < MAX_RETRIES) {
        attempt++;
        lastErr = errorMsg ?? "unknown";
        await publish({ type: "v2_phase", phase: "retrying" });
        continue;
      }

      await updateRun(admin, runId, {
        status: sawError ? "error" : "done",
        error_message: sawError ? (errorMsg ?? null) : null,
        finished_at: new Date().toISOString(),
      });
      break;
    }

    await publish({ type: "v2_complete", run_id: runId });
  } catch (err: any) {
    console.error("[v2 worker] fatal:", err);
    await publish({ type: "error", message: err?.message ?? "v2 orchestrator error" });
    await updateRun(admin, runId, {
      status: "error",
      error_message: err?.message ?? "fatal",
      finished_at: new Date().toISOString(),
    });
  }
}

// ───────────────────────── HTTP handler ─────────────────────────
serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Auth
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) {
    return new Response(JSON.stringify({ error: "Missing auth token" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

  const { data: userRes } = await userClient.auth.getUser();
  const user = userRes?.user;
  if (!user) {
    return new Response(JSON.stringify({ error: "Invalid auth" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Feature flag
  const { data: flagRow } = await adminClient
    .from("feature_flags")
    .select("enabled")
    .eq("user_id", user.id)
    .eq("flag_key", "orchestrator_v2")
    .maybeSingle();
  if (!flagRow?.enabled) {
    return new Response(JSON.stringify({ error: "orchestrator_v2 not enabled", fallback_to: "ai-agent" }), {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Parse body
  let body: any;
  try { body = await req.json(); }
  catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const userMessage: string = String(body.message ?? "").trim();
  const projectId: string | null = body.projectId ?? null;
  const files: Array<{ path: string; content: string }> = Array.isArray(body.files) ? body.files : [];
  if (!userMessage) {
    return new Response(JSON.stringify({ error: "message is required" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Create run row
  const isEmpty = files.length === 0;
  const { data: runRow, error: runErr } = await userClient
    .from("agent_runs")
    .insert({
      user_id: user.id,
      project_id: projectId,
      mode: isEmpty ? "scratch_build" : "edit",
      status: "running",
      model: PLANNER_MODEL,
      started_at: new Date().toISOString(),
      events: [],
      last_event_seq: 0,
    })
    .select("id")
    .single();

  if (runErr || !runRow) {
    return new Response(JSON.stringify({ error: `failed to create run: ${runErr?.message}` }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const runId = runRow.id;

  // Kick off background work — request returns immediately.
  // @ts-ignore — EdgeRuntime is provided by Supabase Edge runtime.
  EdgeRuntime.waitUntil(
    runJob({
      admin: adminClient,
      runId,
      userId: user.id,
      authToken: token,
      body,
      userMessage,
      files,
    }),
  );

  console.info(`[v2] queued run ${runId} for user ${user.id}`);

  return new Response(
    JSON.stringify({ run_id: runId, status: "queued", mode: "background" }),
    {
      status: 202,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    },
  );
});
