import { useCallback } from "react";
import { useAgent } from "@/hooks/useAgent";
import { useCrossDeviceSync } from "@/hooks/useCrossDeviceSync";
import { AgentTranscript } from "./AgentTranscript";
import { AgentComposer, type AttachedImage } from "./AgentComposer";
import { SqlConfirmationGate } from "./SqlConfirmationGate";
import { ResumeBanner } from "./ResumeBanner";

/** True if the last assistant message looks incomplete (no text, or ends mid-tool). */
function lastTurnIncomplete(messages: any[]): boolean {
  if (!messages?.length) return false;
  const last = messages[messages.length - 1];
  if (last?.role !== "assistant") return false;
  const parts = Array.isArray(last?.parts) ? last.parts : [];
  if (parts.length === 0) return true;
  const lastPart = parts[parts.length - 1];
  if (lastPart?.type?.startsWith?.("tool-")) {
    const s = lastPart.state;
    if (s === "input-streaming" || s === "input-available") return true;
  }
  const hasText = parts.some((p: any) => p?.type === "text" && (p.text ?? "").trim().length > 0);
  return !hasText;
}

export const AgentChat = ({ projectId }: { projectId: string }) => {
  const { messages, sendMessage, status, stop, regenerate, refetch } = useAgent(projectId) as any;

  // Cross-device sync: when another device updates this project's chat / files / plan,
  // refresh local state so both windows stay aligned.
  useCrossDeviceSync(projectId, useCallback(() => { refetch?.(); }, [refetch]));

  const handleSend = (text: string, images: AttachedImage[]) => {
    const parts: any[] = [];
    if (text) parts.push({ type: "text", text });
    for (const img of images) {
      // Strip the `data:<mime>;base64,` prefix and pass raw base64 as `data`.
      // Passing the full data: URL as `url` makes the AI SDK / provider try to
      // `fetch()` it, and Deno's data: URL parser is strict about base64 — any
      // stray non-base64 byte (e.g. from accidental UTF-8 chars) throws
      // `InvalidBase64(UnexpectedSymbol(...))`. Sending raw base64 bypasses that.
      const base64 = (img.url.split(",")[1] ?? "").replace(/\s+/g, "");
      parts.push({ type: "file", mediaType: img.mediaType, data: base64, filename: img.filename } as any);
    }
    sendMessage({ parts } as any);
  };

  const showResume =
    (status === "ready" || status === "error") && lastTurnIncomplete(messages);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 min-h-0 overflow-hidden">
        <AgentTranscript messages={messages} status={status} onRetry={regenerate} />
      </div>
      <SqlConfirmationGate messages={messages} projectId={projectId} />
      <ResumeBanner visible={showResume} status={status} onContinue={() => regenerate?.()} />
      <div className="border-t border-border p-3 shrink-0">
        <AgentComposer status={status} onSend={handleSend} onStop={stop} />
      </div>
    </div>
  );
};
