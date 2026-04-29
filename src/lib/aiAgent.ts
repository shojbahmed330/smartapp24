// Agent SSE client — talks to the `ai-agent` edge function and parses the
// structured event stream into typed events the UI can render.
//
// The agent runs a multi-turn loop with tool calls (read_file, write_file,
// ask_user…), can pause and wait for the user to answer a multiple-choice
// question, and emits richer events (thinking, tool_call, tool_result,
// file_changed…). It is the only AI build pipeline.
import { supabase } from "@/integrations/supabase/client";

export type AgentMessage = { role: "user" | "assistant" | "system"; content: string };

export type AgentEvent =
  | { type: "iteration"; n: number }
  | { type: "thinking"; text: string }
  | { type: "tool_call"; id: string; name: string; args: any }
  | { type: "tool_result"; id: string; name: string; result: any }
  | { type: "ask_user"; id: string; question: string; options: string[]; allow_other?: boolean }
  | { type: "file_changed"; path: string; action: "created" | "updated" }
  | { type: "memory_updated"; key: string }
  | {
      type: "paused";
      reason: string;
      files_changed?: string[];
      // Full OpenAI-format conversation echoed by the backend so we can
      // resume with perfect tool_call continuity.
      history?: any[];
    }
  | {
      type: "auto_verify";
      ok: boolean;
      checked: number;
      issue_count: number;
      attempt?: number;
      final?: boolean;
      auto_fixes_applied?: number;
      issues?: { path: string; problem: string; severity?: "warn" | "error" }[];
    }
  | {
      type: "auto_fix";
      count: number;
      changed_paths: string[];
      fixes: { path: string; fix: string }[];
    }
  // Phase 11: non-blocking progress update with optional ETA.
  | {
      type: "progress";
      current: number;
      total: number;
      percent: number;
      label?: string;
      eta_seconds?: number | null;
    }
  | { type: "done"; summary: string; files_changed?: string[] }
  | { type: "error"; message: string }
  // V2 orchestrator events (only emitted when useV2=true)
  | { type: "v2_run"; run_id: string }
  | { type: "v2_phase"; phase: "planning" | "executing" | "retrying" | "summarizing" }
  | { type: "v2_plan"; run_id: string; plan: any }
  | { type: "v2_step"; step_index: number; step_id?: string }
  | { type: "v2_summary"; text: string }
  | { type: "v2_rollback"; step_id: string; restored: number; deleted: number; hint?: string }
  | { type: "v2_complete"; run_id: string };

export type AgentRunInput = {
  projectId: string;
  message: string;
  // Prior conversation (so the agent has context across turns and pauses).
  history?: AgentMessage[];
  // When resuming after an ask_user pause, pass the full OpenAI-format
  // history from the previous `paused` event. Opaque to the client — we
  // just round-trip it.
  resumedHistory?: any[];
  // Track B: opt-in to the V2 hybrid orchestrator (planner→executor split).
  // Gated by the `orchestrator_v2` feature flag server-side; if the user
  // doesn't have it, the v2 endpoint returns 403 and we transparently fall
  // back to v1.
  useV2?: boolean;
  // Project files (only forwarded for V2 — v1 fetches them server-side).
  files?: Array<{ path: string; content: string }>;
  // Phase 9: multi-modal chat attachments (images = data URLs, files = text).
  attachments?: Array<{ id?: string; name: string; kind: "file" | "image"; size?: number; content: string; mime?: string }>;
};

