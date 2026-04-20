import { useState, useRef, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Send, Bot, User, Copy, RotateCcw, Check, Plus, History, Sparkles, Pencil, ThumbsUp, ThumbsDown } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CodeBlock } from "@/components/ui/code-block";
import { StreamingIndicator } from "./StreamingIndicator";
import type { ChatMessage } from "@/lib/store";
import { cn } from "@/lib/utils";

type Props = {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  loading: boolean;
  onRegenerate?: (messageId: string) => void;
  onNewChat?: () => void;
};

type Feedback = "up" | "down" | null;

const MessageActions = ({
  content,
  onRegenerate,
  onEdit,
}: {
  content: string;
  onRegenerate?: () => void;
  onEdit?: () => void;
}) => {
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch { /* noop */ }
  };

  const btn =
    "p-1.5 rounded-md text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] transition-colors duration-150";

  return (
    <div className="mt-2 -ml-1 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
      <button onClick={handleCopy} className={btn} aria-label="Copy" title="Copy">
        {copied ? <Check size={13} className="text-primary" /> : <Copy size={13} />}
      </button>
      {onRegenerate && (
        <button onClick={onRegenerate} className={btn} aria-label="Retry" title="Retry">
          <RotateCcw size={13} />
        </button>
      )}
      {onEdit && (
        <button onClick={onEdit} className={btn} aria-label="Edit" title="Edit">
          <Pencil size={13} />
        </button>
      )}
      <div className="mx-1 h-4 w-px bg-[hsl(0_0%_100%/0.08)]" />
      <button
        onClick={() => setFeedback((f) => (f === "up" ? null : "up"))}
        className={cn(btn, feedback === "up" && "text-primary bg-primary/10 hover:text-primary")}
        aria-label="Good response"
        aria-pressed={feedback === "up"}
        title="Good response"
      >
        <ThumbsUp size={13} />
      </button>
      <button
        onClick={() => setFeedback((f) => (f === "down" ? null : "down"))}
        className={cn(btn, feedback === "down" && "text-destructive bg-destructive/10 hover:text-destructive")}
        aria-label="Bad response"
        aria-pressed={feedback === "down"}
        title="Bad response"
      >
        <ThumbsDown size={13} />
      </button>
    </div>
  );
};

// Markdown renderer with our CodeBlock for fenced blocks, inline code styled
const markdownComponents = {
  code({ inline, className, children, ...props }: any) {
    const match = /language-(\w+)/.exec(className || "");
    const code = String(children).replace(/\n$/, "");
    if (!inline && (match || code.includes("\n"))) {
      return <CodeBlock code={code} language={match?.[1]} className="my-2 not-prose" />;
    }
    return (
      <code
        className="px-1 rounded text-[12.5px] font-mono bg-[hsl(0_0%_100%/0.05)] text-primary"
        {...props}
      >
        {children}
      </code>
    );
  },
};

