import { forwardRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { FilePlus2, FilePen, ChevronDown, FileStack } from "lucide-react";
import { getFileIcon } from "./file-icons";
import { cn } from "@/lib/utils";
import { PathHighlight } from "./PathHighlight";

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
  /** Collapse the list when there are more than this many files. Default: 3. */
  collapseThreshold?: number;
};

/**
 * Renders a tidy list of file-change cards with aggregate +/- counts and a
 * collapsible header when there are many files. Tapping a card opens that
 * file in the editor; tapping the header expands/collapses the group.
 */
export const FileDiffList = forwardRef<HTMLDivElement, Props>(
  ({ changes, existingPaths, activePath, onOpen, collapseThreshold = 3 }, ref) => {
    // Dedupe by path (keep last occurrence) — done before any hooks so length is stable.
    const seen = new Map<string, FileChange>();
    for (const c of changes) seen.set(c.path, c);
    const list = Array.from(seen.values());

    const startsCollapsed = list.length > collapseThreshold;
    const [collapsed, setCollapsed] = useState(startsCollapsed);

    if (list.length === 0) return null;

    const totals = list.reduce(
      (acc, c) => ({
        adds: acc.adds + (c.additions ?? 0),
        dels: acc.dels + (c.deletions ?? 0),
        created: acc.created + (c.kind === "created" || !existingPaths.has(c.path) ? 1 : 0),
      }),
      { adds: 0, dels: 0, created: 0 },
    );
    const modified = list.length - totals.created;

    return (
      <div ref={ref} className="mt-2.5 not-prose">
        {/* Group header — always rendered, doubles as collapse/expand toggle */}
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className={cn(
            "w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg",
            "bg-[hsl(var(--bg-subtle))] border border-[hsl(0_0%_100%/0.06)]",
            "hover:bg-[hsl(var(--bg-elevated))] hover:border-primary/30 transition-all",
            "text-[11.5px] font-mono text-[hsl(var(--foreground-muted))]",
            !collapsed && "rounded-b-none border-b-0",
          )}
          aria-expanded={!collapsed}
        >
          <FileStack size={12} className="text-primary/80 shrink-0" />
          <span className="font-semibold text-foreground">
            {list.length} {list.length === 1 ? "file" : "files"}
          </span>
          <span className="opacity-70 truncate">
            {totals.created > 0 && `${totals.created} new`}
            {totals.created > 0 && modified > 0 && " · "}
            {modified > 0 && `${modified} edit${modified === 1 ? "" : "s"}`}
          </span>
          <span className="ml-auto flex items-center gap-1.5 shrink-0">
            {totals.adds > 0 && <span className="text-emerald-400">+{totals.adds}</span>}
            {totals.dels > 0 && <span className="text-rose-400">−{totals.dels}</span>}
            <ChevronDown
              size={13}
              className={cn(
                "text-[hsl(var(--foreground-subtle))] transition-transform duration-200",
                collapsed && "-rotate-90",
              )}
            />
          </span>
        </button>

        <AnimatePresence initial={false}>
          {!collapsed && (
            <motion.div
              key="diff-list"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
              className={cn(
                "overflow-hidden",
                "rounded-b-lg border-x border-b border-[hsl(0_0%_100%/0.06)] bg-[hsl(var(--bg-subtle))]/40",
              )}
            >
              <div className="p-1 space-y-1">
                {list.map((c, i) => (
                  <FileDiffCard
                    key={c.path}
                    change={c}
                    isNew={!existingPaths.has(c.path) || c.kind === "created"}
                    isActive={activePath === c.path}
                    onOpen={() => onOpen(c.path)}
                    delay={i * 0.03}
                  />
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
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
        "group w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md",
        "hover:bg-[hsl(var(--bg-elevated))]",
        "transition-all duration-150 text-left",
        isActive && "bg-primary/10 ring-1 ring-primary/30",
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
