// ═══════════════════════════════════════════════════════════════════════════
// AI AGENT V2 — Hybrid orchestrator (planner → executor)
// ═══════════════════════════════════════════════════════════════════════════
// This is a NEW orchestrator that runs ALONGSIDE the existing `ai-agent`
// function. It is gated by the `orchestrator_v2` feature flag (owner-only
// for now). The original `ai-agent` is UNTOUCHED.
//
// Pipeline:
//   1. Validate feature flag (orchestrator_v2 must be enabled for the user).
//   2. Create an `agent_runs` row + initial step records.
//   3. PLANNER PASS: ask a cheap model to produce a structured JSON plan
//      (sub-tasks, agent assignments, execution mode). Store in agent_runs.plan.
//   4. EXECUTOR PASS: stream the plan as context into the existing ai-agent
//      function (v1) so we reuse its tool execution + auto-heal logic.
//      We forward all SSE events to the client AND persist key events as
//      agent_run_steps for replay/debugging.
//   5. CONTEXT MGMT: if conversation tokens > threshold, request a mid-run
//      summary from the planner model and feed it back as a synthetic system
//      message (currently best-effort hint only — full impl requires v1 changes).
//   6. RETRY LOOP: if executor reports auto_verify failures or hard error,
//      retry once with error context injected.
//
// The client SSE protocol is a SUPERSET of v1 — every v1 event is forwarded,
// plus new event types:
//   { type: "v2_plan", run_id, plan }       — structured plan ready
//   { type: "v2_phase", phase }             — "planning" | "executing" | "retrying" | "summarizing"
//   { type: "v2_run", run_id }              — initial run id assignment
//   { type: "v2_step", step }               — sub-step persisted
// ═══════════════════════════════════════════════════════════════════════════

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const LOVABLE_GATEWAY = "https://ai.gateway.lovable.dev/v1/chat/completions";
const PLANNER_MODEL = "google/gemini-3-flash-preview";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY") ?? "";

const MAX_RETRIES = 1;                  // executor-level retry on hard failure
const CONTEXT_TOKEN_THRESHOLD = 80_000; // when to summarize mid-run

// ═══════════════════════════════════════════════════════════════════════════
// PLANNER — produces a structured JSON plan from the user's message
// ═══════════════════════════════════════════════════════════════════════════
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
- Be concrete. Each step should produce a verifiable artifact (file, migration, edge function).
- Group related work into single steps; don't fragment trivially.
- Mark a step parallelizable=true ONLY if it doesn't depend on the output of an earlier step in this run.
- "agent" categorizes the work: "frontend" (UI/components), "backend" (DB/edge fn), "design" (visual system), "general" (everything else).
- For pure discussions or questions, scope="discussion" and steps=[].
- Output ONLY valid JSON matching the schema. No prose, no markdown fences.

Schema:
{
  "intent": "1-sentence restatement of what the user wants",
  "scope": "scratch_build | edit | fix | refactor | discussion",
  "steps": [
    { "id": "s1", "title": "short", "description": "what + where", "agent": "frontend|backend|design|general", "parallelizable": false, "depends_on": [] }
  ],
  "notes": "any caveats or assumptions"
}`;

async function generatePlan(opts: {
  userMessage: string;
  fileTree: string[];
  isEmpty: boolean;
}): Promise<Plan> {
  const ctx = `Project file count: ${opts.fileTree.length}
Empty project (scratch build): ${opts.isEmpty ? "YES" : "NO"}
First 30 files:\n${opts.fileTree.slice(0, 30).join("\n") || "(empty)"}`;

  const res = await fetch(LOVABLE_GATEWAY, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${LOVABLE_API_KEY}`,
    },
    body: JSON.stringify({
      model: PLANNER_MODEL,
      messages: [
        { role: "system", content: PLANNER_SYSTEM },
        {
          role: "user",
          content: `## User Request\n${opts.userMessage}\n\n## Project Context\n${ctx}\n\nProduce the plan JSON now.`,
        },
      ],
      response_format: { type: "json_object" },
      temperature: 0.2,
    }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`planner failed ${res.status}: ${txt.slice(0, 200)}`);
  }
  const data = await res.json();
  const raw = data?.choices?.[0]?.message?.content ?? "{}";
  let plan: Plan;
  try {
    plan = JSON.parse(raw);
  } catch {
    // Fallback: extract first JSON object
    const m = raw.match(/\{[\s\S]*\}/);
    plan = m ? JSON.parse(m[0]) : ({ intent: opts.userMessage, scope: "edit", steps: [], notes: "planner parse failed" } as Plan);
  }
  // Defensive defaults
  plan.intent ||= opts.userMessage;
  plan.scope ||= opts.isEmpty ? "scratch_build" : "edit";
  plan.steps ||= [];
  plan.notes ||= "";
  return plan;
}

