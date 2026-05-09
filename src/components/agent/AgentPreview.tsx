import { useMemo, useRef } from "react";
import { Eye, MousePointerClick, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";
import { useElementPicker } from "@/hooks/useElementPicker";

interface Props {
  messages: any[];
}

/** Pulls the latest get_preview_url tool result from the message stream. */
function findPreviewUrl(messages: any[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i]?.parts ?? [];
    for (let j = parts.length - 1; j >= 0; j--) {
      const p = parts[j];
      if (p?.type === "tool-get_preview_url" && p.state === "output-available") {
        const out = p.output;
        if (typeof out === "string") return out;
        if (out?.url) return out.url as string;
      }
    }
  }
  return null;
}

export const AgentPreview = ({ messages }: Props) => {
  const url = useMemo(() => findPreviewUrl(messages), [messages]);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const picker = useElementPicker(iframeRef);

  if (!url) {
    return (
      <div className="h-full flex items-center justify-center bg-muted/30 px-6">
        <div className="max-w-sm text-center space-y-3">
          <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-background border border-border">
            <Eye size={20} className="text-primary" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">
            Preview will appear here
          </h3>
          <p className="text-xs text-muted-foreground">
            Describe an app in chat — the agent boots a Daytona sandbox and
            shares the live URL when the dev server is up.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <iframe
        ref={iframeRef}
        src={url}
        title="App preview"
        className="w-full h-full border-0 bg-background"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
      />
      {/* Floating "Select element" toggle — bottom-right, picker overlay drawn
          inside the iframe by lovable-picker.js. */}
      <button
        type="button"
        onClick={picker.toggle}
        className={cn(
          "absolute bottom-3 right-3 z-10 inline-flex items-center gap-1.5",
          "rounded-full border border-border px-3 py-1.5 text-xs font-medium",
          "shadow-lg backdrop-blur-md transition-all active:scale-95",
          picker.active
            ? "bg-primary text-primary-foreground border-primary"
            : "bg-background/85 text-foreground hover:bg-background",
        )}
        title={picker.active ? "Click an element in the preview…" : "Pick an element to reference in chat"}
      >
        <MousePointerClick size={13} />
        {picker.active ? "Click an element…" : "Select"}
      </button>
    </div>
  );
};
