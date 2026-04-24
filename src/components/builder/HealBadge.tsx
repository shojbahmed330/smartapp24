// Compact, animated badge rendered inside a USER chat bubble when the message
// is an auto-heal prompt (the giant "The live preview crashed…" structured
// prompt produced by useBuilderHeal). Instead of dumping the wall of text
// into chat, we show a small "Auto-fixing preview error" pill with the file
// name + the original error message, expandable on click for full details.

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ShieldAlert, ChevronDown, FileWarning } from "lucide-react";

// Heuristic: heal prompts always start with this exact sentence.
const HEAL_SIGNATURE = "The live preview crashed with a runtime error";

export type ParsedHeal = {
  errorMessage: string;
  filePath: string | null;
  full: string;
};

export function parseHealMarker(content: string): ParsedHeal | null {
  if (!content || !content.includes(HEAL_SIGNATURE)) return null;
  // ERROR MESSAGE block
  const errMatch = content.match(/═══ ERROR MESSAGE ═══\s*([\s\S]*?)(?:\n═══|$)/);
  const errorMessage = errMatch ? errMatch[1].trim() : "Runtime error";
  // SUSPECTED CULPRIT → File: path
  const fileMatch = content.match(/File:\s*([^\s\n]+)/);
  return {
    errorMessage: errorMessage.length > 240 ? errorMessage.slice(0, 237) + "…" : errorMessage,
    filePath: fileMatch ? fileMatch[1] : null,
    full: content,
  };
}

export function HealBadge({ parsed }: { parsed: ParsedHeal }) {
  const [open, setOpen] = useState(false);
  const fileName = parsed.filePath ? parsed.filePath.split("/").pop() : null;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
      className="flex flex-col gap-1.5 max-w-full"
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={[
          "group/heal inline-flex items-center gap-2 self-start",
          "rounded-full pl-2.5 pr-2 py-1.5",
          "bg-gradient-to-r from-destructive/15 via-destructive/10 to-transparent",
          "border border-destructive/30",
          "shadow-[0_0_18px_-6px_hsl(var(--destructive)/0.55)]",
          "text-[12.5px] font-medium text-foreground",
          "hover:border-destructive/50 transition-colors",
        ].join(" ")}
        aria-expanded={open}
      >
        <motion.span
          animate={{ scale: [1, 1.15, 1] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          className="inline-flex"
          aria-hidden
        >
          <ShieldAlert size={12} className="text-destructive" />
        </motion.span>
        <span className="tracking-tight">Auto-fixing preview error</span>
        {fileName && (
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 bg-destructive/20 border border-destructive/30 text-[10.5px] font-mono font-semibold text-destructive max-w-[180px]">
            <FileWarning size={9} className="shrink-0 opacity-90" />
            <span className="truncate">{fileName}</span>
          </span>
        )}
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.18 }}
          className="inline-flex text-[hsl(var(--foreground-muted))] group-hover/heal:text-foreground"
          aria-hidden
        >
          <ChevronDown size={12} />
        </motion.span>
      </button>

      <span
        className="text-[11.5px] text-[hsl(var(--foreground-subtle))] italic pl-1 line-clamp-2"
        title={parsed.errorMessage}
      >
        {parsed.errorMessage}
      </span>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="heal-full"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
            className="overflow-hidden"
          >
            <pre className="mt-1 max-h-64 overflow-auto rounded-md border border-[hsl(0_0%_100%/0.08)] bg-[hsl(var(--bg-elevated))] p-2.5 text-[11px] leading-[1.55] font-mono text-[hsl(var(--foreground-muted))] whitespace-pre-wrap">
              {parsed.full}
            </pre>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
