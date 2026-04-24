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
  | { type: "debug"; message: string; path?: string }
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
// Auto-resumes on premature disconnects (edge function timeout, network blip)
// up to MAX_AUTO_RESUMES times, so the user doesn't have to type "continue"
// when the SSE stream dies mid-generation.
const MAX_AUTO_RESUMES = 2;

export async function streamAI(
  mode: "generate" | "edit",
  userMessage: string,
  context: { plan?: ProjectPlan | null; files?: ProjectFile[]; projectId?: string | null },
  onEvent: (e: StreamEvent) => void,
  signal?: AbortSignal,
  _resumeAttempt = 0,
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
  // Track newly written files during THIS attempt so an auto-resume can include
  // them in `files` context — preventing the resumed run from re-writing them.
  const newlyWrittenFiles: ProjectFile[] = [];

  let nextSeq = 0;
  const pending = new Map<number, StreamEvent>();
  // Suppress the user-visible "connection dropped — type continue" message when
  // we're about to auto-resume. The auto-resume will surface its own status.
  let suppressFinalError = false;
  const flushPending = () => {
    while (pending.has(nextSeq)) {
      const ev = pending.get(nextSeq)!;
      pending.delete(nextSeq);
      nextSeq++;
      if (ev.type === "done" || ev.type === "error") sawDone = true;
      if (ev.type === "file") {
        newlyWrittenFiles.push({ path: ev.path, content: ev.content } as ProjectFile);
      }
      onEvent(ev);
    }
  };
  const dispatch = (raw: any) => {
    sawAnyEvent = true;
    const seq = typeof raw?.seq === "number" ? raw.seq : null;
    const { seq: _s, ...event } = raw as any;
    const ev = event as StreamEvent;
    if (seq === null) {
      if (ev.type === "done" || ev.type === "error") sawDone = true;
      if (ev.type === "file") {
        newlyWrittenFiles.push({ path: ev.path, content: ev.content } as ProjectFile);
      }
      onEvent(ev);
      return;
    }
    if (seq < nextSeq) return;
    pending.set(seq, ev);
    flushPending();
  };

  const tryAutoResume = async (reason: string): Promise<boolean> => {
    if (sawDone) return false;
    if (signal?.aborted) return false;
    if (_resumeAttempt >= MAX_AUTO_RESUMES) return false;
    if (!sawAnyEvent && _resumeAttempt === 0) return false; // never started — let the error bubble
    suppressFinalError = true;
    onEvent({
      type: "status",
      message: `🔄 Connection ${reason} — auto-resuming (attempt ${_resumeAttempt + 1}/${MAX_AUTO_RESUMES})…`,
    });
    // Merge any files we just wrote into the context so the resumed run sees
    // them as "already done" and skips re-planning them.
    const mergedFiles = [
      ...(context.files ?? []),
      ...newlyWrittenFiles.filter(
        (nf) => !(context.files ?? []).some((f) => f.path === nf.path),
      ),
    ];
    try {
      await streamAI(
        mode,
        "continue",
        { ...context, files: mergedFiles },
        onEvent,
        signal,
        _resumeAttempt + 1,
      );
      return true;
    } catch (e: any) {
      onEvent({
        type: "error",
        message: `Auto-resume failed: ${e?.message || "unknown error"}. Type 'continue' to retry manually.`,
      });
      return true;
    }
  };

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
          dispatch(JSON.parse(json));
        } catch {
          buffer = line + "\n" + buffer;
          break;
        }
      }
    }
    if (pending.size > 0) {
      const sorted = [...pending.entries()].sort((a, b) => a[0] - b[0]);
      for (const [, ev] of sorted) {
        if (ev.type === "done" || ev.type === "error") sawDone = true;
        onEvent(ev);
      }
      pending.clear();
    }
  } catch (err: any) {
    if (!sawDone) {
      const resumed = await tryAutoResume("dropped");
      if (resumed) return;
      onEvent({
        type: "error",
        message: sawAnyEvent
          ? "Connection dropped mid-generation. Type 'continue' to resume from where it stopped."
          : `Connection failed: ${err?.message || "network error"}. Try again.`,
      });
    }
    return;
  }

  if (!sawDone && sawAnyEvent) {
    const resumed = await tryAutoResume("closed early");
    if (resumed || suppressFinalError) return;
    onEvent({
      type: "error",
      message: "Server closed the connection before finishing. Type 'continue' to resume from where it stopped.",
    });
  }
}
