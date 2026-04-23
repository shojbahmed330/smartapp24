// Agent SSE client — talks to the `ai-agent` edge function and parses the
// structured event stream into typed events the UI can render.
//
// The agent is fundamentally different from `streamAI` in src/lib/ai.ts:
//   - It runs a multi-turn loop with tool calls (read_file, write_file, ask_user…)
//   - It can pause and wait for the user to answer a multiple-choice question
//   - It emits richer events (thinking, tool_call, tool_result, file_changed…)
import { supabase } from "@/integrations/supabase/client";

export type AgentMessage = { role: "user" | "assistant" | "system"; content: string };

export type AgentEvent =
  | { type: "iteration"; n: number }
  | { type: "thinking"; text: string }
  | { type: "tool_call"; id: string; name: string; args: any }
  | { type: "tool_result"; id: string; name: string; result: any }
  | { type: "ask_user"; id: string; question: string; options: string[]; allow_other?: boolean }
  | { type: "file_changed"; path: string; action: "created" | "updated" }
  | {
      type: "paused";
      reason: string;
      files_changed?: string[];
      // Full OpenAI-format conversation echoed by the backend so we can
      // resume with perfect tool_call continuity.
      history?: any[];
    }
  | { type: "done"; summary: string; files_changed?: string[] }
  | { type: "error"; message: string };

export type AgentRunInput = {
  projectId: string;
  message: string;
  // Prior conversation (so the agent has context across turns and pauses).
  history?: AgentMessage[];
  // When resuming after an ask_user pause, pass the full OpenAI-format
  // history from the previous `paused` event. Opaque to the client — we
  // just round-trip it.
  resumedHistory?: any[];
};

export async function runAgent(
  input: AgentRunInput,
  onEvent: (e: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-agent`;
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

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // SSE frames are separated by "\n\n", and each frame contains one or
      // more "data: …" lines. We only care about the "data:" lines.
      let sepIdx: number;
      while ((sepIdx = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);
        for (const line of frame.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          const json = line.slice(6).trim();
          if (!json) continue;
          try {
            const event = JSON.parse(json) as AgentEvent;
            if (event.type === "done" || event.type === "error" || event.type === "paused") {
              sawTerminal = true;
            }
            onEvent(event);
          } catch (e) {
            console.warn("agent: bad SSE json", json);
          }
        }
      }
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
