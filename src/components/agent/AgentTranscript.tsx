import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { AgentMessage } from "./AgentMessage";
import { PlanProgress } from "./PlanProgress";

interface Props {
  messages: any[];
  status: "submitted" | "streaming" | "ready" | "error";
  onRetry?: () => void;
}

export const AgentTranscript = ({ messages, status, onRetry }: Props) => {
  // Find the last assistant message — that's the one currently streaming
  // (when status === "streaming") and the one Retry should regenerate.
  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;

  return (
    <Conversation className="min-h-0 h-full">
      <ConversationContent className="min-h-full pb-6">
        <PlanProgress messages={messages} />
        {messages.map((m) => (
          <AgentMessage
            key={m.id}
            message={m}
            isStreaming={status === "streaming" && m.id === lastAssistantId}
            onRetry={m.role === "assistant" && m.id === lastAssistantId ? onRetry : undefined}
          />
        ))}
        {status === "submitted" && <Shimmer>Thinking...</Shimmer>}
      </ConversationContent>
      <ConversationScrollButton />
    </Conversation>
  );
};
