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

const TOOL_META: Record<string, { label: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = {
  read_file: { label: "Reading", icon: FileSearch },
  write_file: { label: "Writing", icon: FilePlus },
  list_files: { label: "Listing files", icon: ListTree },
  search_files: { label: "Searching", icon: Search },
  run_typecheck: { label: "Type-checking", icon: ShieldCheck },
  ask_user: { label: "Asking", icon: HelpCircle },
};

function describeArgs(name: string, args: any): string {
  if (!args || typeof args !== "object") return "";
  if (name === "read_file" || name === "write_file") return String(args.path ?? "");
  if (name === "search_files") return `"${args.query ?? ""}"`;
  if (name === "list_files") return args.dir ?? "/";
  return "";
}

const ToolRow = memo(function ToolRow({
  step,
}: {
  step: Extract<TimelineStep, { kind: "tool" }>;
}) {
  const meta = TOOL_META[step.name] ?? { label: step.name, icon: FileText };
  const Icon = meta.icon;
  const detail = describeArgs(step.name, step.args);

  return (
    <motion.div
      initial={{ opacity: 0, x: -4 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.18 }}
      className={cn(
        "flex items-center gap-2 rounded-md border border-[hsl(0_0%_100%/0.06)] px-2.5 py-1.5 text-[12px]",
        "bg-[hsl(0_0%_100%/0.02)]",
      )}
    >
      <Icon size={13} className="text-primary shrink-0" />
      <span className="text-[hsl(var(--foreground-muted))] shrink-0">{meta.label}</span>
      {detail && (
        <code className="font-mono text-[11.5px] text-foreground truncate min-w-0">
          {detail}
        </code>
      )}
      <span className="ml-auto shrink-0">
        {step.status === "running" && <Loader2 size={12} className="animate-spin text-primary" />}
        {step.status === "ok" && <CheckCircle2 size={12} className="text-green-500" />}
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
