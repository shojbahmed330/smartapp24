import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  EXECUTOR_FIRST_EVENT_TIMEOUT_MS,
  EXECUTOR_IDLE_HEARTBEAT_MS,
  EXECUTOR_IDLE_NOTICE_MS,
  EXECUTOR_NEXT_EVENT_TIMEOUT_MS,
  EXECUTOR_TOTAL_TIMEOUT_MS,
  OUR_IDLE_NOTICE_PREFIX,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
} from "../config.ts";

/**
 * Streams the v1 ai-agent edge function as the executor for a single step.
 * Forwards SSE events to the publisher, with idle/heartbeat handling and
 * timeout detection. Returns whether an error was observed.
 */
export async function runExecutor(opts: {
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

  // Track ANY raw SSE event receipt (including model thinking) as activity.
  // Only OUR injected idle notices are excluded from the productive flag.
  let sawAnyModelEvent = false;
  let lastAnyEventAt = startedAt;

  let lastProductiveEventAt = startedAt;
  let lastIdleNoticeAt = 0;

  const processEvent = async (evt: any) => {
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
      const raw = typeof evt.summary === "string" ? evt.summary.trim() : "";
      // Strip noise the model sometimes echoes back into the final text:
      //  • raw {"path":"…","content":"…"} blobs (it just repeated the tool call)
      //  • triple-backtick code fences (full file dumps)
      //  • leading "Assistant:" labels
      // and collapse to a short single-line step summary.
      const cleaned = raw
        .replace(/```[\s\S]*?```/g, "")                         // fenced code blocks
        .replace(/\{\s*"path"\s*:[\s\S]*?"content"\s*:[\s\S]*?\}/g, "") // raw tool-call dumps
        .replace(/^\s*Assistant\s*:\s*/i, "")
        .replace(/\s+/g, " ")
        .trim();
      const text = cleaned.length > 0
        ? (cleaned.length > 240 ? cleaned.slice(0, 240) + "…" : cleaned)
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

        if (!sawAnyModelEvent && rawIdleFor >= EXECUTOR_FIRST_EVENT_TIMEOUT_MS) {
          throw new Error(
            `No events received after ${Math.round(elapsed / 1000)}s from ${String(opts.body.model ?? "model")}`
          );
        }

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
