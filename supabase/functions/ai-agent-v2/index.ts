// ═══════════════════════════════════════════════════════════════════════════
// AI AGENT V2 — Background-job orchestrator (planner → executor)
// FIXES:
//   1. sawProductiveEvent now triggers on ANY model event (not just non-idle)
//      so "thinking" events from the model itself count as activity.
//   2. EXECUTOR_FIRST_EVENT_TIMEOUT_MS raised from 60s → 240s for slower executor models.
//   3. EXECUTOR_NEXT_EVENT_TIMEOUT_MS raised from 75s → 240s.
//   4. MAX_RETRIES raised from 1 → 2.
//   5. idle notice pattern fix: only suppress OUR OWN injected idle messages,
//      not the model's own "thinking" events.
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

const MAX_RETRIES = 2; // FIX 1: was 1, now 2 retries

const EXECUTOR_TOTAL_TIMEOUT_MS = 540_000;
const EXECUTOR_IDLE_HEARTBEAT_MS = 15_000;
const EXECUTOR_FIRST_EVENT_TIMEOUT_MS = 240_000; // slower Claude/Gemini starts can be quiet for several minutes
const EXECUTOR_NEXT_EVENT_TIMEOUT_MS = 240_000;  // allow long tool-call/code-generation gaps before retrying
const EXECUTOR_IDLE_NOTICE_MS = 30_000;
const PLANNER_TIMEOUT_MS = 8_000;

// OUR OWN injected idle notice text prefix — only these are excluded from
// productive-event detection. The model's own thinking events must count.
const OUR_IDLE_NOTICE_PREFIX = /^\s*(Still waiting for|Waiting for .*to start code generation)/;

