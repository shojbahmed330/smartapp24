import { useCallback } from "react";
import { useAgent } from "@/hooks/useAgent";
import { useCrossDeviceSync } from "@/hooks/useCrossDeviceSync";
import { AgentTranscript } from "./AgentTranscript";
import { AgentComposer, type AttachedImage } from "./AgentComposer";
import { SqlConfirmationGate } from "./SqlConfirmationGate";
import { ResumeBanner } from "./ResumeBanner";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const messageText = (m: any): string =>
  Array.isArray(m?.parts)
    ? m.parts.filter((p: any) => p?.type === "text").map((p: any) => p.text ?? "").join("\n")
    : String(m?.content ?? "");

export const AgentChat = ({ projectId }: { projectId: string }) => {
  const { messages, sendMessage, status, stop, regenerate, refetch, setMessages } =
    useAgent(projectId) as any;

  // Cross-device sync: when another device updates this project's chat / files / plan,
  // refresh local state so both windows stay aligned.
  useCrossDeviceSync(projectId, useCallback(() => { refetch?.(); }, [refetch]));

  const handleSend = (text: string, images: AttachedImage[]) => {
    const parts: any[] = [];
    if (text) parts.push({ type: "text", text });
    for (const img of images) {
      const base64 = (img.url.split(",")[1] ?? "").replace(/\s+/g, "");
      parts.push({ type: "file", mediaType: img.mediaType, data: base64, filename: img.filename } as any);
    }
    sendMessage({ parts } as any);
  };

  // Find the matching DB row for a local user message (id may not match for
  // freshly-sent messages — fall back to most recent matching content).
  const findDbId = useCallback(async (msg: any): Promise<string | null> => {
    if (msg?.id && UUID_RE.test(msg.id)) {
      const { data } = await supabase
        .from("chat_messages")
        .select("id")
        .eq("id", msg.id)
        .maybeSingle();
      if (data?.id) return data.id;
    }
    const text = messageText(msg).trim();
    if (!text) return null;
    const { data } = await supabase
      .from("chat_messages")
      .select("id")
      .eq("project_id", projectId)
      .eq("role", "user")
      .eq("content", text)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return data?.id ?? null;
  }, [projectId]);

  const handleDeleteUser = useCallback(async (msg: any) => {
    try {
      const dbId = await findDbId(msg);
      if (dbId) {
        const { error } = await supabase.from("chat_messages").delete().eq("id", dbId);
        if (error) throw error;
      }
      setMessages?.((prev: any[]) => prev.filter((m) => m.id !== msg.id));
    } catch (e: any) {
      toast.error(e?.message ?? "Could not delete message");
    }
  }, [findDbId, setMessages]);

  const handleEditUser = useCallback(async (msg: any, newText: string) => {
    const trimmed = newText.trim();
    if (!trimmed) return;
    try {
      const dbId = await findDbId(msg);
      if (dbId) {
        const newParts = [
          { type: "text", text: trimmed },
          ...((msg.parts ?? []).filter((p: any) => p?.type !== "text")),
        ];
        const { error } = await supabase
          .from("chat_messages")
          .update({ content: trimmed, parts: newParts })
          .eq("id", dbId);
        if (error) throw error;
      }
      setMessages?.((prev: any[]) =>
        prev.map((m) => {
          if (m.id !== msg.id) return m;
          const otherParts = (m.parts ?? []).filter((p: any) => p?.type !== "text");
          return { ...m, parts: [{ type: "text", text: trimmed }, ...otherParts] };
        }),
      );
    } catch (e: any) {
      toast.error(e?.message ?? "Could not edit message");
    }
  }, [findDbId, setMessages]);

  const handleResendUser = useCallback((msg: any) => {
    const parts = (msg.parts ?? []).filter(
      (p: any) => p?.type === "text" || p?.type === "file",
    );
    if (parts.length === 0) {
      const text = messageText(msg);
      if (!text.trim()) return;
      sendMessage({ parts: [{ type: "text", text }] } as any);
      return;
    }
    sendMessage({ parts } as any);
  }, [sendMessage]);

  const showResume =
    (status === "ready" || status === "error") && lastTurnIncomplete(messages);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 min-h-0 overflow-hidden">
        <AgentTranscript
          messages={messages}
          status={status}
          onRetry={regenerate}
          onDeleteUser={handleDeleteUser}
          onEditUser={handleEditUser}
          onResendUser={handleResendUser}
        />
      </div>
      <SqlConfirmationGate messages={messages} projectId={projectId} />
      <ResumeBanner visible={showResume} status={status} onContinue={() => regenerate?.()} />
      <div className="border-t border-border p-3 shrink-0">
        <AgentComposer status={status} onSend={handleSend} onStop={stop} />
      </div>
    </div>
  );
};
