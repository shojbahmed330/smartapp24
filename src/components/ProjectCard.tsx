import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { MoreVertical, Trash2, Copy, ExternalLink, X, Pencil } from "lucide-react";
import { useLongPress } from "@/hooks/useLongPress";
import { haptic } from "@/lib/haptics";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Project } from "@/lib/store";

type Props = {
  project: Project;
  index: number;
  onOpen: () => void;
  onDelete: () => void;
  onEdit?: () => void;
  onCopyLink?: () => void;
};

/**
 * Mobile-first project card.
 * - Tap → open project
 * - Long-press (mobile) → bottom-sheet action menu
 * - Kebab/Desktop → popover anchored to the card
 */
export const ProjectCard = ({ project, index, onOpen, onDelete, onEdit, onCopyLink }: Props) => {
  // Separate state: desktop uses anchored popover, mobile long-press uses bottom sheet.
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const longPress = useLongPress(() => {
    // Mobile-only: open the bottom sheet on long press.
    if (window.matchMedia("(max-width: 639px)").matches) {
      setSheetOpen(true);
    } else {
      setPopoverOpen(true);
    }
  }, { delay: 450 });

  const handleClick = () => {
    if (longPress.didFireRef.current) {
      longPress.didFireRef.current = false;
      return;
    }
    haptic("light");
    onOpen();
  };

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: index * 0.05 }}
        whileTap={{ scale: 0.98 }}
        className="glass rounded-2xl p-5 hover:border-primary/50 border border-transparent transition cursor-pointer group select-none touch-manipulation"
        onClick={handleClick}
        onPointerDown={longPress.onPointerDown}
        onPointerMove={longPress.onPointerMove}
        onPointerUp={longPress.onPointerUp}
        onPointerCancel={longPress.onPointerCancel}
        onPointerLeave={longPress.onPointerLeave}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="flex items-start justify-between mb-3 gap-2">
          <h3 className="font-semibold text-lg leading-tight line-clamp-2 flex-1">{project.name}</h3>
          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
            <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
              <PopoverTrigger asChild>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    haptic("light");
                    // On mobile prefer the bottom sheet (more thumb-friendly).
                    if (window.matchMedia("(max-width: 639px)").matches) {
                      setSheetOpen(true);
                    } else {
                      setPopoverOpen(true);
                    }
                  }}
                  className="md:opacity-0 md:group-hover:opacity-100 data-[state=open]:opacity-100 text-muted-foreground hover:text-foreground p-2 -m-2 rounded-md transition"
                  aria-label="Open menu"
                >
                  <MoreVertical size={18} />
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                sideOffset={6}
                className="glass-strong w-56 rounded-xl border border-border p-1.5 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <MenuItem
                  icon={<ExternalLink size={16} />}
                  label="Open"
                  onClick={() => { setPopoverOpen(false); haptic("light"); onOpen(); }}
                />
                {onEdit && (
                  <MenuItem
                    icon={<Pencil size={16} />}
                    label="Rename / Edit"
                    onClick={() => { setPopoverOpen(false); haptic("light"); onEdit(); }}
                  />
                )}
                {onCopyLink && (
                  <MenuItem
                    icon={<Copy size={16} />}
                    label="Copy link"
                    onClick={() => { setPopoverOpen(false); haptic("light"); onCopyLink(); }}
                  />
                )}
                <div className="my-1 h-px bg-border" />
                <MenuItem
                  icon={<Trash2 size={16} />}
                  label="Delete project"
                  destructive
                  onClick={() => { setPopoverOpen(false); haptic("warning"); onDelete(); }}
                />
              </PopoverContent>
            </Popover>
          </div>
        </div>
        <p className="text-sm text-muted-foreground line-clamp-2 mb-4 min-h-[2.5rem]">
          {project.description || "No description"}
        </p>
        <div className="text-xs text-muted-foreground">
          Updated {new Date(project.updatedAt).toLocaleDateString()}
        </div>
      </motion.div>

      {/* Mobile bottom sheet (long-press / kebab on small screens) */}
      <AnimatePresence>
        {sheetOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm sm:hidden"
              onClick={() => setSheetOpen(false)}
            />
            <motion.div
              initial={{ y: "100%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: "100%", opacity: 0 }}
              transition={{ type: "spring", stiffness: 380, damping: 32 }}
              className="fixed left-0 right-0 bottom-0 z-50 sm:hidden"
              style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            >
              <div className="glass-strong rounded-t-3xl border-t border-border overflow-hidden">
                <div className="flex justify-center pt-3 pb-1">
                  <div className="h-1 w-10 rounded-full bg-muted-foreground/30" />
                </div>
                <div className="px-5 pt-3 pb-2 flex items-center justify-between">
                  <div className="min-w-0">
                    <div className="text-xs uppercase tracking-wider text-muted-foreground">Project</div>
                    <div className="font-semibold truncate">{project.name}</div>
                  </div>
                  <button
                    onClick={() => setSheetOpen(false)}
                    className="p-2 -m-2 text-muted-foreground hover:text-foreground"
                    aria-label="Close"
                  >
                    <X size={18} />
                  </button>
                </div>
                <div className="p-2">
                  <ActionRow icon={<ExternalLink size={18} />} label="Open" onClick={() => { setSheetOpen(false); haptic("light"); onOpen(); }} />
                  {onEdit && <ActionRow icon={<Pencil size={18} />} label="Rename / Edit" onClick={() => { setSheetOpen(false); haptic("light"); onEdit(); }} />}
                  {onCopyLink && <ActionRow icon={<Copy size={18} />} label="Copy link" onClick={() => { setSheetOpen(false); haptic("light"); onCopyLink(); }} />}
                  <ActionRow icon={<Trash2 size={18} />} label="Delete project" destructive onClick={() => { setSheetOpen(false); haptic("warning"); onDelete(); }} />
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
};

const MenuItem = ({
  icon, label, onClick, destructive,
}: { icon: React.ReactNode; label: string; onClick: () => void; destructive?: boolean }) => (
  <button
    onClick={onClick}
    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-sm font-medium transition-colors ${
      destructive ? "text-destructive hover:bg-destructive/10" : "text-foreground hover:bg-muted"
    }`}
  >
    <span className={destructive ? "text-destructive" : "text-muted-foreground"}>{icon}</span>
    {label}
  </button>
);

const ActionRow = ({
  icon, label, onClick, destructive,
}: { icon: React.ReactNode; label: string; onClick: () => void; destructive?: boolean }) => (
  <button
    onClick={onClick}
    className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl text-left text-[15px] font-medium transition-colors active:scale-[0.98] ${
      destructive ? "text-destructive hover:bg-destructive/10" : "text-foreground hover:bg-muted"
    }`}
  >
    <span className={destructive ? "text-destructive" : "text-muted-foreground"}>{icon}</span>
    {label}
  </button>
);
