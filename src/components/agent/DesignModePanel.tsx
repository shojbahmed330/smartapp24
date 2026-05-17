import { Sparkles, RefreshCw, X, Hammer, Loader2, AlertCircle } from "lucide-react";
import type { DesignModeState } from "@/hooks/useDesignMode";

interface Props {
  state: DesignModeState;
  onBuild: () => void;
  onRegenerate: () => void;
  onSkip: () => void;
}

/**
 * Floating panel above the composer. Shows the Claude-generated mobile HTML
 * prototype in an iframe and lets the user approve → triggers the main agent
 * build with the HTML as design reference.
 */
export const DesignModePanel = ({ state, onBuild, onRegenerate, onSkip }: Props) => {
  if (state.status === "idle") return null;

  return (
    <div className="border-t border-border bg-background/95 backdrop-blur-xl supports-[backdrop-filter]:bg-background/80 shadow-[0_-8px_24px_-12px_hsl(var(--background))]">
      <div className="p-3">
        <div className="rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/10 via-background to-background overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-border/50 bg-background/40">
            <div className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary/60 shadow-sm shadow-primary/30">
              <Sparkles size={14} className="text-primary-foreground" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary leading-tight">
                Design Preview
              </div>
              <div className="truncate text-xs text-muted-foreground leading-tight">
                {state.status === "generating" && "Claude Opus is sketching your app…"}
                {state.status === "saving" && "Saving reference & starting build…"}
                {state.status === "preview" && "Approve to start building, or regenerate"}
                {state.status === "error" && "Couldn't generate preview"}
              </div>
            </div>
            <button
              type="button"
              onClick={onSkip}
              title="Skip design preview"
              className="size-7 grid place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground active:scale-95 transition"
            >
              <X size={14} />
            </button>
          </div>

          {state.status === "generating" && (
            <div className="h-[280px] grid place-items-center text-sm text-muted-foreground">
              <div className="flex flex-col items-center gap-2">
                <Loader2 size={20} className="animate-spin text-primary" />
                <div>Designing mobile prototype…</div>
                <div className="text-[10px] text-muted-foreground/70">~10–20s</div>
              </div>
            </div>
          )}

          {state.status === "error" && (
            <div className="p-4 flex flex-col items-center gap-3">
              <div className="flex items-center gap-2 text-destructive text-sm">
                <AlertCircle size={16} />
                <span>{state.error || "Generation failed"}</span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onRegenerate}
                  className="h-8 px-3 rounded-lg text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90 active:scale-[0.97] transition inline-flex items-center gap-1.5"
                >
                  <RefreshCw size={12} /> Try again
                </button>
                <button
                  type="button"
                  onClick={onSkip}
                  className="h-8 px-3 rounded-lg text-xs font-medium border border-border hover:bg-muted active:scale-[0.97] transition"
                >
                  Skip
                </button>
              </div>
            </div>
          )}

          {state.status === "preview" && state.html && (
            <>
              <div className="bg-muted/20 grid place-items-center py-3">
                <div className="w-[260px] h-[440px] rounded-[28px] border-[6px] border-foreground/80 overflow-hidden shadow-2xl bg-background">
                  <iframe
                    srcDoc={state.html}
                    title="Design preview"
                    sandbox="allow-scripts"
                    className="w-[390px] h-[660px] origin-top-left"
                    style={{ transform: "scale(0.6667)" }}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 p-3 border-t border-border/50 bg-background/60">
                <button
                  type="button"
                  onClick={onBuild}
                  className="flex-1 h-10 rounded-xl text-sm font-semibold bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-md shadow-primary/30 hover:brightness-110 active:scale-[0.98] transition inline-flex items-center justify-center gap-2"
                >
                  <Hammer size={14} /> Build this design
                </button>
                <button
                  type="button"
                  onClick={onRegenerate}
                  title="Regenerate"
                  className="h-10 px-3 rounded-xl border border-border hover:bg-muted active:scale-[0.97] transition inline-flex items-center gap-1.5 text-xs font-medium"
                >
                  <RefreshCw size={12} /> Retry
                </button>
                <button
                  type="button"
                  onClick={onSkip}
                  className="h-10 px-3 rounded-xl border border-border hover:bg-muted active:scale-[0.97] transition text-xs font-medium"
                >
                  Skip
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
