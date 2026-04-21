import { forwardRef } from "react";
import { motion } from "framer-motion";
import { FilePlus2, FilePen } from "lucide-react";
import { getFileIcon } from "./file-icons";
import { cn } from "@/lib/utils";

export type FileChange = {
  path: string;
  kind: "created" | "modified";
  additions?: number;
  deletions?: number;
};

type Props = {
  changes: FileChange[];
  existingPaths: Set<string>;
  activePath?: string;
  onOpen: (path: string) => void;
};

export const FileDiffList = forwardRef<HTMLDivElement, Props>(
  ({ changes, existingPaths, activePath, onOpen }, ref) => {
    if (changes.length === 0) return null;

    // Dedupe by path (keep last occurrence)
    const seen = new Map<string, FileChange>();
    for (const c of changes) seen.set(c.path, c);
    const list = Array.from(seen.values());

    return (
      <div ref={ref} className="mt-2.5 space-y-1 not-prose">
        {list.map((c, i) => (
          <FileDiffCard
            key={c.path}
            change={c}
            isNew={!existingPaths.has(c.path) || c.kind === "created"}
            isActive={activePath === c.path}
            onOpen={() => onOpen(c.path)}
            delay={i * 0.04}
          />
        ))}
      </div>
    );
  },
);
FileDiffList.displayName = "FileDiffList";

const FileDiffCard = ({
  change,
  isNew,
  isActive,
  onOpen,
  delay,
}: {
  change: FileChange;
  isNew: boolean;
  isActive: boolean;
  onOpen: () => void;
  delay: number;
}) => {
  const { Icon, colorClass } = getFileIcon(change.path);
  const Action = isNew ? FilePlus2 : FilePen;
  const fileName = change.path.split("/").pop() ?? change.path;
  const dir = change.path.slice(0, change.path.length - fileName.length).replace(/\/$/, "");

  return (
    <motion.button
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay, ease: [0.4, 0, 0.2, 1] }}
      onClick={onOpen}
      className={cn(
        "group w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg",
        "bg-[hsl(var(--bg-subtle))] border border-[hsl(0_0%_100%/0.06)]",
        "hover:bg-[hsl(var(--bg-elevated))] hover:border-primary/30",
        "transition-all duration-150 text-left",
        isActive && "border-primary/40 bg-primary/5",
      )}
    >
      <div
        className={cn(
          "shrink-0 size-6 rounded-md flex items-center justify-center border",
          isNew
            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
            : "bg-amber-500/10 border-amber-500/30 text-amber-400",
        )}
        aria-hidden
      >
        <Action size={11} />
      </div>

      <Icon size={13} className={cn("shrink-0", colorClass)} />

      <div className="flex-1 min-w-0 flex items-baseline gap-1.5">
        <span className="text-[12.5px] font-medium text-foreground truncate">{fileName}</span>
        {dir && (
          <span className="text-[10.5px] font-mono text-[hsl(var(--foreground-subtle))] truncate">
            {dir}
          </span>
        )}
      </div>

      <div className="shrink-0 flex items-center gap-1.5 font-mono text-[10.5px]">
        {typeof change.additions === "number" && change.additions > 0 && (
          <span className="text-emerald-400">+{change.additions}</span>
        )}
        {typeof change.deletions === "number" && change.deletions > 0 && (
          <span className="text-rose-400">−{change.deletions}</span>
        )}
        <span className="text-[hsl(var(--foreground-subtle))] uppercase tracking-wider opacity-0 group-hover:opacity-100 transition-opacity">
          {isNew ? "new" : "edit"}
        </span>
      </div>
    </motion.button>
  );
};