export const ChatPanel = ({ messages, onSend, loading, onRegenerate, onNewChat }: Props) => {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const isFirst = useMemo(
    () => messages.filter((m) => m.role === "user").length === 0,
    [messages],
  );

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  const submit = () => {
    if (!input.trim() || loading) return;
    onSend(input.trim());
    setInput("");
  };

  return (
    <div className="relative flex flex-col h-full bg-[hsl(var(--bg-subtle))]">
      {/* Minimal header — gradient line + ghost actions */}
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent pointer-events-none z-10" />
      <div className="flex items-center justify-end gap-1 px-2 pt-2 pb-1 shrink-0">
        <button
          onClick={onNewChat}
          className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.05)] transition-colors"
          aria-label="New chat"
          title="New chat"
        >
          <Plus size={12} />
          <span>New</span>
        </button>
        <button
          className="p-1.5 rounded-md text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.05)] transition-colors"
          aria-label="History"
          title="History"
        >
          <History size={12} />
        </button>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {messages.length === 0 && (
          <div className="text-center text-[hsl(var(--foreground-muted))] text-sm mt-8 px-4 animate-fade-in">
            <div className="mx-auto mb-3 size-12 rounded-xl flex items-center justify-center bg-gradient-primary-soft border border-primary/20">
              <Sparkles size={20} className="text-primary" />
            </div>
            <p className="font-medium mb-1 text-foreground">Describe your app</p>
            <p className="text-xs text-[hsl(var(--foreground-subtle))]">
              Tell me what to build. I'll plan and generate it instantly.
            </p>
          </div>
        )}

        <AnimatePresence initial={false}>
          {messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
                className={cn("group relative flex gap-2.5", isUser && "flex-row-reverse")}
              >
                <div
                  className={cn(
                    "shrink-0 size-7 rounded-md flex items-center justify-center border",
                    isUser
                      ? "bg-[hsl(var(--bg-elevated))] border-[hsl(0_0%_100%/0.08)]"
                      : "bg-gradient-primary border-primary/30 shadow-[0_0_12px_hsl(var(--primary)/0.3)]",
                  )}
                >
                  {isUser ? (
                    <User size={13} className="text-[hsl(var(--foreground-muted))]" />
                  ) : (
                    <Bot size={13} className="text-background" />
                  )}
                </div>
                <div
                  className={cn(
                    "relative flex-1 max-w-[85%] rounded-lg px-3.5 py-2.5 text-[14.5px] leading-[1.7]",
                    isUser
                      ? "bg-primary/10 border border-primary/20 text-foreground"
                      : "bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.06)] text-foreground",
                    !isUser && "first-letter:font-semibold first-letter:text-[hsl(var(--foreground))]",
                  )}
                >
                  <div className="prose prose-sm prose-invert max-w-none prose-p:my-1.5 prose-p:text-[14.5px] prose-p:leading-[1.7] prose-headings:my-2 prose-headings:font-semibold prose-headings:tracking-[-0.01em] prose-headings:text-[hsl(var(--foreground))] prose-pre:bg-transparent prose-pre:p-0 prose-pre:my-0 prose-strong:text-[hsl(var(--foreground))]">
                    <ReactMarkdown components={markdownComponents}>{msg.content}</ReactMarkdown>
                  </div>
                  {!isUser && msg.content.length > 0 && (
                    <MessageActions
                      content={msg.content}
                      onRegenerate={onRegenerate ? () => onRegenerate(msg.id) : undefined}
                    />
                  )}
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>

        {loading && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex gap-2.5"
          >
            <div className="shrink-0 size-7 rounded-md bg-gradient-primary border border-primary/30 flex items-center justify-center shadow-[0_0_12px_hsl(var(--primary)/0.3)]">
              <Bot size={13} className="text-background" />
            </div>
            <div className="flex-1 max-w-[85%] bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.06)] rounded-lg px-3.5 py-3">
              <StreamingIndicator />
            </div>
          </motion.div>
        )}
      </div>

      {/* Input */}
      <div className="p-3 border-t border-[hsl(0_0%_100%/0.06)] bg-[hsl(var(--bg-subtle))]">
        <div className="relative">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={isFirst ? "Describe the app you want to build…" : "Ask for changes…"}
            className="bg-[hsl(var(--bg-muted))] border-[hsl(0_0%_100%/0.08)] resize-none min-h-[88px] pr-11 text-sm focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/20"
            disabled={loading}
          />
          <Button
            size="icon-sm"
            variant="primary"
            onClick={submit}
            disabled={loading || !input.trim()}
            loading={loading}
            className="absolute bottom-2 right-2"
            aria-label="Send"
          >
            <Send size={13} />
          </Button>
          <div className="mt-1.5 flex items-center justify-between text-[10px] text-[hsl(var(--foreground-subtle))] font-mono">
            <span>⏎ to send · ⇧⏎ for newline</span>
          </div>
        </div>
      </div>
    </div>
  );
};