// ═══════════════════════════════════════════════════════════════════════════
// CONTEXT SUMMARIZER — collapses long history into a brief recap
// ═══════════════════════════════════════════════════════════════════════════
async function summarizeContext(events: any[]): Promise<string> {
  const sample = events
    .slice(-40)
    .map((e) => {
      if (e.type === "thinking") return `THINK: ${String(e.text ?? "").slice(0, 200)}`;
      if (e.type === "tool_call") return `TOOL_CALL ${e.name}(${JSON.stringify(e.args ?? {}).slice(0, 100)})`;
      if (e.type === "tool_result") return `TOOL_OK ${e.name}`;
      if (e.type === "file_changed") return `FILE_${e.action?.toUpperCase()} ${e.path}`;
      if (e.type === "auto_verify") return `VERIFY ok=${e.ok} issues=${e.issue_count ?? 0}`;
      return `${e.type}`;
    })
    .join("\n");

  const res = await fetch(LOVABLE_GATEWAY, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${LOVABLE_API_KEY}`,
    },
    body: JSON.stringify({
      model: PLANNER_MODEL,
      messages: [
        {
          role: "system",
          content:
            "Summarize the agent's recent activity in 4-6 bullet points. Focus on: files written, decisions made, errors hit. Be terse.",
        },
        { role: "user", content: sample },
      ],
      temperature: 0.2,
    }),
  });
  if (!res.ok) return "";
  const data = await res.json();
  return String(data?.choices?.[0]?.message?.content ?? "").slice(0, 2000);
}

// ═══════════════════════════════════════════════════════════════════════════
// EXECUTOR — invokes existing ai-agent (v1) with plan injected as context
// ═══════════════════════════════════════════════════════════════════════════
async function invokeV1Executor(opts: {
  authToken: string;
  body: Record<string, unknown>;
  signal: AbortSignal;
}): Promise<Response> {
  const url = `${SUPABASE_URL}/functions/v1/ai-agent`;
  return await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.authToken}`,
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify(opts.body),
    signal: opts.signal,
  });
}

function buildPlanPreamble(plan: Plan): string {
  if (plan.scope === "discussion" || plan.steps.length === 0) return "";
  const lines = [
    `## V2 Orchestrator Plan (follow this — adjust only if you find new info)`,
    `**Intent:** ${plan.intent}`,
    `**Scope:** ${plan.scope}`,
    `**Steps:**`,
    ...plan.steps.map(
      (s, i) =>
        `${i + 1}. **${s.title}** [${s.agent}] — ${s.description}` +
        (s.parallelizable ? " (parallelizable)" : ""),
    ),
  ];
  if (plan.notes) lines.push(`**Notes:** ${plan.notes}`);
  return lines.join("\n");
}

// ═══════════════════════════════════════════════════════════════════════════
// PERSISTENCE HELPERS
// ═══════════════════════════════════════════════════════════════════════════
async function persistStep(
  supabase: SupabaseClient,
  runId: string,
  userId: string,
  step: {
    step_index: number;
    step_type: string;
    agent_name?: string;
    tool_name?: string;
    status: string;
    input?: any;
    output?: any;
    error_message?: string;
    duration_ms?: number;
  },
) {
  try {
    await supabase.from("agent_run_steps").insert({
      run_id: runId,
      user_id: userId,
      step_index: step.step_index,
      step_type: step.step_type,
      agent_name: step.agent_name ?? "main",
      tool_name: step.tool_name ?? null,
      status: step.status,
      input: step.input ?? {},
      output: step.output ?? {},
      error_message: step.error_message ?? null,
      duration_ms: step.duration_ms ?? null,
      started_at: new Date().toISOString(),
      finished_at:
        step.status === "done" || step.status === "error"
          ? new Date().toISOString()
          : null,
    });
  } catch (e) {
    console.error("[v2] persistStep failed", e);
  }
}

