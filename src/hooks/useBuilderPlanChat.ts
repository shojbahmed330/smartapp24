import { useCallback } from "react";
import { toast } from "sonner";
import { streamPlanChat } from "@/lib/planChat";
import { addMessage as persistMessage, type ChatMessage, type Project } from "@/lib/store";

interface Args {
  project: Project | null;
  setProject: React.Dispatch<React.SetStateAction<Project | null>>;
  setLoading: (v: boolean) => void;
  abortRef: React.MutableRefObject<AbortController | null>;
  online: boolean;
}

/**
 * Plan-mode (discussion-only) chat handler.
 * Streams a reply from the plan-chat edge function and appends both messages
 * to the project transcript. Does NOT touch files or run agent tools.
 */
export function useBuilderPlanChat({ project, setProject, setLoading, abortRef, online }: Args) {
  return useCallback(
    async (text: string) => {
      if (!project) return;
      if (!online) {
        toast.warning("Offline — Plan mode needs an internet connection.");
        return;
      }
      const projectId = project.id;
      const now = Date.now();
      const userMsg: ChatMessage = { id: `user-${now}`, role: "user", content: text, mode: "plan", createdAt: now };
      const assistantId = `plan-${now}`;
      const assistantMsg: ChatMessage = { id: assistantId, role: "assistant", content: "", mode: "plan", createdAt: now + 1 };

      setProject((prev) => (prev ? { ...prev, messages: [...prev.messages, userMsg, assistantMsg] } : prev));
      setLoading(true);
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      const history = (project.messages ?? []).map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));

      try {
        const full = await streamPlanChat(
          { projectId, message: text, history },
          (delta) => {
            setProject((prev) =>
              prev
                ? {
                    ...prev,
                    messages: prev.messages.map((m) =>
                      m.id === assistantId ? { ...m, content: m.content + delta } : m,
                    ),
                  }
                : prev,
            );
          },
          ctrl.signal,
        );

        if (projectId) {
          try {
            await persistMessage(projectId, { role: "user", content: text, mode: "plan" });
            await persistMessage(projectId, { role: "assistant", content: full, mode: "plan" });
          } catch {
            /* persistence failure shouldn't break the chat */
          }
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          toast.error(err?.message ?? "Plan mode failed");
          setProject((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    m.id === assistantId ? { ...m, content: `⚠ ${err?.message ?? "Plan mode failed"}` } : m,
                  ),
                }
              : prev,
          );
        }
      } finally {
        setLoading(false);
        abortRef.current = null;
      }
    },
    [project, setProject, setLoading, abortRef, online],
  );
}
