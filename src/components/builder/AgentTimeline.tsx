// AgentTimeline — renders the live "thought stream" of the agent inside a
// chat message bubble. Shows each tool call as a compact row with status,
// streams thinking text inline, and collapses long tool results.
import { memo } from "react";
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

export const AgentTimeline = ({ steps }: { steps: TimelineStep[] }) => {
  if (steps.length === 0) return null;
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
          // ask handled by QuestionCard outside the timeline
          return null;
        })}
      </AnimatePresence>
    </div>
  );
};
