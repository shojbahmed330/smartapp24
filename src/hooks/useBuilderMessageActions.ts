import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { branchProject, deleteMessage, type Project } from "@/lib/store";

interface Args {
  project: Project | null;
  setProject: React.Dispatch<React.SetStateAction<Project | null>>;
  loading: boolean;
  agentSend: (text: string, autoSend?: boolean, autoFix?: boolean, attachments?: any[]) => unknown;
}

/**
 * Per-message actions: regenerate the last assistant reply, delete a message,
 * branch the conversation into a new project from a chosen point.
 */
export function useBuilderMessageActions({ project, setProject, loading, agentSend }: Args) {
  const navigate = useNavigate();

  const handleRegenerate = useCallback(
    (messageId: string) => {
      if (loading) return;
      setProject((prev) => {
        if (!prev) return prev;
        const idx = prev.messages.findIndex((m) => m.id === messageId);
        if (idx < 0) return prev;
        const target = prev.messages[idx];
        if (target.role !== "assistant") return prev;
        let userIdx = idx - 1;
        while (userIdx >= 0 && prev.messages[userIdx].role !== "user") userIdx--;
        if (userIdx < 0) return prev;
        const userPrompt = prev.messages[userIdx].content;
        deleteMessage(target.id).catch(() => {});
        const messages = prev.messages.filter((m) => m.id !== target.id);
        setTimeout(() => agentSend(userPrompt, false, false, []), 0);
        return { ...prev, messages };
      });
    },
    [loading, setProject, agentSend],
  );

  const handleDeleteMessage = useCallback(
    (messageId: string) => {
      setProject((prev) => (prev ? { ...prev, messages: prev.messages.filter((m) => m.id !== messageId) } : prev));
      deleteMessage(messageId)
        .then(() => toast.success("Message deleted"))
        .catch((e) => toast.error(e?.message || "Could not delete message"));
    },
    [setProject],
  );

  const handleBranchMessage = useCallback(
    (messageId: string) => {
      const projId = project?.id;
      if (!projId) return;
      const t = toast.loading("Creating branch…");
      branchProject(projId, messageId)
        .then((newId) => {
          toast.dismiss(t);
          toast.success("Branched into a new project");
          navigate(`/dashboard/${newId}`);
        })
        .catch((e) => {
          toast.dismiss(t);
          toast.error(e?.message || "Could not branch project");
        });
    },
    [project?.id, navigate],
  );

  return { handleRegenerate, handleDeleteMessage, handleBranchMessage };
}
