// AI service — supports both non-streaming (plan/chat) and streaming (generate/edit).
import { supabase } from "@/integrations/supabase/client";
import type { ChatMode, ProjectPlan, ProjectFile } from "./store";

export type AIResponse = {
  text: string;
  plan?: ProjectPlan;
  files?: ProjectFile[];
  error?: string;
};

export type StreamEvent =
  | { type: "status"; message: string }
  | { type: "stub"; path: string; content: string }
  | { type: "file"; path: string; content: string }
  | { type: "ask_user"; id: string; question: string; options: string[]; allow_other?: boolean }
  | { type: "done"; summary: string }
  | { type: "error"; message: string };

// Non-streaming call for plan/chat modes
export async function callAI(
  mode: ChatMode,
  userMessage: string,
  context: { plan?: ProjectPlan | null; files?: ProjectFile[]; projectId?: string | null } = {}
): Promise<AIResponse> {
  const { data, error } = await supabase.functions.invoke("ai-chat", {
    body: {
      mode,
      userMessage,
      plan: context.plan ?? null,
      files: context.files ?? [],
      projectId: context.projectId ?? null,
    },
  });

  if (error) {
    const msg = error.message || "AI request failed";
    return { text: `⚠️ ${msg}`, error: msg };
  }
  if (data?.error) return { text: `⚠️ ${data.error}`, error: data.error };

  return { text: data?.text || "Done.", plan: data?.plan };
}

// Streaming call for generate/edit modes — emits events as files are written.
export async function streamAI(
  mode: "generate" | "edit",
  userMessage: string,
  context: { plan?: ProjectPlan | null; files?: ProjectFile[]; projectId?: string | null },
  onEvent: (e: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-chat`;
  const { data: sess } = await supabase.auth.getSession();
  const token = sess.session?.access_token;

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${token || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
    },
    body: JSON.stringify({
      mode,
      userMessage,
      plan: context.plan ?? null,
      files: context.files ?? [],
      projectId: context.projectId ?? null,
    }),
    signal,
  });

  if (!resp.ok || !resp.body) {
    if (resp.status === 429) throw new Error("Rate limit reached. Please wait a moment.");
    if (resp.status === 402) throw new Error("AI credits exhausted.");
    throw new Error(`AI request failed (${resp.status})`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawDone = false;
  let sawAnyEvent = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let idx: number;
      while ((idx = buffer.indexOf("\n")) !== -1) {
        let line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (line.endsWith("\r")) line = line.slice(0, -1);
        if (!line.startsWith("data: ")) continue;
        const json = line.slice(6).trim();
        if (!json) continue;
        try {
          const event = JSON.parse(json) as StreamEvent;
          sawAnyEvent = true;
          if (event.type === "done" || event.type === "error") sawDone = true;
          onEvent(event);
        } catch {
          // partial JSON — put back
          buffer = line + "\n" + buffer;
          break;
        }
      }
    }
  } catch (err: any) {
    // Network drop mid-stream. If we already received "done"/"error" this is
    // benign; otherwise surface it so the UI can offer a clean retry.
    if (!sawDone) {
      onEvent({
        type: "error",
        message: sawAnyEvent
          ? "Connection dropped mid-generation. Type 'continue' to resume from where it stopped."
          : `Connection failed: ${err?.message || "network error"}. Try again.`,
      });
    }
    return;
  }

  // Stream ended cleanly but server never sent a terminal event — likely a
  // premature WebSocket close on the edge function side.
  if (!sawDone && sawAnyEvent) {
    onEvent({
      type: "error",
      message: "Server closed the connection before finishing. Type 'continue' to resume from where it stopped.",
    });
  }
}
