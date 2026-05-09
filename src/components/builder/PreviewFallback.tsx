import { Eye } from "lucide-react";

/** Empty / pre-boot state shown in the right pane before the live preview is ready. */
export const PreviewFallback = ({ filesReady = false }: { filesReady?: boolean }) => (
  <div className="h-full flex items-center justify-center bg-[hsl(var(--bg-subtle))] px-6">
    <div className="max-w-sm text-center space-y-3">
      <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.06)]">
        <Eye size={20} className="text-primary" />
      </div>
      <div>
        <h3 className="text-sm font-semibold text-foreground">
          {filesReady ? "Loading preview…" : "Preview will appear after files are generated"}
        </h3>
        <p className="mt-1 text-xs text-[hsl(var(--foreground-muted))]">
          {filesReady
            ? "Starting the live sandbox only when needed, so the workspace opens faster."
            : "Open chat and start building — the heavy live preview stays unloaded until your app has code to run."}
        </p>
      </div>
    </div>
  </div>
);