// ───────────────────────── Plan types ─────────────────────────
type PlanStep = {
  id: string;
  title: string;
  description: string;
  agent: "frontend" | "backend" | "design" | "general";
  parallelizable: boolean;
  depends_on: string[];
  /**
   * File-path globs the step is expected to touch. Used by the rollback
   * layer to snapshot exactly the files at risk before the step runs.
   * Examples: "/src/components/Header.tsx", "/src/pages/*.tsx", "/supabase/migrations/*.sql".
   * If omitted/empty, the step is treated as low-risk (no snapshot).
   */
  touches: string[];
  /** Risk tier — drives retry budget and whether rollback is enabled. */
  risk: "low" | "med" | "high";
  /** Free-text hint for what to undo if this step fails irrecoverably. */
  rollback_hint: string;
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
      touches: [],
      risk: scope === "scratch_build" ? "high" : "med",
      rollback_hint: "Revert files modified during this step.",
    },
    {
      id: "s2",
      title: "Validate the result",
      description: "Run the available project validation/type checks and fix any blocking errors before finishing.",
      agent: "general",
      parallelizable: false,
      depends_on: ["s1"],
      touches: [],
      risk: "low",
      rollback_hint: "No rollback needed — validation only.",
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
  model?: string;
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
        model: opts.model || PLANNER_MODEL,
        messages: [
          {
            role: "system",
            content: PLANNER_SYSTEM_PROMPT,
          },
          {
            role: "user",
            content: JSON.stringify({ request: opts.userMessage, isEmpty: opts.isEmpty, files: opts.fileTree.slice(0, 200) }),
          },
        ],
        response_format: { type: "json_object" },
        temperature: 0,
        max_tokens: 1600,
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return fallback;
    const json = await res.json();
    const parsed = JSON.parse(json?.choices?.[0]?.message?.content ?? "{}");
    const scope = ["scratch_build", "edit", "fix", "refactor", "discussion"].includes(parsed.scope)
      ? parsed.scope as Plan["scope"]
      : fallback.scope;

    // Allow up to 8 steps now (was 5) — supports finer decomposition.
    // Lowered min description length so the planner can produce small atomic
    // steps without bloating each description with filler.
    const rawSteps = Array.isArray(parsed.steps) ? parsed.steps.slice(0, 8) : [];
    const usableSteps = rawSteps
      .map((s: any, i: number) => ({
        id: String(s?.id || `s${i + 1}`),
        title: String(s?.title || "").trim().slice(0, 100),
        description: String(s?.description || "").trim().slice(0, 320),
        agent: ["frontend", "backend", "design", "general"].includes(s?.agent) ? s.agent : "general",
        parallelizable: Boolean(s?.parallelizable),
        depends_on: Array.isArray(s?.depends_on) ? s.depends_on.map(String) : [],
        touches: Array.isArray(s?.touches)
          ? s.touches.map((t: unknown) => String(t).trim()).filter((t: string) => t.length > 0).slice(0, 12)
          : [],
        risk: ["low", "med", "high"].includes(s?.risk) ? s.risk as PlanStep["risk"] : "med",
        rollback_hint: String(s?.rollback_hint || "Revert files modified during this step.").trim().slice(0, 200),
      }))
      .filter((s: PlanStep) => s.title.length >= 8 && s.description.length >= 25);

    // Validate the dependency graph: drop any depends_on referencing an
    // unknown id, and break cycles by clearing back-edges. Without this the
    // executor can stall waiting on a non-existent or circular predecessor.
    const validatedSteps = sanitizeStepGraph(usableSteps);

    const steps: PlanStep[] = validatedSteps.length > 0 ? validatedSteps : fallback.steps;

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

const PLANNER_SYSTEM_PROMPT = `You are a planning agent for a code-generating AI. Decompose the user's request into a SHORT, CONCRETE, EXECUTABLE plan.

Return ONLY a compact JSON object:
{
  "intent": "<one-sentence restatement>",
  "scope": "scratch_build" | "edit" | "fix" | "refactor" | "discussion",
  "steps": [
    {
      "id": "s1",
      "title": "<short verb-led title>",
      "description": "<what files/features will change, concretely>",
      "agent": "frontend" | "backend" | "design" | "general",
      "parallelizable": <true|false>,
      "depends_on": ["<step ids this MUST run after>"],
      "touches": ["<file paths or globs this step will create/modify>"],
      "risk": "low" | "med" | "high",
      "rollback_hint": "<what to undo if this step fails irrecoverably>"
    }
  ],
  "notes": "<optional caveats>"
}

DECOMPOSITION RULES:
- Up to 8 steps. Prefer 2-5. NEVER more than 8.
- Each step must produce something verifiable (a file written, a migration applied, a test passing). No vague "review the code" steps.
- Order matters: schema/migration steps come BEFORE backend code that reads them; backend BEFORE frontend that calls it; design tokens BEFORE components that use them.
- Use depends_on to express true ordering needs. Two steps with no shared touches and no depends_on between them ARE parallelizable — set parallelizable:true on BOTH.
- Independent UI components, independent screens, independent edge functions, and independent migrations CAN run in parallel.
- A step that touches a file another step also touches MUST depend on it (or vice versa). Never create write-write races.

DEPENDENCY GRAPH:
- Step IDs must be unique and short ("s1","s2",...).
- depends_on must only reference earlier-listed step ids. No cycles.
- Multiple steps can depend on the same predecessor (fan-out). Multiple predecessors per step are fine (fan-in).

RISK + ROLLBACK:
- "high" → multi-file rewrites, scratch-build, schema-altering migrations. Always set rollback_hint.
- "med"  → adding new files or non-destructive edits to one or two files.
- "low"  → validation, typecheck, read-only inspection. No rollback needed.
- "touches" should list specific paths when known ("/src/App.tsx") or globs when scoped ("/src/components/payments/*").

SCOPE RULES:
- "discussion" → user is asking a question, not requesting changes. Empty steps array.
- Do NOT infer "fix" from words like "fixed/fixing" unless the user is repairing a bug.
- A scratch_build (empty project + build intent) ALWAYS gets a single high-risk step covering everything (the executor handles scratch builds in one pass).`;

// ─── Dependency graph sanitisation ───────────────────────────────────
// Removes references to unknown step ids and breaks any cycles so the
// topological executor can always make progress. We log dropped edges
// rather than failing — the planner is allowed to be slightly wrong.
function sanitizeStepGraph(steps: PlanStep[]): PlanStep[] {
  if (steps.length === 0) return steps;
  const ids = new Set(steps.map((s) => s.id));
  // Phase 1: drop unknown depends_on targets.
  const cleaned = steps.map((s) => ({
    ...s,
    depends_on: s.depends_on.filter((d) => ids.has(d) && d !== s.id),
  }));
  // Phase 2: detect cycles via DFS, drop back-edges as we find them.
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map<string, number>(cleaned.map((s) => [s.id, WHITE]));
  const byId = new Map(cleaned.map((s) => [s.id, s]));
  const droppedEdges: Array<[string, string]> = [];

  const dfs = (id: string) => {
    color.set(id, GRAY);
    const step = byId.get(id);
    if (!step) return;
    const survivors: string[] = [];
    for (const dep of step.depends_on) {
      const c = color.get(dep);
      if (c === GRAY) {
        // Back-edge → cycle. Drop this edge.
        droppedEdges.push([id, dep]);
        continue;
      }
      if (c === WHITE) dfs(dep);
      survivors.push(dep);
    }
    step.depends_on = survivors;
    color.set(id, BLACK);
  };
  for (const s of cleaned) {
    if (color.get(s.id) === WHITE) dfs(s.id);
  }
  if (droppedEdges.length > 0) {
    console.warn("[v2 planner] dropped cyclic edges:", droppedEdges);
  }
  return cleaned;
}

function buildPlanPreamble(plan: Plan): string {
  if (plan.scope === "discussion" || plan.steps.length === 0) return "";
  const lines = [
    `## V2 Orchestrator Plan (DAG — follow this; adjust only if you find new info)`,
    `**Intent:** ${plan.intent}`,
    `**Scope:** ${plan.scope}`,
    `**Steps:**`,
    ...plan.steps.map((s, i) => {
      const dep = s.depends_on.length > 0 ? ` ← depends on [${s.depends_on.join(", ")}]` : "";
      const par = s.parallelizable ? " ⚡parallel" : "";
      const touches = s.touches.length > 0 ? `\n   _touches:_ ${s.touches.join(", ")}` : "";
      return `${i + 1}. **[${s.id}] ${s.title}** _(${s.agent}, risk:${s.risk}${par}${dep})_ — ${s.description}${touches}`;
    }),
  ];
  if (plan.notes) lines.push(`**Notes:** ${plan.notes}`);
  return lines.join("\n");
}

function buildStepExecutionMessage(opts: {
  plan: Plan;
  step: PlanStep;
  stepIndex: number;
  originalUserMessage: string;
  attempt: number;
  lastErr?: string;
  completedStepIds?: string[];
  rolledBackStepIds?: string[];
}): string {
  // SCRATCH BUILD: forward the original user message almost verbatim so v1's
  // PROMPT_SCRATCH_BUILD (Step 0 design decision, write_memory, bulk_write,
  // 10-point quality bar, anti-toy rules) fires correctly. Anything that
  // smells like "do one tiny step and stop" sabotages design quality here.
  if (opts.plan.scope === "scratch_build") {
    const retryText = opts.attempt > 0
      ? `\n\n## Previous attempt stalled\n${opts.lastErr ?? "unknown error"}\nResume the scratch build. Use bulk_write_files for batches.`
      : "";
    return `${opts.originalUserMessage}\n\n---\n\n_(Build mode: full scratch build. Follow ALL scratch-build rules: pick design direction → write_memory('design/guidelines') → bulk_write_files for components → real images → motion → navigation → anti-toy rules → final summary.)_${retryText}`;
  }

  const planPreamble = buildPlanPreamble(opts.plan);
  const completed = opts.completedStepIds && opts.completedStepIds.length > 0
    ? `Already completed step IDs: [${opts.completedStepIds.join(", ")}]. Do not redo them.`
    : "No plan steps have been completed yet.";
  const rolledBack = opts.rolledBackStepIds && opts.rolledBackStepIds.length > 0
    ? `\nRolled-back step IDs (their file changes were undone): [${opts.rolledBackStepIds.join(", ")}].`
    : "";
  const retryText = opts.attempt > 0
    ? `\n\n## Previous attempt stalled\n${opts.lastErr ?? "unknown error"}\nRetry this exact step. Start with file changes/tool calls immediately.`
    : "";
  const touchesHint = opts.step.touches.length > 0
    ? `\n**Files this step is expected to touch:** ${opts.step.touches.join(", ")}\n(Stay within these paths unless you discover the plan was wrong.)`
    : "";

  return `${planPreamble}\n\n---\n\n## Execute ONLY this plan step now
Step [${opts.step.id}]: ${opts.step.title}
${opts.step.description}${touchesHint}

${completed}${rolledBack}

Important rules:
- Complete this step with actual file/tool changes when needed.
- Do not write a final project summary unless this is the last step.
- When this step is done, return a concise step summary and stop; the orchestrator will start the next step.

## Original User Message
${opts.originalUserMessage}${retryText}`;
}

// ───────────────────────── Event publisher ─────────────────────────
function makePublisher(admin: SupabaseClient, runId: string) {
  let seq = 0;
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
    await admin
      .from("agent_runs")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", runId);
  } catch (e) {
    console.error("[v2] updateRun failed", e);
  }
}

