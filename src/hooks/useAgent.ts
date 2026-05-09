import { useChat } from "@ai-sdk/react";
import { useMemo } from "react";
import { createAgentTransport } from "@/lib/agent/transport";

export function useAgent(projectId: string, initialMessages: any[] = []) {
  const transport = useMemo(() => createAgentTransport(projectId), [projectId]);
  // Cast to any: ai + @ai-sdk/react ship duplicated nested types but run identically.
  return useChat({
    id: projectId,
    transport: transport as any,
    messages: initialMessages as any,
  });
}