export async function runAgent(
  input: AgentRunInput,
  onEvent: (e: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const { data: sess } = await supabase.auth.getSession();
  const token = sess.session?.access_token;

  if (!token) {
    onEvent({ type: "error", message: "Sign in required to use the agent." });
    return;
  }

  // ───────── V2 path: background job + Realtime subscription ─────────
  if (input.useV2) {
    return runAgentV2(input, token, onEvent, signal);
  }

  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-agent`;

  // Read user-selected model override from localStorage (set via the
  // ModelSettingsMenu dropdown in the builder header). Empty/missing →
  // backend uses its default.
  const modelOverride =
    typeof window !== "undefined"
      ? (window.localStorage.getItem("lovable_agent_model") || "").trim() || undefined
      : undefined;


  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        projectId: input.projectId,
        message: input.message,
        messages: input.history ?? [],
        resumedHistory: input.resumedHistory ?? [],
        files: input.files ?? [],
        attachments: input.attachments ?? [],
        ...(modelOverride ? { model: modelOverride } : {}),
      }),
      signal,
    });
  } catch (err: any) {
    onEvent({
      type: "error",
      message: `Connection failed: ${err?.message || "network error"}`,
    });
    return;
  }

  if (!resp.ok || !resp.body) {
    let msg = `Agent request failed (${resp.status})`;
    try {
      const j = await resp.json();
      if (j?.error) msg = j.error;
    } catch {
      /* ignore */
    }
    if (resp.status === 429) msg = "Rate limit reached. Please wait a moment.";
    if (resp.status === 402) msg = "AI credits exhausted.";
    onEvent({ type: "error", message: msg });
    return;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawTerminal = false;

  // Sequence-based reorder buffer (mirrors src/lib/ai.ts).
  let nextSeq = 0;
  const pending = new Map<number, AgentEvent>();
  const flushPending = () => {
    while (pending.has(nextSeq)) {
      const ev = pending.get(nextSeq)!;
      pending.delete(nextSeq);
      nextSeq++;
      if (ev.type === "done" || ev.type === "error" || ev.type === "paused") sawTerminal = true;
      onEvent(ev);
    }
  };
  const dispatch = (raw: any) => {
    const seq = typeof raw?.seq === "number" ? raw.seq : null;
    const { seq: _s, ...event } = raw as any;
    const ev = event as AgentEvent;
    if (seq === null) {
      if (ev.type === "done" || ev.type === "error" || ev.type === "paused") sawTerminal = true;
      onEvent(ev);
      return;
    }
    if (seq < nextSeq) return;
    pending.set(seq, ev);
    flushPending();
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIdx: number;
      while ((sepIdx = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);
        for (const line of frame.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          const json = line.slice(6).trim();
          if (!json) continue;
          try {
            dispatch(JSON.parse(json));
          } catch (e) {
            console.warn("agent: bad SSE json", json);
          }
        }
      }
    }
    if (pending.size > 0) {
      const sorted = [...pending.entries()].sort((a, b) => a[0] - b[0]);
      for (const [, ev] of sorted) {
        if (ev.type === "done" || ev.type === "error" || ev.type === "paused") sawTerminal = true;
        onEvent(ev);
      }
      pending.clear();
    }
  } catch (err: any) {
    if (!sawTerminal) {
      onEvent({
        type: "error",
        message: `Stream interrupted: ${err?.message || "network error"}`,
      });
    }
    return;
  }

  if (!sawTerminal) {
    onEvent({
      type: "error",
      message: "Agent stream closed unexpectedly. Try again.",
    });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// V2 BACKGROUND-JOB CLIENT
// ═══════════════════════════════════════════════════════════════════════════
// V2 is queued — the edge function returns `{ run_id }` immediately and the
// real work happens inside `EdgeRuntime.waitUntil`. We then subscribe to
// Realtime UPDATEs on `agent_runs` and replay any new entries from the
// `events` jsonb array. A polling fallback covers Realtime hiccups.
// ═══════════════════════════════════════════════════════════════════════════
async function runAgentV2(
  input: AgentRunInput,
  token: string,
  onEvent: (e: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  // 1️⃣ Queue the job
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-agent-v2`;
  const modelOverride =
    typeof window !== "undefined"
      ? (window.localStorage.getItem("lovable_agent_model") || "").trim() || undefined
      : undefined;
  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        projectId: input.projectId,
        message: input.message,
        messages: input.history ?? [],
        resumedHistory: input.resumedHistory ?? [],
        files: input.files ?? [],
        ...(modelOverride ? { model: modelOverride } : {}),
      }),
      signal,
    });
  } catch (err: any) {
    onEvent({ type: "error", message: `Connection failed: ${err?.message || "network error"}` });
    return;
  }

  // Transparent fallback to v1 when v2 is disabled
  if (resp.status === 403) {
    console.warn("[aiAgent] v2 disabled for user, falling back to v1");
    return runAgent({ ...input, useV2: false }, onEvent, signal);
  }

  if (!resp.ok) {
    let msg = `Agent request failed (${resp.status})`;
    try { const j = await resp.json(); if (j?.error) msg = j.error; } catch {}
    if (resp.status === 429) msg = "Rate limit reached. Please wait a moment.";
    if (resp.status === 402) msg = "AI credits exhausted.";
    onEvent({ type: "error", message: msg });
    return;
  }

  let queued: { run_id?: string };
  try { queued = await resp.json(); }
  catch { onEvent({ type: "error", message: "Invalid queue response" }); return; }

  const runId = queued.run_id;
  if (!runId) {
    onEvent({ type: "error", message: "No run_id returned from v2" });
    return;
  }

  // 2️⃣ Subscribe + poll the events array
  let lastSeq = -1;
  let sawTerminal = false;
  let aborted = false;
  let lastMeaningfulProgressAt = Date.now();

  // Only suppress OUR OWN injected heartbeat notices — the model's own
  // thinking events must count as productive progress.
  const isIdleNotice = (ev: AgentEvent) =>
    ev.type === "thinking" &&
    /^\s*(Still waiting for the model to continue|Waiting for .*to start code generation)/.test(String(ev.text ?? ""));

  const pumpEvents = (events: any[] | null | undefined) => {
    if (sawTerminal || !Array.isArray(events)) return;
    // Events stored as { ...payload, seq, ts } — emit in seq order
    const fresh = events
      .filter((e) => typeof e?.seq === "number" && e.seq > lastSeq)
      .sort((a, b) => a.seq - b.seq);
    for (const e of fresh) {
      lastSeq = e.seq;
      const { seq: _s, ts: _t, ...payload } = e;
      const ev = payload as AgentEvent;
      onEvent(ev);
      if (!isIdleNotice(ev)) lastMeaningfulProgressAt = Date.now();
      if (ev.type === "done" || ev.type === "error" || ev.type === "paused" ||
          (ev as any).type === "v2_complete") {
        sawTerminal = true;
        break;
      }
    }
  };

  // Initial fetch (in case Realtime takes a moment to wire up)
  const fetchOnce = async () => {
    if (sawTerminal || aborted) return;
    const { data } = await supabase
      .from("agent_runs")
      .select("events,status,error_message")
      .eq("id", runId)
      .maybeSingle();
    if (!data) return;
    pumpEvents(data.events as any[]);
    if (!sawTerminal && (data.status === "done" || data.status === "error")) {
      // Backstop — events may have terminal flag, but in case not, synthesize
      if (data.status === "error") {
        onEvent({ type: "error", message: data.error_message ?? "agent failed" });
      } else {
        onEvent({ type: "done", summary: "" });
      }
      sawTerminal = true;
    }
  };

  await fetchOnce();
  if (sawTerminal) return;

  // Realtime subscription
  const channelName = `agent_run:${runId}:${Math.random().toString(36).slice(2, 8)}`;
  const channel = supabase
    .channel(channelName)
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "agent_runs", filter: `id=eq.${runId}` },
      (payload) => {
        const row: any = (payload as any).new;
        if (!row) return;
        pumpEvents(row.events);
        if (!sawTerminal && (row.status === "done" || row.status === "error")) {
          if (row.status === "error") {
            onEvent({ type: "error", message: row.error_message ?? "agent failed" });
          } else {
            onEvent({ type: "done", summary: "" });
          }
          sawTerminal = true;
        }
      },
    )
    .subscribe();

  signal?.addEventListener("abort", () => {
    aborted = true;
  });

  // Poll fallback every 3s in case Realtime drops events
  const pollIntervalMs = 3000;
  const maxWaitMs = 560 * 1000; // Backend keeps the V2 worker alive for long code-generation turns
  const startedAt = Date.now();

  while (!sawTerminal && !aborted) {
    await new Promise((r) => setTimeout(r, pollIntervalMs));
    if (sawTerminal || aborted) break;
    if (Date.now() - startedAt > maxWaitMs || Date.now() - lastMeaningfulProgressAt > 270 * 1000) {
      onEvent({ type: "error", message: "Code generation stalled after several minutes without a new event." });
      break;
    }
    await fetchOnce();
  }

  try { await supabase.removeChannel(channel); } catch { /* ignore */ }
}
