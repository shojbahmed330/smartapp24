import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { ChatMessage, Project } from "@/lib/store";

interface Args {
  project: Project | null;
  setProject: React.Dispatch<React.SetStateAction<Project | null>>;
  loading: boolean;
  online: boolean;
  agentSend: (text: string) => Promise<unknown>;
  resetHeal: () => void;
  pushSnapshot: () => void;
}

/**
 * Unified send pipeline:
 *  - Offline → enqueue + replay when back online
 *  - Online  → snapshot for undo, then dispatch to the agent
 *  - Tracks `lastFailed` so a Retry button can replay the last failed prompt
 */
export function useBuilderSend({ project, setProject, loading, online, agentSend, resetHeal, pushSnapshot }: Args) {
  const [queue, setQueue] = useState<string[]>([]);
  const [lastFailed, setLastFailed] = useState<string | null>(null);
  const inFlightKey = useRef<string | null>(null);

  const handleSend = useCallback(
    async (text: string) => {
      if (inFlightKey.current === text) return;
      inFlightKey.current = text;
      try {
        const isHeal = text.startsWith("The live preview crashed");
        if (!isHeal) resetHeal();

        if (!online) {
          setQueue((q) => [...q, text]);
          const note: ChatMessage = {
            id: `queued-${Date.now()}`,
            role: "assistant",
            content: `📥 Queued — you're offline. I'll send "${text.slice(0, 60)}${text.length > 60 ? "…" : ""}" as soon as you're back online.`,
            mode: "agent",
            createdAt: Date.now(),
          };
          setProject((prev) =>
            prev
              ? {
                  ...prev,
                  messages: [
                    ...prev.messages,
                    { id: `user-${Date.now()}`, role: "user", content: text, mode: "agent", createdAt: Date.now() },
                    note,
                  ],
                }
              : prev,
          );
          toast.warning("Offline — message queued", {
            description: "It'll send automatically when your connection returns.",
          });
          return;
        }

        if (!isHeal) pushSnapshot();

        try {
          await agentSend(text);
          setLastFailed(null);
        } catch (e: any) {
          if (!navigator.onLine) {
            setQueue((q) => [...q, text]);
            toast.warning("Connection lost — message re-queued for when you're back online.");
          } else {
            toast.error(e?.message || "Agent run failed", {
              action: { label: "Retry", onClick: () => void handleSend(text) },
            });
            setLastFailed(text);
          }
        }
      } finally {
        inFlightKey.current = null;
      }
    },
    [online, resetHeal, pushSnapshot, agentSend, setProject],
  );

  // Drain queued offline messages once back online.
  useEffect(() => {
    if (!online || queue.length === 0 || loading || !project) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    toast.success(`Back online — sending ${rest.length + 1} queued message${rest.length ? "s" : ""}…`);
    void handleSend(next);
  }, [loading, online, project, queue, handleSend]);

  const handleRetry = useCallback(() => {
    if (!lastFailed) return;
    const text = lastFailed;
    setLastFailed(null);
    void handleSend(text);
  }, [lastFailed, handleSend]);

  const handleResumeBuild = useCallback(() => {
    if (loading) return;
    void handleSend("continue from where you stopped");
  }, [loading, handleSend]);

  return { handleSend, handleRetry, handleResumeBuild, queue, lastFailed };
}
