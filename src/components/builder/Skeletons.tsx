import { forwardRef } from "react";
import { Skeleton } from "@/components/motion/Skeleton";

/** Skeleton bubble that mimics a chat message while it streams in. */
export const ChatMessageSkeleton = forwardRef<
  HTMLDivElement,
  { side?: "user" | "assistant" }
>(({ side = "assistant" }, ref) => {
  const isUser = side === "user";
  return (
    <div ref={ref} className={`flex gap-2.5 ${isUser ? "flex-row-reverse" : ""}`}>
      <Skeleton variant="circle" className="size-7 shrink-0 rounded-md" />
      <div
        className={`flex-1 max-w-[85%] rounded-lg px-3.5 py-3 space-y-2 ${
          isUser
            ? "bg-primary/10 border border-primary/20"
            : "bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.06)]"
        }`}
      >
        <Skeleton className="h-3 w-3/4" />
        <Skeleton className="h-3 w-5/6" />
        <Skeleton className="h-3 w-2/5" />
      </div>
    </div>
  );
});
ChatMessageSkeleton.displayName = "ChatMessageSkeleton";

/** Full-screen Builder skeleton shown while route lazy-chunk + project load. */
export const BuilderSkeleton = () => (
  <div className="h-[var(--app-height,100dvh)] flex flex-col bg-background">
    {/* Top bar */}
    <div className="h-12 border-b border-[hsl(0_0%_100%/0.06)] flex items-center justify-between px-3 shrink-0">
      <div className="flex items-center gap-2">
        <Skeleton className="size-6 rounded-md" />
        <Skeleton className="h-4 w-32" />
      </div>
      <div className="flex items-center gap-2">
        <Skeleton className="h-7 w-16 rounded-md" />
        <Skeleton className="h-7 w-7 rounded-full" />
      </div>
    </div>
    {/* Body — chat + right panel on desktop, single column mobile */}
    <div className="flex-1 grid grid-cols-1 md:grid-cols-[38%_1fr] min-h-0">
      <div className="hidden md:block border-r border-[hsl(0_0%_100%/0.06)] p-4 space-y-4">
        <ChatMessageSkeleton />
        <ChatMessageSkeleton side="user" />
        <ChatMessageSkeleton />
      </div>
      <div className="p-4 space-y-3">
        <Skeleton className="h-8 w-40" />
        <Skeleton variant="card" className="h-[60vh]" />
      </div>
    </div>
  </div>
);

/**
 * Full-screen Monaco editor skeleton — shown while the heavy chunk loads.
 * forwardRef'd because Suspense's loading fallback receives a ref from Monaco's wrapper.
 */
export const CodeEditorSkeleton = forwardRef<HTMLDivElement>((_props, ref) => (
  <div ref={ref} className="h-full flex flex-col bg-[hsl(var(--bg-subtle))]">
    <div className="px-4 py-2 border-b border-[hsl(0_0%_100%/0.06)] flex items-center gap-2">
      <Skeleton className="size-3 rounded" />
      <Skeleton className="h-3 w-48" />
    </div>
    <div className="flex-1 p-4 space-y-2 font-mono">
      {Array.from({ length: 14 }).map((_, i) => (
        <div key={i} className="flex gap-3 items-center">
          <Skeleton className="h-3 w-6 opacity-50" />
          <div
            className="relative overflow-hidden bg-[hsl(0_0%_100%/0.04)] rounded h-3 before:absolute before:inset-0 before:-translate-x-full before:animate-[shimmer_1.6s_linear_infinite] before:bg-gradient-to-r before:from-transparent before:via-[hsl(0_0%_100%/0.06)] before:to-transparent"
            style={{ width: `${30 + ((i * 13) % 60)}%` }}
          />
        </div>
      ))}
    </div>
  </div>
));
CodeEditorSkeleton.displayName = "CodeEditorSkeleton";
