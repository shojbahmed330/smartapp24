import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { AgentToolPart } from "./AgentToolPart";
import { StreamingCursor } from "./StreamingCursor";
import { MessageActions } from "./MessageActions";
import { ThinkingAccordion } from "./ThinkingAccordion";

type AgentMessageProps = {
  message: any;
  /** True when this message is the one currently streaming. */
  isStreaming?: boolean;
  /** Called when user clicks Retry on an assistant message. */
  onRetry?: () => void;
};

export const AgentMessage = ({ message, isStreaming, onRetry }: AgentMessageProps) => {
  const isAssistant = message.role === "assistant";
  // Concat all text parts for copy / actions.
  const fullText: string = (message.parts ?? [])
    .filter((p: any) => p?.type === "text" && typeof p.text === "string")
    .map((p: any) => p.text)
    .join("\n\n");

  // Reasoning / thinking part(s) — AI SDK exposes these as `reasoning` parts.
  const reasoningText: string = (message.parts ?? [])
    .filter((p: any) => p?.type === "reasoning" && typeof p.text === "string")
    .map((p: any) => p.text)
    .join("\n");

  return (
    <Message from={message.role}>
      <MessageContent>
        <div className="group">
          {reasoningText && (
            <ThinkingAccordion text={reasoningText} streaming={isStreaming} />
          )}
          {message.parts?.map((part: any, i: number) => {
            if (part.type === "text") {
              const isLastTextPart =
                i === (message.parts?.length ?? 0) - 1 ||
                !message.parts?.slice(i + 1).some((p: any) => p?.type === "text");
              return isAssistant ? (
                <span key={i} className="inline">
                  <MessageResponse>{part.text}</MessageResponse>
                  {isStreaming && isLastTextPart && <StreamingCursor />}
                </span>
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
          {isAssistant && !isStreaming && fullText && (
            <MessageActions text={fullText} onRetry={onRetry} />
          )}
        </div>
      </MessageContent>
    </Message>
  );
};