// ───────────────────────── Executor ─────────────────────────
async function runExecutor(opts: {
  admin: SupabaseClient;
  runId: string;
  authToken: string;
  body: Record<string, unknown>;
  publish: (e: any) => Promise<void>;
  suppressTerminalErrors?: boolean;
  summarizeDoneAsV2?: boolean;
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
    const msg = `Executor invocation error: ${
      e?.name === "AbortError" ? "timeout before response" : (e?.message ?? e)
    }`;
    await opts.publish(
      opts.suppressTerminalErrors
        ? { type: "thinking", text: `${msg}. Switching executor strategy…` }
        : { type: "error", message: msg }
    );
    return { sawError: true, errorMsg: msg };
  }

  if (!res.ok || !res.body) {
    const txt = await res.text().catch(() => "");
    const msg = `Executor HTTP ${res.status}: ${txt.slice(0, 300)}`;
    await opts.publish(
      opts.suppressTerminalErrors
        ? { type: "thinking", text: `${msg}. Switching executor strategy…` }
        : { type: "error", message: msg }
    );
    return { sawError: true, errorMsg: msg };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawError = false;
  let errorMsg: string | undefined;
  let sawTerminal = false;

  // FIX 4: track ANY raw SSE event receipt (including model thinking) as activity.
  // We only exclude OUR OWN injected idle notices from the productive-event flag.
  let sawAnyModelEvent = false;
  let lastAnyEventAt = startedAt;

  let lastProductiveEventAt = startedAt;
  let lastIdleNoticeAt = 0;

  const processEvent = async (evt: any) => {
    // FIX 5: distinguish OUR idle notices vs model events.
    // Only our injected messages match OUR_IDLE_NOTICE_PREFIX.
    // The model's own "thinking" events are treated as productive activity.
    const isOurIdleNotice =
      evt.type === "thinking" &&
      typeof evt.text === "string" &&
      OUR_IDLE_NOTICE_PREFIX.test(evt.text);

    if (!isOurIdleNotice) {
      sawAnyModelEvent = true;
      lastAnyEventAt = Date.now();
      lastProductiveEventAt = Date.now();
    }

    if (evt.type === "error") {
      sawError = true;
      errorMsg = evt.message ?? "executor error";
    }
    if (evt.type === "done" || evt.type === "paused") {
      sawTerminal = true;
    }

    if (evt.type === "done" && opts.summarizeDoneAsV2) {
      const text = typeof evt.summary === "string" && evt.summary.trim()
        ? evt.summary.trim()
        : "Step completed.";
      await opts.publish({ type: "v2_summary", text });
      return;
    }

    await opts.publish(evt);
  };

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
            Math.min(EXECUTOR_IDLE_HEARTBEAT_MS, remaining)
          );
        }),
      ]);
      if (idleTimer !== undefined) clearTimeout(idleTimer);

      if (chunk.kind === "idle") {
        const elapsed = Date.now() - startedAt;
        const rawIdleFor = Date.now() - lastAnyEventAt;
        const productiveIdleFor = Date.now() - lastProductiveEventAt;

        console.warn(
          `[v2 executor] still waiting for SSE chunk after ${Math.round(elapsed / 1000)}s`
        );

        // No events at all within the first-event window → abort
        if (!sawAnyModelEvent && rawIdleFor >= EXECUTOR_FIRST_EVENT_TIMEOUT_MS) {
          throw new Error(
            `No events received after ${Math.round(elapsed / 1000)}s from ${String(opts.body.model ?? "model")}`
          );
        }

        // Had events but then went silent → abort
        if (sawAnyModelEvent && productiveIdleFor >= EXECUTOR_NEXT_EVENT_TIMEOUT_MS) {
          throw new Error(
            `No further events for ${Math.round(productiveIdleFor / 1000)}s from ${String(opts.body.model ?? "model")}`
          );
        }

        if (Date.now() - lastIdleNoticeAt >= EXECUTOR_IDLE_NOTICE_MS) {
          lastIdleNoticeAt = Date.now();
          await opts.publish({
            type: "thinking",
            text: sawAnyModelEvent
              ? "Still waiting for the model to continue…"
              : `Waiting for ${String(opts.body.model ?? "the model")} to start code generation…`,
          });
        }
        continue;
      }

      const { value, done } = chunk.result;
      if (done) {
        // Flush trailing buffer
        if (buffer.trim()) {
          const trimmed = buffer.trim();
          if (trimmed.startsWith("data:")) {
            const payload = trimmed.slice(5).trim();
            try {
              const evt = JSON.parse(payload);
              await processEvent(evt);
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
        await processEvent(evt);
      }
    }
  } catch (e: any) {
    sawError = true;
    errorMsg =
      ctrl.signal.aborted || e?.name === "AbortError"
        ? `Executor exceeded ${Math.round(EXECUTOR_TOTAL_TIMEOUT_MS / 1000)}s`
        : (e?.message ?? "executor stream timeout");
    await opts.publish(
      opts.suppressTerminalErrors
        ? { type: "thinking", text: `${errorMsg}. Switching executor strategy…` }
        : { type: "error", message: errorMsg }
    );
  } finally {
    clearTimeout(totalTimer);
    try { reader.cancel().catch(() => {}); } catch { /* noop */ }
  }

  if (!sawError && !sawTerminal) {
    sawError = true;
    errorMsg = "Executor stream closed before completion";
    await opts.publish(
      opts.suppressTerminalErrors
        ? { type: "thinking", text: `${errorMsg}. Switching executor strategy…` }
        : { type: "error", message: errorMsg }
    );
  }
  return { sawError, errorMsg };
}

