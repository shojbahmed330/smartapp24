import { Plus, History } from "lucide-react";

type Props = {
  onNewChat?: () => void;
  onOpenHistory?: () => void;
};

export const ChatHeader = ({ onNewChat, onOpenHistory }: Props) => (
  <>
    {/* Thin gradient line at the very top */}
    <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent pointer-events-none z-10" />
    <div className="relative flex items-center justify-end gap-1 px-2 pt-2 pb-1 shrink-0">
      <button
        onClick={onNewChat}
        className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.05)] transition-colors"
        aria-label="New chat"
        title="New chat"
      >
        <Plus size={12} />
        <span>New</span>
      </button>
      <button
        onClick={onOpenHistory}
        className="p-1.5 rounded-md text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.05)] transition-colors"
        aria-label="History"
        title="History"
      >
        <History size={12} />
      </button>
    </div>
  </>
);