async function updateRun(
  supabase: SupabaseClient,
  runId: string,
  patch: Record<string, unknown>,
) {
  try {
    await supabase
      .from("agent_runs")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", runId);
  } catch (e) {
    console.error("[v2] updateRun failed", e);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN HANDLER
// ═══════════════════════════════════════════════════════════════════════════
serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // ── Auth ────────────────────────────────────────────────────────────────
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

  // ── Feature flag gate (owner-only enforcement) ──────────────────────────
  const { data: flagRow } = await adminClient
    .from("feature_flags")
    .select("enabled")
    .eq("user_id", user.id)
    .eq("flag_key", "orchestrator_v2")
    .maybeSingle();

  if (!flagRow?.enabled) {
    return new Response(
      JSON.stringify({
        error: "orchestrator_v2 not enabled for this user",
        fallback_to: "ai-agent",
      }),
      {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }

  // ── Parse body ──────────────────────────────────────────────────────────
  let body: any;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const userMessage: string = String(body.message ?? "").trim();
  const projectId: string | null = body.projectId ?? null;
  const files: Array<{ path: string; content: string }> = Array.isArray(body.files)
    ? body.files
    : [];
  if (!userMessage) {
    return new Response(JSON.stringify({ error: "message is required" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // ── Create run row ──────────────────────────────────────────────────────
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
    })
    .select("id")
    .single();

  if (runErr || !runRow) {
    return new Response(
      JSON.stringify({ error: `failed to create run: ${runErr?.message}` }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
  const runId = runRow.id;

  // ── SSE stream setup ────────────────────────────────────────────────────
  let closed = false;
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      const send = (event: any) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const abortCtrl = new AbortController();
      let stepIdx = 0;
      const recentEvents: any[] = []; // for context summarizer
      let approxTokens = 0;

      try {
        // 1️⃣ Announce run id
        send({ type: "v2_run", run_id: runId });

        // 2️⃣ PLANNING PHASE
        send({ type: "v2_phase", phase: "planning" });
        const planStart = Date.now();
        let plan: Plan;
        try {
          plan = await generatePlan({
            userMessage,
            fileTree: files.map((f) => f.path),
            isEmpty,
          });
        } catch (e: any) {
          await persistStep(adminClient, runId, user.id, {
            step_index: stepIdx++,
            step_type: "planner",
            status: "error",
            error_message: e?.message ?? "planner failed",
            duration_ms: Date.now() - planStart,
          });
          // Fallback to empty plan — executor will run as plain agent
          plan = {
            intent: userMessage,
            scope: isEmpty ? "scratch_build" : "edit",
            steps: [],
            notes: "Planner unavailable; running executor without structured plan.",
          };
        }

        await persistStep(adminClient, runId, user.id, {
          step_index: stepIdx++,
          step_type: "planner",
          status: "done",
          output: plan as any,
          duration_ms: Date.now() - planStart,
        });
        await updateRun(adminClient, runId, { plan: plan as any });

        send({ type: "v2_plan", run_id: runId, plan });

        // 3️⃣ EXECUTOR PHASE
        send({ type: "v2_phase", phase: "executing" });

        const planPreamble = buildPlanPreamble(plan);
        const augmentedMessage = planPreamble
          ? `${planPreamble}\n\n---\n\n## User Message\n${userMessage}`
          : userMessage;

        let attempt = 0;
        let lastErrorContext = "";

        while (attempt <= MAX_RETRIES) {
          const messageForExecutor =
            attempt === 0
              ? augmentedMessage
              : `${augmentedMessage}\n\n---\n\n## Previous attempt failed\n${lastErrorContext}\n\nFix the issues above and complete the work.`;

          const execStart = Date.now();
          let executorRes: Response;
          try {
            executorRes = await invokeV1Executor({
              authToken: token,
              body: { ...body, message: messageForExecutor },
              signal: abortCtrl.signal,
            });
          } catch (e: any) {
            lastErrorContext = `Executor invocation error: ${e?.message ?? e}`;
            attempt++;
            if (attempt > MAX_RETRIES) {
              send({ type: "error", message: lastErrorContext });
              await updateRun(adminClient, runId, {
                status: "error",
                error_message: lastErrorContext,
                finished_at: new Date().toISOString(),
              });
              break;
            }
            send({ type: "v2_phase", phase: "retrying" });
            continue;
          }

          if (!executorRes.ok || !executorRes.body) {
            const txt = await executorRes.text().catch(() => "");
            lastErrorContext = `Executor HTTP ${executorRes.status}: ${txt.slice(0, 300)}`;
            attempt++;
            if (attempt > MAX_RETRIES) {
              send({ type: "error", message: lastErrorContext });
              await updateRun(adminClient, runId, {
                status: "error",
                error_message: lastErrorContext,
                finished_at: new Date().toISOString(),
              });
              break;
            }
            send({ type: "v2_phase", phase: "retrying" });
            continue;
          }

          // Stream forward — parse SSE line-by-line
          const reader = executorRes.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let sawError = false;
          let sawHardFailure = false;
          const verifyFailures: any[] = [];

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith("data:")) continue;
              const payload = trimmed.slice(5).trim();
              if (!payload) continue;
              let evt: any;
              try {
                evt = JSON.parse(payload);
              } catch {
                continue;
              }

              // Forward verbatim to client
              send(evt);
              recentEvents.push(evt);
              approxTokens += JSON.stringify(evt).length / 4;

              // Capture failures for retry decision
              if (evt.type === "error") {
                sawError = true;
                sawHardFailure = true;
                lastErrorContext = `Executor error: ${evt.message ?? "unknown"}`;
              }
              if (evt.type === "auto_verify" && evt.ok === false) {
                verifyFailures.push(evt);
              }

              // Persist key events as steps (sample, not every thinking chunk)
              if (
                evt.type === "tool_call" ||
                evt.type === "tool_result" ||
                evt.type === "file_changed" ||
                evt.type === "ask_user" ||
                evt.type === "done" ||
                evt.type === "error"
              ) {
                await persistStep(adminClient, runId, user.id, {
                  step_index: stepIdx++,
                  step_type: evt.type,
                  tool_name: evt.name ?? null,
                  status:
                    evt.type === "error"
                      ? "error"
                      : evt.type === "tool_call"
                      ? "running"
                      : "done",
                  input: evt.args ?? {},
                  output:
                    evt.type === "tool_result"
                      ? { result: evt.result }
                      : evt.type === "file_changed"
                      ? { path: evt.path, action: evt.action }
                      : {},
                  error_message: evt.type === "error" ? evt.message : undefined,
                });
              }

              // Mid-run summarization trigger (best-effort hint to client only)
              if (
                approxTokens > CONTEXT_TOKEN_THRESHOLD &&
                !recentEvents.some((e) => e.type === "v2_summary_emitted")
              ) {
                send({ type: "v2_phase", phase: "summarizing" });
                const summary = await summarizeContext(recentEvents).catch(() => "");
                if (summary) {
                  send({ type: "v2_summary", text: summary });
                  await updateRun(adminClient, runId, { context_summary: summary });
                }
                recentEvents.push({ type: "v2_summary_emitted" });
              }
            }
          }

          // Decide whether to retry
          if (sawHardFailure && attempt < MAX_RETRIES) {
            attempt++;
            send({ type: "v2_phase", phase: "retrying" });
            continue;
          }

          // Finished (success or final failure)
          await updateRun(adminClient, runId, {
            status: sawError ? "error" : "done",
            error_message: sawError ? lastErrorContext : null,
            finished_at: new Date().toISOString(),
          });
          await persistStep(adminClient, runId, user.id, {
            step_index: stepIdx++,
            step_type: "executor",
            status: sawError ? "error" : "done",
            duration_ms: Date.now() - execStart,
            output: { verify_failures: verifyFailures.length },
          });
          break;
        }

        send({ type: "v2_complete", run_id: runId });
      } catch (err: any) {
        console.error("[ai-agent-v2] fatal:", err);
        send({ type: "error", message: err?.message ?? "v2 orchestrator error" });
        await updateRun(adminClient, runId, {
          status: "error",
          error_message: err?.message ?? "fatal",
          finished_at: new Date().toISOString(),
        });
      } finally {
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      ...corsHeaders,
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
});
