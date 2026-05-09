import { useEffect, useState } from "react";

/**
 * Full-screen loader for the Builder workspace.
 * After 12s with no project data, surfaces a "still loading" hint + reload button.
 */
export const WorkspaceLoader = ({ label }: { label: string }) => {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 12_000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center text-[hsl(var(--foreground-muted))] gap-3 font-mono text-sm px-6 text-center">
      <div className="flex items-center gap-2">
        <div className="size-2 rounded-full bg-primary animate-pulse" />
        {label}
      </div>
      {slow && (
        <div className="space-y-2 max-w-xs animate-fade-in">
          <p className="text-xs">Taking longer than usual…</p>
          <button
            onClick={() => window.location.reload()}
            className="text-xs px-3 py-1.5 rounded-md bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)] hover:bg-[hsl(var(--bg-subtle))] transition"
          >
            Reload workspace
          </button>
        </div>
      )}
    </div>
  );
};