// ───────────────────────── Snapshot + Rollback ─────────────────────────
// Before a non-trivial step runs, we snapshot the rows in `project_files`
// whose path matches one of the step's `touches` globs. If the step
// exhausts its retry budget, we restore those rows verbatim (or delete
// rows the step created). This gives us a *file-level* rollback without
// needing real git semantics inside an edge function.

type FileSnapshot = {
  path: string;
  content: string | null; // null = file did not exist before the step
};

// Convert a glob-ish pattern ("/src/components/*.tsx", "/supabase/**") into
// a RegExp. Supports "*" (one path segment), "**" (any), and literal text.
// We keep this conservative — patterns we don't understand still match
// nothing rather than too much.
function globToRegex(glob: string): RegExp {
  let re = "^";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++; // skip second '*'
    } else if (ch === "*") {
      re += "[^/]*";
    } else if (ch === "?") {
      re += "[^/]";
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      re += "\\" + ch;
    } else {
      re += ch;
    }
  }
  re += "$";
  return new RegExp(re);
}

function pathMatchesAny(path: string, globs: string[]): boolean {
  if (globs.length === 0) return false;
  for (const g of globs) {
    try {
      if (globToRegex(g).test(path)) return true;
    } catch { /* skip bad pattern */ }
  }
  return false;
}

