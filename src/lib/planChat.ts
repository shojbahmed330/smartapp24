// Plan Mode client — calls the `plan-chat` edge function and streams the
// assistant reply token-by-token. Plan mode NEVER writes code or files; it
// only discusses and plans. See supabase/functions/plan-chat/index.ts.

import { supabase } from "@/integrations/supabase/client";

export type PlanChatMessage = {
  role: "user" | "assistant" | "system";
  content: string;
};

export type PlanChatInput = {
  projectId?: string;
  projectName?: string;
  message: string;
  history?: PlanChatMessage[];
  files?: { path: string; content?: string }[];
};

/**
 * Stream a Plan Mode reply. Calls `onToken` for each delta and resolves with
 * the complete text once the stream finishes. Throws on transport / API errors.
 */
export async function streamPlanChat(
  input: PlanChatInput,
  onToken: (delta: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const { data: sess } = await supabase.auth.getSession();
  const token = sess.session?.access_token;
  if (!token) throw new Error("Sign in required to use Plan mode.");

  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/plan-chat`;
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      message: input.message,
      history: input.history ?? [],
      files: (input.files ?? []).map((f) => ({ path: f.path })),
      projectName: input.projectName ?? "",
    }),
    signal,
  });

  if (!resp.ok || !resp.body) {
    let msg = `Plan chat failed (${resp.status})`;
    try {
      const j = await resp.json();
      if (j?.error) msg = j.error;
    } catch { /* ignore */ }
    throw new Error(msg);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // SSE: lines of "data: {...}\n\n"
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      const line = part.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") return full;
      try {
        const json = JSON.parse(payload);
        const delta: string = json?.choices?.[0]?.delta?.content ?? "";
        if (delta) {
          full += delta;
          onToken(delta);
        }
      } catch { /* ignore malformed chunk */ }
    }
  }
  return full;
}
