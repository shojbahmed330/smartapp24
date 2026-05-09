import { useChat } from "@ai-sdk/react";
import { useMemo } from "react";
import type { UIMessage } from "ai";
import { createAgentTransport } from "@/lib/agent/transport";

export function useAgent(projectId: string, initialMessages: UIMessage[] = []) {
  const transport = useMemo(() => createAgentTransport(projectId), [projectId]);
  return useChat({
    id: projectId,
    transport,
    messages: initialMessages,
  });
}
