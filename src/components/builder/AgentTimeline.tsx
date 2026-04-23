// AgentTimeline — renders the live "thought stream" of the agent inside a
// chat message bubble. Shows each tool call as a compact row with status,
// streams thinking text inline, collapses long tool results, and inlines
// answered-question history + the active pending question card so the whole
// conversation flows naturally in one column.
import { memo, type ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  FileText,
  FileSearch,
  FilePlus,
  ListTree,
  Search,
  ShieldCheck,
  HelpCircle,
  CheckCircle2,
  Loader2,
  AlertCircle,
  MessageCircleQuestion,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type TimelineStep =
  | {
      kind: "thinking";
      id: string;
      text: string;
    }
  | {
      kind: "tool";
      id: string;
      name: string;
      args: any;
      status: "running" | "ok" | "error";
      result?: any;
    }
  | {
      kind: "ask";
      id: string;
      question: string;
      options: string[];
      answered?: string;
    }
  // A previously-asked question that the user has answered. Rendered as a
  // compact "Q → A" history pill inside the timeline.
  | {
      kind: "answered_question";
      id: string;
      question: string;
      answer: string;
    };

const TOOL_META: Record<
  string,
  { label: string; icon: LucideIcon; tone: "neutral" | "write" }
> = {
  read_file: { label: "Reading", icon: FileSearch, tone: "neutral" },
  write_file: { label: "Writing", icon: FilePlus, tone: "write" },
  list_files: { label: "Listing files", icon: ListTree, tone: "neutral" },
  search_files: { label: "Searching", icon: Search, tone: "neutral" },
  run_typecheck: { label: "Type-checking", icon: ShieldCheck, tone: "neutral" },
  ask_user: { label: "Asking", icon: HelpCircle, tone: "neutral" },
};

function describeArgs(name: string, args: any): string {
  if (!args || typeof args !== "object") return "";
  if (name === "read_file" || name === "write_file") return String(args.path ?? "");
  if (name === "search_files") return `"${args.query ?? ""}"`;
  if (name === "list_files") return args.dir ?? "/";
  return "";
}

// Show only the file name + parent folder so long paths don't get truncated
// into uselessness. Full path stays in the title attribute for hover.
function shortenPath(path: string): string {
  if (!path) return "";
  const parts = path.split("/").filter(Boolean);
  if (parts.length <= 2) return path;
  return `…/${parts.slice(-2).join("/")}`;
}

const ToolRow = memo(function ToolRow({
  step,
}: {
  step: Extract<TimelineStep, { kind: "tool" }>;
}) {
  const meta = TOOL_META[step.name] ?? {
    label: step.name,
    icon: FileText,
    tone: "neutral" as const,
  };
  const Icon = meta.icon;
  const detail = describeArgs(step.name, step.args);
  const isWrite = meta.tone === "write";
  const isFilePath = step.name === "read_file" || step.name === "write_file";
  const displayDetail = isFilePath ? shortenPath(detail) : detail;
  const writtenBadge = isWrite && step.status === "ok";

  return (
    <motion.div
      initial={{ opacity: 0, x: -4 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.18 }}
      title={detail || undefined}
      className={cn(
        "flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-[12px] transition-colors",
        isWrite
          ? "border-primary/30 bg-primary/[0.06]"
          : "border-[hsl(0_0%_100%/0.06)] bg-[hsl(0_0%_100%/0.02)]",
      )}
    >
      <Icon
        size={13}
        className={cn("shrink-0", isWrite ? "text-primary" : "text-primary/80")}
      />
      <span
        className={cn(
          "shrink-0",
          isWrite ? "text-primary font-medium" : "text-[hsl(var(--foreground-muted))]",
        )}
      >
        {meta.label}
      </span>
      {displayDetail && (
        <code
          className={cn(
            "font-mono text-[11.5px] truncate min-w-0",
            isWrite ? "text-foreground font-medium" : "text-foreground",
          )}
        >
          {displayDetail}
        </code>
      )}
      {writtenBadge && (
        <span className="shrink-0 rounded-sm bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
          Saved
        </span>
      )}
      <span className="ml-auto shrink-0">
        {step.status === "running" && <Loader2 size={12} className="animate-spin text-primary" />}
        {step.status === "ok" && !writtenBadge && (
          <CheckCircle2 size={12} className="text-primary" />
        )}
        {step.status === "error" && <AlertCircle size={12} className="text-destructive" />}
      </span>
    </motion.div>
  );
});

// Compact "Q → A" history pill for previously-answered questions.
const AnsweredQuestionRow = memo(function AnsweredQuestionRow({
  step,
}: {
  step: Extract<TimelineStep, { kind: "answered_question" }>;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 2 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      title={`Q: ${step.question}\nA: ${step.answer}`}
      className={cn(
        "flex items-center gap-2 rounded-md border border-primary/15 bg-primary/[0.04]",
        "px-2.5 py-1.5 text-[12px]",
      )}
    >
      <MessageCircleQuestion size={13} className="shrink-0 text-primary/80" />
      <span className="shrink-0 text-[hsl(var(--foreground-muted))]">Q:</span>
      <span className="truncate min-w-0 text-foreground/90">{step.question}</span>
      <span className="shrink-0 text-[hsl(var(--foreground-muted))]">→</span>
      <span className="shrink-0 text-[hsl(var(--foreground-muted))]">A:</span>
      <span className="truncate min-w-0 font-medium text-foreground">{step.answer}</span>
      <CheckCircle2 size={12} className="ml-auto shrink-0 text-primary" />
    </motion.div>
  );
});

type Props = {
  steps: TimelineStep[];
  // Optional active question card injected at the end of the timeline so the
  // pending prompt sits naturally inline with the rest of the agent's flow.
  activeQuestion?: ReactNode;
};

export const AgentTimeline = ({ steps, activeQuestion }: Props) => {
  if (steps.length === 0 && !activeQuestion) return null;
  return (
    <div className="space-y-1.5">
      <AnimatePresence initial={false}>
        {steps.map((step) => {
          if (step.kind === "thinking") {
            return (
              <motion.p
                key={step.id}
                initial={{ opacity: 0, y: 2 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-[13px] leading-relaxed text-foreground/90 whitespace-pre-wrap"
              >
                {step.text}
              </motion.p>
            );
          }
          if (step.kind === "tool") {
            return <ToolRow key={step.id} step={step} />;
          }
          if (step.kind === "answered_question") {
            return <AnsweredQuestionRow key={step.id} step={step} />;
          }
          // `ask` is rendered via the activeQuestion slot below.
          return null;
        })}
      </AnimatePresence>

      {/* Active pending question — wrapped in a pulsing primary ring so it
          stands out as the one thing waiting on the user. */}
      {activeQuestion && (
        <motion.div
          layout
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className={cn(
            "relative rounded-xl",
            // Outer pulsing ring uses the primary token via box-shadow so it
            // doesn't shift layout. Animation defined in tailwind config.
            "before:absolute before:inset-0 before:rounded-xl before:pointer-events-none",
            "before:ring-2 before:ring-primary/40 before:animate-pulse",
          )}
        >
          <div className="relative">{activeQuestion}</div>
        </motion.div>
      )}
    </div>
  );
};
