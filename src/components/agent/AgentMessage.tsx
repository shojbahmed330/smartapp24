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
              {(() => {
                const meta = (message?.metadata ?? {}) as Record<string, any>;
                const cost = Number(meta.credit_cost ?? 0);
                const steps = Number(meta.steps ?? 0);
                const tin = Number(meta.tokens_in ?? 0);
                const tout = Number(meta.tokens_out ?? 0);
                const model = typeof meta.model === "string" ? meta.model.split("/").pop() : null;
                const fmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
                const bits: string[] = [];
                if (steps > 0) bits.push(`${steps} step${steps === 1 ? "" : "s"}`);
                if (tin || tout) bits.push(`${fmt(tin + tout)} tok`);
                if (model) bits.push(model);
                if (bits.length === 0 && cost <= 0) return null;
                return (
                  <span
                    className="inline-flex items-center gap-1.5 text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted/60 text-muted-foreground border border-border/60"
                    title={`Run summary${model ? ` · ${model}` : ""}`}
                  >
                    {bits.join(" · ")}
                    {cost > 0 && (
                      <span className="text-foreground">· −{cost} credits</span>
                    )}
                  </span>
                );
              })()}
            </div>
          )}
        </div>
      </MessageContent>
    </Message>
  );
};
