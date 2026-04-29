import { forwardRef, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Bot, User, Copy, RotateCcw, Check, Pencil, ThumbsUp, ThumbsDown, ChevronRight, MoreHorizontal, Trash2, Share2, GitBranch } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "@/components/ui/code-block";
import { FileDiffList, type FileChange } from "./FileDiffCard";
import { BuildProgressCard } from "./BuildProgressCard";
import { ResumeBadge, parseResumeMarker } from "./ResumeBadge";
import { HealBadge, parseHealMarker } from "./HealBadge";
import { PlanBlock, extractPlan, deriveStatuses } from "./PlanBlock";
import type { ChatMessage as ChatMessageType } from "@/lib/store";
import { cn } from "@/lib/utils";

// Strip status emoji lines like "✅ `src/App.tsx`" once we render diff cards.
const STATUS_LINE_RE = /^\s*(?:✅|📝|📄|✏️|🚀)\s*`?[\w./-]+`?\s*$/gm;

// Heuristic: a "long" assistant message (worth collapsing) is >280 chars or >4 paragraphs.
const isLongContent = (s: string) => s.length > 280 || s.split(/\n\s*\n/).length > 4;

// Pull a short 1-line headline from the first non-empty line (strip markdown).
const extractHeadline = (s: string): string => {
  const first = s.split("\n").find((l) => l.trim().length > 0) ?? "";
  const clean = first
    .replace(/^#+\s*/, "")
    .replace(/[*_`]/g, "")
    .replace(/^\s*[-•]\s*/, "")
    .trim();
  return clean.length > 120 ? clean.slice(0, 117) + "…" : clean;
};

// Markdown renderer with our CodeBlock for fenced blocks + refined styling
// for inline code, tables, links, blockquotes, kbd, etc. The actual visual
// rules live in the `.chat-prose` class in `index.css` (8px rhythm + GFM).
const markdownComponents = {
  code({ inline, className, children, ...props }: any) {
    const match = /language-(\w+)/.exec(className || "");
    const code = String(children).replace(/\n$/, "");
    if (!inline && (match || code.includes("\n"))) {
      return <CodeBlock code={code} language={match?.[1]} className="my-2 not-prose" />;
    }
    // Inline code is styled by `.chat-prose code` in index.css — keep markup minimal.
    return <code {...props}>{children}</code>;
  },
  // Wrap tables in a horizontally-scrollable container so wide tables don't
  // blow up the chat layout on mobile.
  table({ children, ...props }: any) {
    return (
      <div className="chat-table-wrap">
        <table {...props}>{children}</table>
      </div>
    );
  },
  // External links open in a new tab; security attrs added.
  a({ href, children, ...props }: any) {
    const isExternal = typeof href === "string" && /^https?:\/\//.test(href);
    return (
      <a
        href={href}
        {...(isExternal
          ? { target: "_blank", rel: "noopener noreferrer" }
          : {})}
        {...props}
      >
        {children}
      </a>
    );
  },
};

type Feedback = "up" | "down" | null;

const MessageActions = forwardRef<HTMLDivElement, {
  content: string;
  onRegenerate?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onBranch?: () => void;
  isUser: boolean;
}>(({ content, onRegenerate, onEdit, onDelete, onBranch, isUser }, ref) => {
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* noop */
    }
  };

  const handleShare = async () => {
    // Prefer native Web Share on mobile; fall back to copy-link/copy-text.
    const shareData = {
      title: "Chat message",
      text: content.slice(0, 4000),
    };
    try {
      if (typeof navigator !== "undefined" && (navigator as any).share) {
        await (navigator as any).share(shareData);
        return;
      }
    } catch {
      /* user cancelled — silently ignore */
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      toast.success("Message copied to clipboard");
    } catch {
      toast.error("Could not share message");
    }
  };

  // Mobile: ≥44px tap targets. Desktop: compact. Mobile keeps actions visible (no hover on touch).
  const btn =
    "inline-flex items-center justify-center min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 rounded-md text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] active:bg-[hsl(0_0%_100%/0.1)] transition-colors duration-150";

  return (
    <>
      <div ref={ref} className="mt-2 -ml-1 flex items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity duration-150">
        <button onClick={handleCopy} className={btn} aria-label="Copy" title="Copy">
          {copied ? <Check size={13} className="text-primary" /> : <Copy size={13} />}
        </button>
        {onRegenerate && (
          <button onClick={onRegenerate} className={btn} aria-label="Regenerate" title="Regenerate">
            <RotateCcw size={13} />
          </button>
        )}
        {onEdit && (
          <button onClick={onEdit} className={btn} aria-label="Edit" title="Edit">
            <Pencil size={13} />
          </button>
        )}
        {!isUser && (
          <>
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
              className={cn(
                btn,
                feedback === "down" && "text-destructive bg-destructive/10 hover:text-destructive",
              )}
              aria-label="Bad response"
              aria-pressed={feedback === "down"}
              title="Bad response"
            >
              <ThumbsDown size={13} />
            </button>
          </>
        )}

        {/* 3-dot overflow menu — Share, Copy link to message, Delete */}
        <div className="mx-1 h-4 w-px bg-[hsl(0_0%_100%/0.08)]" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className={btn} aria-label="More actions" title="More">
              <MoreHorizontal size={14} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={handleCopy}>
              <Copy size={13} className="mr-2" />
              Copy text
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handleShare}>
              <Share2 size={13} className="mr-2" />
              Share message
            </DropdownMenuItem>
            {onRegenerate && (
              <DropdownMenuItem onClick={onRegenerate}>
                <RotateCcw size={13} className="mr-2" />
                Regenerate
              </DropdownMenuItem>
            )}
            {onEdit && (
              <DropdownMenuItem onClick={onEdit}>
                <Pencil size={13} className="mr-2" />
                Edit
              </DropdownMenuItem>
            )}
            {onBranch && (
              <DropdownMenuItem onClick={onBranch}>
                <GitBranch size={13} className="mr-2" />
                Branch from here
              </DropdownMenuItem>
            )}
            {onDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setConfirmDelete(true)}
                  className="text-destructive focus:text-destructive focus:bg-destructive/10"
                >
                  <Trash2 size={13} className="mr-2" />
                  Delete message
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Delete confirmation dialog */}
      {onDelete && (
        <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this message?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently remove the message from this conversation.
                This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  onDelete();
                  setConfirmDelete(false);
                }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
});
MessageActions.displayName = "MessageActions";

type Props = {
  message: ChatMessageType;
  changes: FileChange[];
  isStreaming: boolean;
  existingPaths?: Set<string>;
  activePath?: string;
  onOpenFile?: (path: string) => void;
  projectFiles?: import("@/lib/store").ProjectFile[];
  onRegenerate?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onBranch?: () => void;
  /** Active in-chat search query — used to highlight matches inside the bubble. */
  searchQuery?: string;
  /** When true, this message contains at least one match. */
  isSearchHit?: boolean;
  /** When true, this is the currently focused match (slightly stronger ring). */
  isActiveHit?: boolean;
};

export const ChatMessage = ({
  message,
  changes,
  isStreaming,
  existingPaths,
  activePath,
  onOpenFile,
  projectFiles,
  onRegenerate,
  onEdit,
  onDelete,
  onBranch,
  searchQuery,
  isSearchHit,
  isActiveHit,
}: Props) => {
  const isUser = message.role === "user";

  // Resume marker (e.g. "▶︎RESUME:2/5:Build a chat app") → render compact
  // animated badge instead of leaking the giant structured prompt into chat.
  const resume = isUser ? parseResumeMarker(message.content) : null;
  // Auto-heal prompt → render compact "Auto-fixing preview error" badge
  // instead of the wall-of-text crash report that gets sent to the AI.
  const heal = isUser && !resume ? parseHealMarker(message.content) : null;

  const baseContent =
    changes.length > 0
      ? message.content.replace(STATUS_LINE_RE, "").replace(/\n{3,}/g, "\n\n").trim()
      : message.content;

  // Extract a structured Plan section (if any) from assistant messages — show
  // it as a rich PlanBlock instead of plain markdown bullets.
  const { planItems, rawContent } = useMemo(() => {
    if (isUser) return { planItems: [] as string[], rawContent: baseContent };
    const { items, rest } = extractPlan(baseContent);
    return { planItems: items, rawContent: rest };
  }, [baseContent, isUser]);

  // Collapsible behavior:
  //  - Long assistant messages (when not streaming) start collapsed.
  //  - Long user messages (no resume/heal marker) are also collapsible so giant
  //    prompts don't dominate the chat history.
  const collapsible =
    !resume &&
    !heal &&
    isLongContent(rawContent) &&
    (isUser || !isStreaming);
  const [expanded, setExpanded] = useState(false);
  const headline = collapsible ? extractHeadline(rawContent) : "";

  // Friendly hover-only timestamp (e.g. "14:32" or "Yesterday 14:32").
  const ts = new Date(message.createdAt ?? Date.now());
  const isToday = ts.toDateString() === new Date().toDateString();
  const timeLabel = isToday
    ? ts.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : ts.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
      data-message-id={message.id}
      data-search-hit={isSearchHit ? "1" : undefined}
      className={cn(
        "group relative flex gap-2.5 scroll-mt-24 transition-shadow rounded-2xl",
        isUser && "flex-row-reverse",
        isSearchHit && "ring-1 ring-primary/40",
        isActiveHit && "ring-2 ring-primary shadow-[0_0_24px_-4px_hsl(var(--primary)/0.5)]",
      )}
    >
      <div
        className={cn(
          "shrink-0 size-7 rounded-md flex items-center justify-center border relative",
          isUser
            ? "bg-[hsl(var(--bg-elevated))] border-[hsl(0_0%_100%/0.08)]"
            : "bg-gradient-primary border-primary/30 shadow-[0_0_12px_hsl(var(--primary)/0.3)]",
        )}
      >
        {/* Soft pulsing halo behind the assistant avatar while streaming */}
        {!isUser && isStreaming && (
          <span className="absolute inset-0 rounded-md bg-primary/40 animate-ping opacity-60" aria-hidden />
        )}
        {isUser ? (
          <User size={13} className="text-[hsl(var(--foreground-muted))]" />
        ) : (
          <Bot size={13} className="text-background relative" />
        )}
      </div>
      <div
        className={cn(
          "relative flex-1 max-w-[85%] text-[14.5px] md:text-[14px] leading-[1.7]",
          resume || heal
            ? "bg-transparent border-0 px-0 py-0.5 rounded-lg"
            : isUser
              ? // User: gradient violet→cyan tint, soft inner glow, top-right tail (rounded-tr-sm)
                "rounded-2xl rounded-tr-sm px-4 py-2.5 md:px-3.5 md:py-2.5 text-foreground border border-primary/25 bg-[linear-gradient(135deg,hsl(var(--primary)/0.18),hsl(var(--accent-cyan)/0.10))] shadow-[0_1px_0_hsl(0_0%_100%/0.04)_inset,0_8px_24px_-12px_hsl(var(--primary)/0.4)]"
              : // Assistant: elevated card with hairline border + tail (rounded-tl-sm)
                "rounded-2xl rounded-tl-sm px-4 py-3 md:px-3.5 md:py-2.5 text-foreground border border-[hsl(0_0%_100%/0.07)] bg-[hsl(var(--bg-muted))] shadow-[0_1px_0_hsl(0_0%_100%/0.03)_inset,0_2px_8px_-4px_hsl(0_0%_0%/0.45)]",
        )}
      >
        {!isUser && !resume && !heal && (
          <span
            className="absolute left-0 top-3 bottom-3 w-[2px] rounded-full bg-gradient-to-b from-primary via-primary/40 to-transparent"
            aria-hidden
          />
        )}

        {/* Hover-only timestamp — floats above the bubble on the appropriate side */}
        <span
          className={cn(
            "pointer-events-none absolute -top-4 text-[10px] font-mono text-[hsl(var(--foreground-subtle))] opacity-0 group-hover:opacity-100 transition-opacity duration-150",
            isUser ? "right-1" : "left-2",
          )}
          aria-hidden
        >
          {timeLabel}
        </span>

        {/* Resume marker — render compact animated badge instead of the
            giant structured prompt that gets sent to the AI. */}
        {resume && <ResumeBadge parsed={resume} />}

        {/* Auto-heal prompt — render compact "Auto-fixing preview error"
            badge instead of the giant crash report sent to the AI. */}
        {heal && <HealBadge parsed={heal} />}

        {/* Live build progress card — shown ONLY while a generation is running
            or just finished. Contains the streaming status events that used to
            be appended to message.content as plain text. Auto-collapses on
            "done" so chat history stays clean. */}
        {!isUser && message.buildEvents && message.buildEvents.length > 0 && (
          <div className={cn(rawContent ? "mb-2.5" : "")}>
            <BuildProgressCard
              events={message.buildEvents}
              status={message.buildStatus ?? (isStreaming ? "running" : "done")}
              startedAt={message.buildStartedAt}
              endedAt={message.buildEndedAt}
            />
          </div>
        )}

        {/* Structured plan block — extracted from the message body and shown
            as a rich animated checklist so it stays visible even if the rest
            of the message is collapsed. */}
        {!isUser && !resume && !heal && planItems.length > 0 && (
          <PlanBlock items={deriveStatuses(planItems, isStreaming)} />
        )}

        {/* Collapsed: headline + "Show details" toggle */}
        {!resume && !heal && collapsible && !expanded && rawContent && (
          <button
            onClick={() => setExpanded(true)}
            className="w-full flex items-start gap-2 text-left group/toggle"
          >
            <ChevronRight
              size={14}
              className="mt-[3px] shrink-0 text-[hsl(var(--foreground-muted))] group-hover/toggle:text-primary transition-colors"
            />
            <span className="flex-1 min-w-0">
              <span className="block text-[14px] md:text-[13.5px] text-foreground/90 line-clamp-2">
                {headline}
              </span>
              <span className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-[hsl(var(--foreground-muted))] group-hover/toggle:text-primary transition-colors">
                Show details
              </span>
            </span>
          </button>
        )}

        {/* Expanded or short: full markdown */}
        <AnimatePresence initial={false}>
          {!resume && !heal && (!collapsible || expanded) && rawContent && (
            <motion.div
              key="body"
              initial={collapsible ? { opacity: 0, height: 0 } : false}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
              className="overflow-hidden"
            >
              <div className="chat-prose max-w-none">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                  {rawContent}
                </ReactMarkdown>
                {isStreaming && <span className="streaming-caret" aria-hidden />}
              </div>
              {collapsible && expanded && (
                <button
                  onClick={() => setExpanded(false)}
                  className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-medium text-[hsl(var(--foreground-muted))] hover:text-primary transition-colors"
                >
                  <ChevronRight size={12} className="rotate-90" />
                  Hide details
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {changes.length > 0 && onOpenFile && (
          <FileDiffList
            changes={changes}
            existingPaths={existingPaths ?? new Set()}
            activePath={activePath}
            onOpen={onOpenFile}
            projectFiles={projectFiles}
          />
        )}
        {!isStreaming && !resume && !heal && message.content.length > 0 && (
          <MessageActions
            content={message.content}
            isUser={isUser}
            onRegenerate={!isUser ? onRegenerate : undefined}
            onEdit={onEdit}
            onDelete={onDelete}
            onBranch={onBranch}
          />
        )}
      </div>
    </motion.div>
  );
};
