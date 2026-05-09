import type { UIMessage } from "ai";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { AgentToolPart } from "./AgentToolPart";

export const AgentMessage = ({ message }: { message: UIMessage }) => {
  return (
    <Message from={message.role}>
      <MessageContent>
        {message.parts.map((part, i) => {
          if (part.type === "text") {
            return message.role === "assistant" ? (
              <MessageResponse key={i}>{part.text}</MessageResponse>
            ) : (
              <span key={i}>{part.text}</span>
            );
          }
          if (part.type.startsWith("tool-")) {
            return <AgentToolPart key={i} part={part as any} />;
          }
          return null;
        })}
      </MessageContent>
    </Message>
  );
};
