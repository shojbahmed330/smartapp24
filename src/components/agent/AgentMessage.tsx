import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { AgentToolPart } from "./AgentToolPart";

export const AgentMessage = ({ message }: { message: any }) => {
  return (
    <Message from={message.role}>
      <MessageContent>
        {message.parts?.map((part: any, i: number) => {
          if (part.type === "text") {
            return message.role === "assistant" ? (
              <MessageResponse key={i}>{part.text}</MessageResponse>
            ) : (
              <span key={i}>{part.text}</span>
            );
          }
          if (part.type === "file" && typeof part.mediaType === "string" && part.mediaType.startsWith("image/")) {
            return (
              <img
                key={i}
                src={part.url}
                alt={part.filename ?? "attachment"}
                className="max-h-64 rounded-md border border-border my-2"
              />
            );
          }
          if (typeof part.type === "string" && part.type.startsWith("tool-")) {
            return <AgentToolPart key={i} part={part} />;
          }
          return null;
        })}
      </MessageContent>
    </Message>
  );
};
