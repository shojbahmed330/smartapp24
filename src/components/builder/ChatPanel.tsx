import { useState, useRef, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Send, Bot, User, Sparkles, Copy, RotateCcw, Check } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CodeBlock } from "@/components/ui/code-block";
import type { ChatMessage } from "@/lib/store";
import { cn } from "@/lib/utils";

type Props = {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  loading: boolean;
  onRegenerate?: (messageId: string) => void;
};

const StreamingDots = () => (
  <div className="flex gap-1 items-center">
    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "0ms" }} />
    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "150ms" }} />
    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "300ms" }} />
  </div>
);

const MessageActions = ({ content, onRegenerate }: { content: string; onRegenerate?: () => void }) => {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch { /* noop */ }
  };
  return (
    <div className="absolute -bottom-3 right-2 opacity-0 group-hover:opacity-100 transition-opacity duration-150 flex items-center gap-1 bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)] rounded-md shadow-card px-1 py-0.5">
      <button
        onClick={handleCopy}
        className="p-1 rounded text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] transition-colors"
        aria-label="Copy"
        title="Copy"
      >
        {copied ? <Check size={11} className="text-primary" /> : <Copy size={11} />}
      </button>
      {onRegenerate && (
        <button
          onClick={onRegenerate}
          className="p-1 rounded text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] transition-colors"
          aria-label="Regenerate"
          title="Regenerate"
        >
          <RotateCcw size={11} />
        </button>
      )}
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
        className="px-1.5 py-0.5 rounded text-[12px] font-mono bg-[hsl(0_0%_100%/0.06)] text-primary border border-[hsl(0_0%_100%/0.06)]"
        {...props}
      >
        {children}
      </code>
    );
  },
};

export const ChatPanel = ({ messages, onSend, loading, onRegenerate }: Props) => {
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
    <div className="flex flex-col h-full bg-[hsl(var(--bg-subtle))]">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-[hsl(0_0%_100%/0.06)] shrink-0">
        <div className="flex items-center gap-2">
          <Sparkles size={12} className="text-primary" />
          <span className="text-[10px] font-mono uppercase tracking-wider text-[hsl(var(--foreground-subtle))]">
            Chat · {messages.length}
          </span>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-4 space-y-4">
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
                    "relative flex-1 max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed",
                    isUser
                      ? "bg-primary/10 border border-primary/20 text-foreground"
                      : "bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.06)] text-foreground",
                  )}
                >
                  <div className="prose prose-sm prose-invert max-w-none prose-p:my-1.5 prose-headings:my-2 prose-pre:bg-transparent prose-pre:p-0 prose-pre:my-0">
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
            <div className="bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.06)] rounded-lg px-3.5 py-3">
              <StreamingDots />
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
