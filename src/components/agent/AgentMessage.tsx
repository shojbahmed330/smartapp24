import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { AgentToolPart } from "./AgentToolPart";
import { StreamingCursor } from "./StreamingCursor";
import { MessageActions } from "./MessageActions";
import { ThinkingAccordion } from "./ThinkingAccordion";
import { AgentRunMeter } from "./AgentRunMeter";
import { ConnectBackendCallout } from "./ConnectBackendCallout";

const CONNECT_TOKEN = "[[supabase-connect]]";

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
          {isAssistant && (
            <AgentRunMeter message={message} isStreaming={!!isStreaming} />
          )}
          {reasoningText && (
            <ThinkingAccordion text={reasoningText} streaming={isStreaming} />
          )}
          {message.parts?.map((part: any, i: number) => {
            // Skip parts that are part of a tool group already rendered as part of an earlier index
            const prev = message.parts?.[i - 1];
            const isToolPart = typeof part?.type === "string" && part.type.startsWith("tool-");
            const prevIsTool = typeof prev?.type === "string" && prev.type.startsWith("tool-");
            if (isToolPart && prevIsTool) return null;

            if (isToolPart) {
              // Collect this run of consecutive tool parts.
              const group: any[] = [part];
              for (let j = i + 1; j < (message.parts?.length ?? 0); j++) {
                const p = message.parts[j];
                if (typeof p?.type === "string" && p.type.startsWith("tool-")) group.push(p);
                else break;
              }
              if (group.length === 1) {
                return <AgentToolPart key={i} part={part} />;
              }
              return (
                <div key={i} className="my-2 rounded-lg border border-border/50 bg-muted/10 p-1.5">
                  <div className="px-2 pb-1 pt-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    {group.length} actions
                  </div>
                  <div className="space-y-0">
                    {group.map((g, k) => <AgentToolPart key={k} part={g} />)}
                  </div>
                </div>
              );
            }

            if (part.type === "text") {
              const isLastTextPart =
                i === (message.parts?.length ?? 0) - 1 ||
                !message.parts?.slice(i + 1).some((p: any) => p?.type === "text");
              const hasConnectToken = isAssistant && typeof part.text === "string" && part.text.includes(CONNECT_TOKEN);
              const cleanText = hasConnectToken ? part.text.replace(CONNECT_TOKEN, "").trim() : part.text;
              return isAssistant ? (
                <span key={i} className="inline">
                  {hasConnectToken && <ConnectBackendCallout />}
                  <MessageResponse>{cleanText}</MessageResponse>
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
            return null;
          })}
          {isAssistant && !isStreaming && fullText && (
            <div className="flex items-center gap-2 flex-wrap">
              <MessageActions text={fullText} onRetry={onRetry} />
              {typeof message?.metadata?.credit_cost === "number" && message.metadata.credit_cost > 0 && (
                <span
                  className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border"
                  title={`Charged ${message.metadata.credit_cost} credits${message.metadata.model ? ` · ${message.metadata.model}` : ""}`}
                >
                  −{message.metadata.credit_cost} credits
                </span>
              )}
            </div>
          )}
        </div>
      </MessageContent>
    </Message>
  );
};
