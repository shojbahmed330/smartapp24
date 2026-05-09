// Tiny pulse dot in the preview pane that signals iframe rebuild status.
// Listens for iframe `load` events on the wrapper element passed in via ref.
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type State = "idle" | "building" | "success" | "error";

type Props = {
  iframe: HTMLIFrameElement | null;
  hasError?: boolean;
  className?: string;
};

export const HotReloadIndicator = ({ iframe, hasError, className }: Props) => {
  const [state, setState] = useState<State>("idle");

  useEffect(() => {
    if (!iframe) return;
    let timer: number | undefined;
    const onLoadStart = () => setState("building");
    const onLoad = () => {
      setState("success");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setState("idle"), 1800);
    };
    iframe.addEventListener("loadstart", onLoadStart);
    iframe.addEventListener("load", onLoad);
    return () => {
      iframe.removeEventListener("loadstart", onLoadStart);
      iframe.removeEventListener("load", onLoad);
      window.clearTimeout(timer);
    };
  }, [iframe]);

  useEffect(() => {
    if (hasError) setState("error");
  }, [hasError]);

  if (state === "idle") return null;

  const color =
    state === "building" ? "bg-amber-500"
    : state === "success" ? "bg-emerald-500"
    : "bg-destructive";

  const label =
    state === "building" ? "Rebuilding…"
    : state === "success" ? "Updated" : "Error";

  return (
    <div
      className={cn(
        "pointer-events-none absolute top-2 right-2 z-30 flex items-center gap-1.5 rounded-full bg-background/85 backdrop-blur-md border border-border px-2 py-1 text-[10px] font-medium text-muted-foreground shadow-sm",
        className,
      )}
      role="status"
      aria-live="polite"
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", color, state === "building" && "animate-pulse")} />
      {label}
    </div>
  );
};
