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
      issues?: { path: string; problem: string; severity?: "warn" | "error" }[];
    }
  | { type: "done"; summary: string; files_changed?: string[] }
  | { type: "error"; message: string }
  // V2 orchestrator events (only emitted when useV2=true)
  | { type: "v2_run"; run_id: string }
  | { type: "v2_phase"; phase: "planning" | "executing" | "retrying" | "summarizing" }
  | { type: "v2_plan"; run_id: string; plan: any }
  | { type: "v2_summary"; text: string }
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
};

export async function runAgent(
  input: AgentRunInput,
  onEvent: (e: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const fnName = input.useV2 ? "ai-agent-v2" : "ai-agent";
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${fnName}`;
  const { data: sess } = await supabase.auth.getSession();
  const token = sess.session?.access_token;

  if (!token) {
    onEvent({ type: "error", message: "Sign in required to use the agent." });
    return;
  }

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

  // V2 fallback: if v2 endpoint rejects (flag disabled / 403), transparently
  // re-run via v1 so the user never sees a hard failure.
  if (input.useV2 && resp.status === 403) {
    console.warn("[aiAgent] v2 disabled for user, falling back to v1");
    return runAgent({ ...input, useV2: false }, onEvent, signal);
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
