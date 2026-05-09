import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { AgentMessage } from "./AgentMessage";
import { PlanProgress } from "./PlanProgress";

interface Props {
  messages: any[];
  status: "submitted" | "streaming" | "ready" | "error";
}

export const AgentTranscript = ({ messages, status }: Props) => {
  return (
    <Conversation>
      <ConversationContent>
        <PlanProgress messages={messages} />
        {messages.map((m) => <AgentMessage key={m.id} message={m} />)}
        {status === "submitted" && <Shimmer>Thinking...</Shimmer>}
      </ConversationContent>
      <ConversationScrollButton />
    </Conversation>
  );
};
