import { Bell, Check, Trash2, CheckCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useNotifications } from "@/hooks/useNotifications";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

const typeColor: Record<string, string> = {
  success: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  error: "bg-red-500/15 text-red-300 border-red-500/30",
  warning: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  order: "bg-primary/15 text-primary border-primary/30",
  credit: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  info: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  system: "bg-muted text-muted-foreground border-border",
};

export const NotificationBell = () => {
  const navigate = useNavigate();
  const { items, unreadCount, markAllRead, markRead, remove } = useNotifications();

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative" aria-label="Notifications">
          <Bell size={16} />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 text-[9px] font-bold rounded-full bg-amber-500 text-amber-950">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[340px] p-0 bg-[hsl(var(--bg-elevated))] border-[hsl(0_0%_100%/0.08)]">
        <div className="flex items-center justify-between px-3 py-2 border-b border-[hsl(0_0%_100%/0.06)]">
          <div className="text-sm font-semibold">Notifications</div>
          {unreadCount > 0 && (
            <Button variant="ghost" size="sm" onClick={markAllRead} leftIcon={<CheckCheck size={12} />}>
              Mark all read
            </Button>
          )}
        </div>
        <ScrollArea className="max-h-[420px]">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted-foreground">
              No notifications yet.
            </div>
          ) : (
            <ul className="divide-y divide-[hsl(0_0%_100%/0.05)]">
              {items.map((n) => (
                <li
                  key={n.id}
                  className={cn(
                    "group px-3 py-2.5 hover:bg-[hsl(0_0%_100%/0.03)] cursor-pointer",
                    !n.read && "bg-primary/[0.04]",
                  )}
                  onClick={() => {
                    if (!n.read) markRead(n.id);
                    if (n.link) navigate(n.link);
                  }}
                >
                  <div className="flex items-start gap-2">
                    <span
                      className={cn(
                        "mt-0.5 inline-block px-1.5 py-0.5 rounded border text-[9px] uppercase tracking-wide shrink-0",
                        typeColor[n.type] ?? typeColor.info,
                      )}
                    >
                      {n.type}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium leading-snug truncate">{n.title}</div>
                      {n.body && <div className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{n.body}</div>}
                      <div className="text-[10px] text-muted-foreground mt-1">
                        {new Date(n.created_at).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex flex-col gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      {!n.read && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            markRead(n.id);
                          }}
                          className="p-1 hover:text-emerald-400"
                          aria-label="Mark read"
                        >
                          <Check size={12} />
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          remove(n.id);
                        }}
                        className="p-1 hover:text-destructive"
                        aria-label="Delete"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
};
