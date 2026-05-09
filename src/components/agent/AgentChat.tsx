import { useAgent } from "@/hooks/useAgent";
import { AgentTranscript } from "./AgentTranscript";
import { AgentComposer } from "./AgentComposer";

export const AgentChat = ({ projectId }: { projectId: string }) => {
  const { messages, sendMessage, status, stop } = useAgent(projectId);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 min-h-0 overflow-hidden">
        <AgentTranscript messages={messages} status={status} />
      </div>
      <div className="border-t border-border p-3 shrink-0">
        <AgentComposer
          status={status}
          onSend={(text) => sendMessage({ text })}
          onStop={stop}
        />
      </div>
    </div>
  );
};