async function snapshotStepFiles(opts: {
  admin: SupabaseClient;
  projectId: string | null;
  touches: string[];
}): Promise<FileSnapshot[]> {
  if (!opts.projectId || opts.touches.length === 0) return [];
  const { data, error } = await opts.admin
    .from("project_files")
    .select("path, content")
    .eq("project_id", opts.projectId);
  if (error || !data) return [];
  const matched = data.filter((row: any) => pathMatchesAny(row.path, opts.touches));
  return matched.map((r: any) => ({ path: r.path, content: r.content }));
}

// After a step runs, list every project file under the touches scope so
// we can detect rows the step CREATED (not in the snapshot) and roll
// those back too by deleting them on failure.
async function listFilesUnderTouches(opts: {
  admin: SupabaseClient;
  projectId: string | null;
  touches: string[];
}): Promise<string[]> {
  if (!opts.projectId || opts.touches.length === 0) return [];
  const { data, error } = await opts.admin
    .from("project_files")
    .select("path")
    .eq("project_id", opts.projectId);
  if (error || !data) return [];
  return data
    .filter((row: any) => pathMatchesAny(row.path, opts.touches))
    .map((row: any) => row.path);
}

async function restoreSnapshot(opts: {
  admin: SupabaseClient;
  projectId: string;
  userId: string;
  snapshot: FileSnapshot[];
  touches: string[];
}): Promise<{ restored: number; deleted: number }> {
  const snapshotPaths = new Set(opts.snapshot.map((s) => s.path));

  // 1. Restore every snapshotted row to its prior content.
  let restored = 0;
  for (const snap of opts.snapshot) {
    if (snap.content === null) continue; // didn't exist before — handled by delete below
    const { error } = await opts.admin
      .from("project_files")
      .upsert({
        project_id: opts.projectId,
        user_id: opts.userId,
        path: snap.path,
        content: snap.content,
        updated_at: new Date().toISOString(),
      }, { onConflict: "project_id,path" });
    if (!error) restored++;
  }

  // 2. Delete files the step CREATED inside the touches scope (they're
  //    in the current file list but were not in the snapshot).
  const currentPaths = await listFilesUnderTouches({
    admin: opts.admin,
    projectId: opts.projectId,
    touches: opts.touches,
  });
  const createdByStep = currentPaths.filter((p) => !snapshotPaths.has(p));
  let deleted = 0;
  if (createdByStep.length > 0) {
    const { error } = await opts.admin
      .from("project_files")
      .delete()
      .eq("project_id", opts.projectId)
      .in("path", createdByStep);
    if (!error) deleted = createdByStep.length;
  }
  return { restored, deleted };
}

