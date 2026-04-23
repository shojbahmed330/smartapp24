// QuestionCard — interactive multi-choice prompt rendered when the agent
// calls the `ask_user` tool. Premium, Lovable-style UI with:
//   - "AI is asking" header badge with sparkle
//   - Numbered option buttons (keyboard 1-9 shortcut)
//   - Stagger-in animation on options + spring on selection
//   - Inline custom-answer input with Enter hint
//   - Collapsed "answered" state with click-to-expand history
//   - Post-answer "thinking…" pulse so the user knows the agent is working
import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Sparkles, Send, Check, Pencil, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  question: string;
  options: string[];
  allowOther?: boolean;
  onAnswer: (answer: string) => void;
  disabled?: boolean;
};

export const QuestionCard = ({
  question,
  options,
  allowOther = true,
  onAnswer,
  disabled,
}: Props) => {
  const [picked, setPicked] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [showOther, setShowOther] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const otherRef = useRef<HTMLInputElement>(null);

  // Auto-collapse 600ms after the user picks so the chat stays tidy.
  useEffect(() => {
    if (!picked) return;
    const t = setTimeout(() => setCollapsed(true), 600);
    return () => clearTimeout(t);
  }, [picked]);

  // Number-key shortcuts (1-9) for fast option selection.
  useEffect(() => {
    if (picked || disabled) return;
    const handler = (e: KeyboardEvent) => {
      // Don't hijack typing in the custom-answer input.
      if (showOther) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      const n = parseInt(e.key, 10);
      if (!isNaN(n) && n >= 1 && n <= options.length) {
        e.preventDefault();
        handlePick(options[n - 1]);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, picked, disabled, showOther]);

  const handlePick = (opt: string) => {
    if (disabled || picked) return;
    setPicked(opt);
    onAnswer(opt);
  };

  const handleOther = () => {
    const v = other.trim();
    if (!v || disabled) return;
    setPicked(v);
    onAnswer(v);
  };

  // Collapsed answered pill — click to re-expand history.
  if (collapsed && picked) {
    return (
      <motion.button
        layout
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        onClick={() => setCollapsed(false)}
        className={cn(
          "group flex w-full items-center gap-2 rounded-lg border border-primary/20 bg-primary/[0.04]",
          "px-3 py-2 text-left text-[12.5px] transition-colors hover:bg-primary/[0.08]",
        )}
      >
        <Check size={13} className="text-primary shrink-0" />
        <span className="text-[hsl(var(--foreground-muted))] shrink-0">You answered:</span>
        <span className="text-foreground font-medium truncate min-w-0">{picked}</span>
        <ChevronDown
          size={13}
          className="ml-auto text-[hsl(var(--foreground-muted))] shrink-0 transition-transform group-hover:translate-y-0.5"
        />
      </motion.button>
    );
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className={cn(
        "rounded-xl border border-primary/25 bg-primary/[0.04] p-3.5 space-y-3",
        "shadow-[0_0_0_1px_hsl(var(--primary)/0.08),0_4px_20px_-8px_hsl(var(--primary)/0.25)]",
      )}
    >
      {/* Header: AI badge + question */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5",
              "text-[10px] font-semibold uppercase tracking-wider text-primary",
            )}
          >
            <Sparkles size={10} className="animate-pulse" />
            AI is asking
          </span>
        </div>
        <p className="text-sm font-semibold text-foreground leading-snug">{question}</p>
      </div>

      {/* Options */}
      <div className="grid gap-1.5" role="radiogroup" aria-label={question}>
        {options.map((opt, i) => {
          const active = picked === opt;
          const dimmed = picked !== null && !active;
          return (
            <motion.button
              key={opt}
              role="radio"
              aria-checked={active}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05, duration: 0.18 }}
              whileTap={!picked && !disabled ? { scale: 0.98 } : undefined}
              onClick={() => handlePick(opt)}
              disabled={disabled || picked !== null}
              className={cn(
                "group flex items-center gap-2.5 text-left text-[13px] rounded-lg px-3 py-2.5",
                "border transition-all min-h-[44px]",
                "border-[hsl(0_0%_100%/0.08)] bg-[hsl(var(--bg-elevated))]",
                !picked && "hover:border-primary/50 hover:bg-primary/10 hover:translate-x-0.5",
                active && "border-primary bg-primary/15 text-foreground",
                dimmed && "opacity-40 cursor-not-allowed",
                disabled && !active && "opacity-50 cursor-not-allowed",
              )}
            >
              {/* Numbered key cap */}
              <span
                className={cn(
                  "shrink-0 inline-flex items-center justify-center w-5 h-5 rounded",
                  "text-[10.5px] font-mono font-semibold border transition-colors",
                  active
                    ? "border-primary/60 bg-primary/20 text-primary"
                    : "border-[hsl(0_0%_100%/0.1)] bg-[hsl(0_0%_100%/0.03)] text-[hsl(var(--foreground-muted))] group-hover:border-primary/40 group-hover:text-primary",
                )}
              >
                {i + 1}
              </span>
              <span className="flex-1 min-w-0 truncate">{opt}</span>
              <AnimatePresence>
                {active && (
                  <motion.span
                    initial={{ scale: 0, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: "spring", stiffness: 500, damping: 22 }}
                    className="shrink-0"
                  >
                    <Check size={14} className="text-primary" />
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
          );
        })}
      </div>

      {/* Custom answer input — inline expansion */}
      {allowOther && picked === null && (
        <AnimatePresence initial={false} mode="wait">
          {!showOther ? (
            <motion.button
              key="open-other"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setShowOther(true);
                setTimeout(() => otherRef.current?.focus(), 50);
              }}
              disabled={disabled}
              className={cn(
                "inline-flex items-center gap-1.5 text-[12px] text-[hsl(var(--foreground-muted))]",
                "hover:text-primary transition-colors",
              )}
            >
              <Pencil size={11} />
              Or type your own answer
            </motion.button>
          ) : (
            <motion.div
              key="other-input"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18 }}
              className="space-y-1"
            >
              <div className="flex gap-1.5">
                <input
                  ref={otherRef}
                  value={other}
                  onChange={(e) => setOther(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleOther();
                    if (e.key === "Escape") {
                      setShowOther(false);
                      setOther("");
                    }
                  }}
                  placeholder="Type your answer…"
                  disabled={disabled}
                  className={cn(
                    "flex-1 min-w-0 rounded-md border border-[hsl(0_0%_100%/0.1)]",
                    "bg-[hsl(var(--bg-elevated))] px-2.5 py-2 text-[13px] outline-none",
                    "focus:border-primary focus:bg-primary/[0.04] transition-colors",
                  )}
                />
                <Button
                  size="sm"
                  onClick={handleOther}
                  disabled={!other.trim() || disabled}
                  className="shrink-0"
                >
                  <Send size={13} />
                </Button>
              </div>
              <p className="text-[10.5px] text-[hsl(var(--foreground-muted))] pl-0.5">
                Press <kbd className="px-1 rounded bg-[hsl(0_0%_100%/0.06)] font-mono">Enter</kbd> to
                submit · <kbd className="px-1 rounded bg-[hsl(0_0%_100%/0.06)] font-mono">Esc</kbd>{" "}
                to cancel
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* Post-answer "thinking…" pulse */}
      <AnimatePresence>
        {picked && (
          <motion.div
            initial={{ opacity: 0, y: -2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex items-center gap-2 pt-0.5"
          >
            <div className="flex gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-primary/60 animate-pulse [animation-delay:0ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-primary/60 animate-pulse [animation-delay:150ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-primary/60 animate-pulse [animation-delay:300ms]" />
            </div>
            <span className="text-[11.5px] text-[hsl(var(--foreground-muted))]">
              Agent is thinking…
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Keyboard hint when idle */}
      {!picked && !showOther && options.length > 1 && (
        <p className="text-[10.5px] text-[hsl(var(--foreground-muted))] pl-0.5">
          Tip: press{" "}
          <kbd className="px-1 rounded bg-[hsl(0_0%_100%/0.06)] font-mono">1</kbd>–
          <kbd className="px-1 rounded bg-[hsl(0_0%_100%/0.06)] font-mono">
            {options.length}
          </kbd>{" "}
          to pick fast
        </p>
      )}
    </motion.div>
  );
};
