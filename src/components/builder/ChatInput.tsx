import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Paperclip,
  Image as ImageIcon,
  AtSign,
  Mic,
  Send,
  Loader2,
  Sparkles,
  Eraser,
  Wand2,
  HelpCircle,
  Bug,
} from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

type Mode = "build" | "chat";

type SlashCmd = {
  cmd: string;
  label: string;
  description: string;
  icon: LucideIcon;
};

const SLASH_COMMANDS: SlashCmd[] = [
  { cmd: "/clear", label: "Clear chat", description: "Start a fresh conversation", icon: Eraser },
  { cmd: "/explain", label: "Explain code", description: "Walk through the current file", icon: HelpCircle },
  { cmd: "/refactor", label: "Refactor", description: "Improve structure without changing behavior", icon: Wand2 },
  { cmd: "/fix", label: "Fix issues", description: "Find and fix bugs in the project", icon: Bug },
  { cmd: "/improve", label: "Improve UI", description: "Polish design & visual quality", icon: Sparkles },
];

const TOKEN_LIMIT = 4000;

type Props = {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  loading: boolean;
  isFirst: boolean;
};

export const ChatInput = ({ value, onChange, onSubmit, loading, isFirst }: Props) => {
  const [mode, setMode] = useState<Mode>("build");
  const [focused, setFocused] = useState(false);
  const [slashIdx, setSlashIdx] = useState(0);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const showSlash = useMemo(() => {
    const t = value.trimStart();
    return t.startsWith("/") && !t.includes(" ") && !t.includes("\n");
  }, [value]);

  const filteredSlash = useMemo(() => {
    if (!showSlash) return [];
    const q = value.trimStart().toLowerCase();
    return SLASH_COMMANDS.filter((s) => s.cmd.startsWith(q));
  }, [value, showSlash]);

  useEffect(() => {
    setSlashIdx(0);
  }, [value]);

  const tokenEstimate = Math.ceil(value.length / 4);
  const tokenPct = tokenEstimate / TOKEN_LIMIT;
  const tokenColor =
    tokenPct > 0.95
      ? "text-destructive"
      : tokenPct > 0.75
        ? "text-amber-400"
        : "text-[hsl(var(--foreground-subtle))]";

  const submit = () => {
    if (!value.trim() || loading) return;
    onSubmit();
  };

  const applySlash = (cmd: string) => {
    onChange(cmd + " ");
    requestAnimationFrame(() => taRef.current?.focus());
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showSlash && filteredSlash.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIdx((i) => (i + 1) % filteredSlash.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIdx((i) => (i - 1 + filteredSlash.length) % filteredSlash.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        applySlash(filteredSlash[slashIdx].cmd);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        onChange("");
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const toolBtn =
    "p-1.5 rounded-md text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] transition-colors duration-150 disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <div className="px-3 pt-2 pb-3 bg-[hsl(var(--bg-subtle))] relative">
      {/* Slash command palette */}
      <AnimatePresence>
        {showSlash && filteredSlash.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.12 }}
            className="absolute left-3 right-3 bottom-[calc(100%-8px)] z-20 mb-2 rounded-xl border border-[hsl(0_0%_100%/0.08)] bg-[hsl(var(--bg-elevated))] shadow-2xl shadow-black/40 backdrop-blur-xl overflow-hidden"
          >
            <div className="px-3 py-1.5 border-b border-[hsl(0_0%_100%/0.06)] flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[hsl(var(--foreground-subtle))]">
                Commands
              </span>
              <span className="text-[10px] font-mono text-[hsl(var(--foreground-subtle))]">
                ↑↓ navigate · ⏎ select
              </span>
            </div>
            <div className="py-1 max-h-64 overflow-y-auto">
              {filteredSlash.map((s, i) => {
                const Icon = s.icon;
                const active = i === slashIdx;
                return (
                  <button
                    key={s.cmd}
                    onMouseEnter={() => setSlashIdx(i)}
                    onClick={() => applySlash(s.cmd)}
                    className={cn(
                      "w-full flex items-center gap-3 px-3 py-2 text-left transition-colors",
                      active ? "bg-primary/10" : "hover:bg-[hsl(0_0%_100%/0.04)]",
                    )}
                  >
                    <div
                      className={cn(
                        "size-7 rounded-md flex items-center justify-center border",
                        active
                          ? "bg-gradient-primary-soft border-primary/30 text-primary"
                          : "bg-[hsl(var(--bg-muted))] border-[hsl(0_0%_100%/0.06)] text-[hsl(var(--foreground-muted))]",
                      )}
                    >
                      <Icon size={13} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium text-foreground">{s.label}</span>
                        <code className="text-[11px] font-mono text-[hsl(var(--foreground-subtle))]">
                          {s.cmd}
                        </code>
                      </div>
                      <div className="text-[11px] text-[hsl(var(--foreground-subtle))] truncate">
                        {s.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Premium input container with gradient border */}
      <div
        key={focused ? "focused" : "idle"}
        className={cn(
          "relative rounded-2xl p-[1px] transition-all duration-200",
          focused
            ? "bg-gradient-to-br from-primary/50 via-primary/20 to-transparent shadow-[0_0_0_4px_hsl(var(--primary)/0.08),0_8px_32px_-12px_hsl(var(--primary)/0.4)] animate-focus-pulse"
            : "bg-gradient-to-br from-[hsl(0_0%_100%/0.10)] via-[hsl(0_0%_100%/0.04)] to-transparent",
        )}
      >
        <div className="rounded-[15px] bg-[hsl(var(--bg-muted))] shadow-inner shadow-black/20 overflow-hidden">
          <Textarea
            ref={taRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={isFirst ? "Describe the app you want to build…" : "Ask for changes, or type / for commands…"}
            disabled={loading}
            className="bg-transparent border-0 resize-none min-h-[84px] max-h-[240px] px-4 pt-3 pb-1 text-[14.5px] leading-[1.6] focus-visible:ring-0 focus-visible:border-0 placeholder:text-[hsl(var(--foreground-subtle))]"
          />

          {/* Toolbar */}
          <div className="flex items-center justify-between px-2 pb-2 pt-1">
            {/* Left: utility icons */}
            <div className="flex items-center gap-0.5">
              <button type="button" className={toolBtn} aria-label="Attach file" title="Attach file" disabled>
                <Paperclip size={14} />
              </button>
              <button type="button" className={toolBtn} aria-label="Add image" title="Add image" disabled>
                <ImageIcon size={14} />
              </button>
              <button type="button" className={toolBtn} aria-label="Mention" title="Mention file (@)" disabled>
                <AtSign size={14} />
              </button>
              <button type="button" className={toolBtn} aria-label="Voice input" title="Voice input" disabled>
                <Mic size={14} />
              </button>
            </div>

            {/* Right: mode + send */}
            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-md bg-[hsl(var(--bg-subtle))] border border-[hsl(0_0%_100%/0.06)] p-0.5">
                <ModePill active={mode === "build"} onClick={() => setMode("build")}>
                  Build
                </ModePill>
                <ModePill active={mode === "chat"} onClick={() => setMode("chat")}>
                  Chat
                </ModePill>
              </div>

              <button
                onClick={submit}
                disabled={loading || !value.trim()}
                aria-label="Send message"
                className={cn(
                  "relative size-8 rounded-full flex items-center justify-center transition-all duration-200",
                  "bg-gradient-to-br from-primary to-[hsl(var(--primary-glow,var(--primary)))]",
                  "shadow-[0_0_16px_-2px_hsl(var(--primary)/0.5)]",
                  "hover:scale-105 hover:shadow-[0_0_24px_-2px_hsl(var(--primary)/0.7)]",
                  "active:scale-95",
                  "disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100 disabled:shadow-none",
                )}
              >
                {loading ? (
                  <Loader2 size={14} className="text-background animate-spin" />
                ) : (
                  <Send size={13} className="text-background -translate-x-px translate-y-px" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Footer hint + token counter */}
      <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-[hsl(var(--foreground-subtle))] px-1">
        <span>⏎ send · ⇧⏎ newline · / commands</span>
        <span className={cn("tabular-nums transition-colors", tokenColor)}>
          {tokenEstimate.toLocaleString()} / {TOKEN_LIMIT.toLocaleString()}
        </span>
      </div>
    </div>
  );
};

const ModePill = ({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      "px-2.5 py-1 text-[11px] font-medium rounded transition-all duration-150",
      active
        ? "bg-[hsl(var(--bg-elevated))] text-foreground shadow-sm"
        : "text-[hsl(var(--foreground-muted))] hover:text-foreground",
    )}
  >
    {children}
  </button>
);