// ───────────────────────── DAG executor ─────────────────────────
// Topo-sort the plan into "waves". Each wave contains all steps whose
// dependencies are satisfied AND that are NOT marked parallelizable, OR
// a group of parallelizable steps that all share the same set of
// satisfied deps. We run each wave with `Promise.allSettled` so siblings
// don't kill each other — but if any wave member errors, downstream
// dependents are skipped.

type StepRunResult = {
  step: PlanStep;
  ok: boolean;
  errorMsg?: string;
  rolledBack?: { restored: number; deleted: number };
};

function nextRunnableSteps(
  steps: PlanStep[],
  done: Set<string>,
  failed: Set<string>,
  skipped: Set<string>,
): PlanStep[] {
  const out: PlanStep[] = [];
  for (const s of steps) {
    if (done.has(s.id) || failed.has(s.id) || skipped.has(s.id)) continue;
    // Skip if any dependency failed or was skipped — propagate skip.
    if (s.depends_on.some((d) => failed.has(d) || skipped.has(d))) {
      skipped.add(s.id);
      continue;
    }
    if (s.depends_on.every((d) => done.has(d))) {
      out.push(s);
    }
  }
  return out;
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
      const userModelForPlanner: string | undefined =
        typeof body?.model === "string" && body.model.trim() ? body.model.trim() : undefined;
      plan = await generatePlannerPlan({
        userMessage,
        fileTree: files.map((f) => f.path),
        isEmpty,
        model: userModelForPlanner,
      });
    } catch (e: any) {
      await publish({
        type: "thinking",
        text: `Planner unavailable (${e?.message ?? "error"}); proceeding without structured plan.`,
      });
      plan = { intent: userMessage, scope: isEmpty ? "scratch_build" : "edit", steps: [], notes: "" };
    }

    // ──────────────────────────────────────────────────────────────────
    // SMART MODE DETECTION (authoritative)
    // `isEmpty` is the ONLY source of truth for scratch vs edit mode.
    // The planner often mislabels redesign/improve requests as
    // "scratch_build" even when real code exists, which causes the whole
    // app to be rewritten. We override that here:
    //   • isEmpty === true  → scratch_build (single-pass, full quality bar)
    //   • isEmpty === false → force edit mode (preserve existing code,
    //                         step-by-step orchestrator, change only what
    //                         was asked)
    // ──────────────────────────────────────────────────────────────────
    const isScratchBuild = isEmpty;
    if (isScratchBuild) {
      plan = {
        intent: plan.intent || userMessage,
        scope: "scratch_build",
        steps: [{
          id: "scratch_build_full",
          title: "Build the full app (scratch build — single executor pass)",
          description: "Generate ALL files, screens, components, design system, and seed data for the requested app in one pass. Follow the full scratch-build quality bar (design/guidelines memory, bulk_write_files, real images, motion, navigation, anti-toy rules).",
          agent: "frontend",
          parallelizable: false,
          depends_on: [],
          touches: ["/src/**"],
          risk: "high",
          rollback_hint: "Scratch builds are not rolled back automatically — restart the run instead.",
        }],
        notes: plan.notes,
      };
    } else if (plan.scope === "scratch_build") {
      // Planner wanted scratch_build but real files exist — downgrade to edit
      // so the executor preserves existing code and only patches what's asked.
      await publish({
        type: "thinking",
        text: "Existing project detected — switching to edit mode (planner suggested scratch_build, overridden to protect existing code).",
      });
      plan = { ...plan, scope: "edit" };
    }

    await updateRun(admin, runId, { plan: plan as any, mode: plan.scope });
    await publish({ type: "v2_plan", run_id: runId, plan });
    await publish({ type: "v2_phase", phase: "executing" });

    const stepsToRun = plan.steps.length > 0
      ? plan.steps
      : [{
          id: "s1",
          title: "Complete the user request",
          description: userMessage,
          agent: "general",
          parallelizable: false,
          depends_on: [],
          touches: [],
          risk: "med",
          rollback_hint: "Revert files modified during this step.",
        } as PlanStep];
    let finalError: string | null = null;
    const projectId: string | null = (body?.projectId ?? null) as string | null;

    // ─── DAG executor ──────────────────────────────────────────────
    // Walk the plan graph wave-by-wave. Each wave runs all currently
    // runnable steps in parallel (capped at PARALLEL_CAP). On step
    // failure after all retries, we restore the file snapshot taken
    // before the step started, mark the step failed, and propagate
    // skips to its dependents.
    const PARALLEL_CAP = 3;
    const done = new Set<string>();
    const failed = new Set<string>();
    const skipped = new Set<string>();
    const rolledBack: string[] = [];
    let waveIndex = 0;

    while (true) {
      const ready = nextRunnableSteps(stepsToRun, done, failed, skipped);
      if (ready.length === 0) break;

      // For scratch_build (single step) or non-parallelizable single steps,
      // run sequentially. Otherwise group up to PARALLEL_CAP in parallel.
      const wave = ready.slice(0, PARALLEL_CAP);
      waveIndex++;
      await publish({
        type: "thinking",
        text: wave.length === 1
          ? `Running step [${wave[0].id}] (${wave[0].title})…`
          : `Running ${wave.length} parallel steps: ${wave.map((s) => `[${s.id}]`).join(", ")}`,
      });

      const runOne = async (step: PlanStep, indexInPlan: number): Promise<StepRunResult> => {
        await publish({ type: "v2_step", step_index: indexInPlan, step_id: step.id });

        // Snapshot before the step runs (only when we have a project + touches + risk≥med).
        const shouldSnapshot = !!projectId && step.touches.length > 0 && step.risk !== "low" && plan.scope !== "scratch_build";
        const snapshot: FileSnapshot[] = shouldSnapshot
          ? await snapshotStepFiles({ admin, projectId, touches: step.touches })
          : [];
        if (shouldSnapshot) {
          await publish({
            type: "thinking",
            text: `Snapshot taken for [${step.id}]: ${snapshot.length} file(s) under ${step.touches.join(", ")}.`,
          });
        }

        let attempt = 0;
        let lastErr = "";
        let stepError: string | undefined;

        while (attempt <= MAX_RETRIES) {
          const userModel: string | undefined =
            typeof body?.model === "string" && body.model.trim() ? body.model.trim() : undefined;
          const executorModel = userModel ?? (attempt === 0 ? PRIMARY_MODEL : FALLBACK_EXECUTOR_MODEL);

          const { sawError, errorMsg } = await runExecutor({
            admin,
            runId,
            authToken: opts.authToken,
            body: {
              ...body,
              message: buildStepExecutionMessage({
                plan: { ...plan, steps: stepsToRun },
                step,
                stepIndex: indexInPlan,
                originalUserMessage: userMessage,
                attempt,
                lastErr,
                completedStepIds: Array.from(done),
                rolledBackStepIds: rolledBack,
              }),
              model: executorModel,
            },
            publish,
            suppressTerminalErrors: attempt < MAX_RETRIES,
            summarizeDoneAsV2: true,
          });

          if (sawError && attempt < MAX_RETRIES) {
            attempt++;
            lastErr = errorMsg ?? "unknown";
            await publish({ type: "v2_phase", phase: "retrying" });
            continue;
          }
          if (sawError) stepError = errorMsg ?? "executor error";
          break;
        }

        if (stepError) {
          // Rollback if we have a snapshot.
          let rb: { restored: number; deleted: number } | undefined;
          if (shouldSnapshot && projectId) {
            try {
              rb = await restoreSnapshot({
                admin,
                projectId,
                userId: opts.userId,
                snapshot,
                touches: step.touches,
              });
              rolledBack.push(step.id);
              await publish({
                type: "thinking",
                text: `↩️ Rolled back step [${step.id}]: restored ${rb.restored} file(s), removed ${rb.deleted} new file(s). Hint: ${step.rollback_hint}`,
              });
              await publish({
                type: "v2_rollback",
                step_id: step.id,
                restored: rb.restored,
                deleted: rb.deleted,
                hint: step.rollback_hint,
              });
            } catch (e: any) {
              await publish({
                type: "thinking",
                text: `Rollback for [${step.id}] failed: ${e?.message ?? "unknown"} (files left in current state).`,
              });
            }
          }
          return { step, ok: false, errorMsg: stepError, rolledBack: rb };
        }
        return { step, ok: true };
      };

      const indexOf = (id: string) => stepsToRun.findIndex((s) => s.id === id);
      const results = await Promise.allSettled(
        wave.map((s) => runOne(s, indexOf(s.id))),
      );

      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        const stepId = wave[i].id;
        if (r.status === "fulfilled" && r.value.ok) {
          done.add(stepId);
        } else {
          failed.add(stepId);
          const msg = r.status === "fulfilled"
            ? r.value.errorMsg ?? "step failed"
            : (r.reason?.message ?? "step crashed");
          if (!finalError) finalError = msg;
        }
      }

      // Stop if every remaining step is now blocked by failures.
      const stillRunnable = nextRunnableSteps(stepsToRun, done, failed, skipped);
      if (failed.size > 0 && stillRunnable.length === 0) break;
    }

    if (skipped.size > 0) {
      await publish({
        type: "thinking",
        text: `Skipped ${skipped.size} step(s) due to upstream failures: ${Array.from(skipped).join(", ")}`,
      });
    }

    await updateRun(admin, runId, {
      status: finalError ? "error" : "done",
      error_message: finalError,
      finished_at: new Date().toISOString(),
    });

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

  const { data: flagRow } = await adminClient
    .from("feature_flags")
    .select("enabled")
    .eq("user_id", user.id)
    .eq("flag_key", "orchestrator_v2")
    .maybeSingle();
  if (!flagRow?.enabled) {
    return new Response(
      JSON.stringify({ error: "orchestrator_v2 not enabled", fallback_to: "ai-agent" }),
      { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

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
    return new Response(
      JSON.stringify({ error: `failed to create run: ${runErr?.message}` }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
  const runId = runRow.id;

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
    })
  );

  console.info(`[v2] queued run ${runId} for user ${user.id}`);

  return new Response(
    JSON.stringify({ run_id: runId, status: "queued", mode: "background" }),
    { status: 202, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
});
