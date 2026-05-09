import { useMemo } from "react";
import { Eye } from "lucide-react";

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
    <iframe
      src={url}
      title="App preview"
      className="w-full h-full border-0 bg-background"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
    />
  );
};
