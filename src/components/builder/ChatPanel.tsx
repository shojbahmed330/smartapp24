import { useState, useRef, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Bot, User, Copy, RotateCcw, Check, Plus, History, Pencil, ThumbsUp, ThumbsDown } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { CodeBlock } from "@/components/ui/code-block";
import { StreamingIndicator } from "./StreamingIndicator";
import { ChatInput } from "./ChatInput";
import { ChatEmpty } from "./ChatEmpty";
import { FileDiffList, type FileChange } from "./FileDiffCard";
import type { ChatMessage } from "@/lib/store";
import { cn } from "@/lib/utils";

type Props = {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  loading: boolean;
  onRegenerate?: (messageId: string) => void;
  onNewChat?: () => void;
  existingPaths?: Set<string>;
  activePath?: string;
  onOpenFile?: (path: string) => void;
};

// Extract file paths mentioned in an assistant message.
// Matches paths inside backticks OR bare paths with at least one slash and a known extension.
const FILE_RE = /`([^`\n]+\.[a-z0-9]{1,6})`|([\w./-]+\/[\w./-]+\.[a-z0-9]{1,6})/gi;
const STATUS_LINE_RE = /^\s*(?:✅|📝|📄|✏️|🚀)\s*`?[\w./-]+`?\s*$/gm;

function extractFileChanges(content: string, existing: Set<string>): FileChange[] {
  const found: FileChange[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  const re = new RegExp(FILE_RE.source, "gi");
  while ((m = re.exec(content)) !== null) {
    const path = (m[1] || m[2] || "").trim();
    if (!path || seen.has(path)) continue;
    // skip URLs
    if (/^https?:\/\//.test(path)) continue;
    seen.add(path);
    found.push({
      path,
      kind: existing.has(path) ? "modified" : "created",
    });
  }
  return found;
}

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

export const ChatPanel = ({
  messages,
  onSend,
  loading,
  onRegenerate,
  onNewChat,
  existingPaths,
  activePath,
  onOpenFile,
}: Props) => {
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

  // index of the latest assistant message, used to wire the typewriter
  const lastAssistantIdx = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
    }
    return -1;
  }, [messages]);

  return (
    <div className="relative flex flex-col h-full bg-[hsl(var(--bg-subtle))]">
      {/* Subtle radial depth — top-left primary glow */}
      <div
        className="pointer-events-none absolute inset-0 opacity-100"
        style={{
          background:
            "radial-gradient(ellipse 600px 400px at 0% 0%, hsl(var(--primary) / 0.05), transparent 60%)",
        }}
        aria-hidden
      />
      {/* Minimal header — gradient line + ghost actions */}
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent pointer-events-none z-10" />
      <div className="relative flex items-center justify-end gap-1 px-2 pt-2 pb-1 shrink-0">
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
      <div ref={scrollRef} className="relative flex-1 overflow-y-auto px-3 py-3 space-y-4 scrollbar-thin">
        {messages.length === 0 && <ChatEmpty onSelect={(p) => setInput(p)} />}

        <AnimatePresence initial={false}>
          {messages.map((msg, i) => {
            const isUser = msg.role === "user";
            const isStreamingLast = !isUser && loading && i === lastAssistantIdx;
            const changes =
              !isUser && onOpenFile
                ? extractFileChanges(msg.content, existingPaths ?? new Set())
                : [];
            // Strip status lines from displayed markdown when we have diff cards to show.
            const displayContent =
              changes.length > 0
                ? msg.content.replace(STATUS_LINE_RE, "").replace(/\n{3,}/g, "\n\n").trim()
                : msg.content;
            return (
              <motion.div
                key={msg.id}
                layout="position"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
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
                  {/* Branded gradient bar on assistant messages */}
                  {!isUser && (
                    <span
                      className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-gradient-to-b from-primary via-primary/40 to-transparent"
                      aria-hidden
                    />
                  )}
                  {displayContent && (
                    <div className="prose prose-sm prose-invert max-w-none prose-p:my-1.5 prose-p:text-[14.5px] prose-p:leading-[1.7] prose-headings:my-2 prose-headings:font-semibold prose-headings:tracking-[-0.01em] prose-headings:text-[hsl(var(--foreground))] prose-pre:bg-transparent prose-pre:p-0 prose-pre:my-0 prose-strong:text-[hsl(var(--foreground))]">
                      <ReactMarkdown components={markdownComponents}>{displayContent}</ReactMarkdown>
                      {isStreamingLast && (
                        <span
                          className="inline-block w-[7px] h-[14px] -mb-[2px] ml-0.5 align-middle bg-primary/80 animate-pulse rounded-[1px]"
                          aria-hidden
                        />
                      )}
                    </div>
                  )}
                  {changes.length > 0 && onOpenFile && (
                    <FileDiffList
                      changes={changes}
                      existingPaths={existingPaths ?? new Set()}
                      activePath={activePath}
                      onOpen={onOpenFile}
                    />
                  )}
                  {!isUser && !isStreamingLast && msg.content.length > 0 && (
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
      <ChatInput
        value={input}
        onChange={setInput}
        onSubmit={submit}
        loading={loading}
        isFirst={isFirst}
      />
    </div>
  );
};
