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

const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY") ?? "";
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY") ?? "";

// Use OpenRouter if key is set, otherwise fall back to Lovable AI Gateway
const USE_OPENROUTER = !!OPENROUTER_API_KEY;
const PLANNER_GATEWAY = USE_OPENROUTER
  ? "https://openrouter.ai/api/v1/chat/completions"
  : "https://ai.gateway.lovable.dev/v1/chat/completions";
const PLANNER_API_KEY = USE_OPENROUTER ? OPENROUTER_API_KEY : LOVABLE_API_KEY;
const PLANNER_MODEL = "moonshotai/kimi-k2.6";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const MAX_RETRIES = 0;
// Supabase Edge Functions can be killed around the 150s wall-clock mark on
// free projects. Keep V2's nested executor comfortably below that so it can
// publish a terminal error instead of leaving agent_runs stuck as "running".
const EXECUTOR_TOTAL_TIMEOUT_MS = 125_000;
const EXECUTOR_IDLE_HEARTBEAT_MS = 15_000;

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

const PLANNER_SYSTEM = `You are the PLANNER for a senior engineering agent. Given a user request and project context, produce a tight, structured execution plan as JSON.

Rules:
- Be concrete. Each step should produce a verifiable artifact.
- Group related work into single steps; don't fragment trivially.
- "agent" categorizes the work: "frontend"|"backend"|"design"|"general".
- For pure discussions, scope="discussion" and steps=[].
- Output ONLY valid JSON. No prose, no fences.

Schema:
{ "intent": "...", "scope": "scratch_build|edit|fix|refactor|discussion",
  "steps": [{ "id":"s1","title":"","description":"","agent":"...","parallelizable":false,"depends_on":[] }],
  "notes":"" }`;

function generateLocalPlan(opts: {
  userMessage: string;
  fileTree: string[];
  isEmpty: boolean;
}): Plan {
  const request = opts.userMessage.trim();
  const scope: Plan["scope"] = /fix|bug|error|somossa|সমস্যা|thik|ঠিক|hang|stuck/i.test(request)
    ? "fix"
    : opts.isEmpty
      ? "scratch_build"
      : "edit";
  const steps: PlanStep[] = scope === "discussion" ? [] : [
    {
      id: "s1",
      title: scope === "scratch_build" ? "Build the requested app" : scope === "fix" ? "Find and fix the issue" : "Apply the requested changes",
      description: "Inspect the existing project context, make the necessary file changes, and keep the implementation complete and verifiable.",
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
    await opts.publish({ type: "error", message: msg });
    return { sawError: true, errorMsg: msg };
  }

  if (!res.ok || !res.body) {
    const txt = await res.text().catch(() => "");
    const msg = `Executor HTTP ${res.status}: ${txt.slice(0, 300)}`;
    await opts.publish({ type: "error", message: msg });
    return { sawError: true, errorMsg: msg };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawError = false;
  let errorMsg: string | undefined;
  let sawTerminal = false;

  try {
    while (true) {
      const remaining = EXECUTOR_TOTAL_TIMEOUT_MS - (Date.now() - startedAt);
      if (remaining <= 0) throw new Error("Executor exceeded 9-minute limit");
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
        console.warn(`[v2 executor] still waiting for first/next SSE chunk after ${Math.round((Date.now() - startedAt) / 1000)}s`);
        await opts.publish({ type: "thinking", text: "Executor is still generating…" });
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
    errorMsg = e?.message ?? "executor stream timeout";
    await opts.publish({ type: "error", message: errorMsg });
  } finally {
    clearTimeout(totalTimer);
    try { reader.cancel().catch(() => {}); } catch { /* noop */ }
  }
  if (!sawError && !sawTerminal) {
    sawError = true;
    errorMsg = "Executor stream closed before completion";
    await opts.publish({ type: "error", message: errorMsg });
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
      plan = generateLocalPlan({
        userMessage,
        fileTree: files.map((f) => f.path),
        isEmpty,
      });
    } catch (e: any) {
      await publish({ type: "thinking", text: `Planner unavailable (${e?.message ?? "error"}); proceeding without structured plan.` });
      plan = { intent: userMessage, scope: isEmpty ? "scratch_build" : "edit", steps: [], notes: "" };
    }

    await updateRun(admin, runId, { plan: plan as any });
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
          : `${augmentedMessage}\n\n---\n\n## Previous attempt failed\n${lastErr}\n\nFix the issues and complete the work.`;

      const { sawError, errorMsg } = await runExecutor({
        admin,
        runId,
        authToken: opts.authToken,
        body: { ...body, message: messageForExecutor, model: PLANNER_MODEL },
        publish,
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
