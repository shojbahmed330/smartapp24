import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, MousePointerClick, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";
import { useElementPicker } from "@/hooks/useElementPicker";
import { DeviceFrame, DeviceToggle, type DeviceMode } from "./DeviceFrame";

interface Props {
  messages: any[];
  fallbackUrl?: string | null;
}

/**
 * Pulls the latest preview URL from tool outputs ONLY.
 * We deliberately DO NOT scan assistant message text — old chats reference
 * dead sandbox URLs that no longer resolve (the sandbox ID changes when
 * Daytona recreates the workspace), which would override the live
 * `fallbackUrl` from the keep-alive ping and show "Server Not Found".
 */
function findPreviewUrl(messages: any[]): string | null {
  const extractUrl = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const match = value.match(/https?:\/\/[^\s)\]"'<>]+/);
    return match?.[0] ?? null;
  };

  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i]?.parts ?? [];
    for (let j = parts.length - 1; j >= 0; j--) {
      const p = parts[j];
      if (
        (p?.type === "tool-get_preview_url" ||
          p?.type === "tool-start_dev_server" ||
          p?.type === "tool-restart_dev_server" ||
          p?.type === "tool-run_command") &&
        p.state === "output-available"
      ) {
        const out = p.output;
        if (typeof out === "string") return extractUrl(out);
        if (out?.url) return out.url as string;
        if (out?.preview?.url) return out.preview.url as string;
      }
    }
  }
  return null;
}

function isPreviewProxyUrl(value: string): boolean {
  try {
    return new URL(value).pathname.includes("/functions/v1/daytona-preview/");
  } catch {
    return false;
  }
}

/**
 * Wrap a raw Daytona signed-preview URL through our `daytona-preview` edge
 * function so the iframe can load it without hitting Daytona's cross-site
 * "Preview URL Warning" interstitial. The proxy adds the server-only
 * `X-Daytona-Skip-Preview-Warning` header that browsers cannot send.
 *
 * Only used for the iframe — the chat-visible "open in new tab" link still
 * uses the direct Daytona URL, because Supabase's edge gateway force-downgrades
 * function HTML responses to `text/plain` (which would render as raw source
 * in a top-level browser tab).
 */
function toIframeProxyUrl(rawUrl: string): string {
  if (isPreviewProxyUrl(rawUrl)) return rawUrl;
  try {
    const host = new URL(rawUrl).hostname;
    const isDaytona =
      /(\.daytonaproxy\d*\.net|\.daytona\.work|\.daytona\.app|\.daytonaapp\.io)$/i.test(host) ||
      /^\d+-[0-9a-z-]{8,}\./i.test(host);
    if (!isDaytona) return rawUrl;
    const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL as string | undefined;
    if (!supabaseUrl) return rawUrl;
    const b64 = btoa(rawUrl).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/daytona-preview/${b64}`;
  } catch {
    return rawUrl;
  }
}

function withPreviewBase(html: string, url: string): string {
  const safeUrl = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const previewHead = `<base href="${safeUrl}"><script>tailwind={config:{darkMode:'class',theme:{extend:{colors:{border:'hsl(var(--border))',input:'hsl(var(--input))',ring:'hsl(var(--ring))',background:'hsl(var(--background))',foreground:'hsl(var(--foreground))',primary:{DEFAULT:'hsl(var(--primary))',foreground:'hsl(var(--primary-foreground))'},secondary:{DEFAULT:'hsl(var(--secondary))',foreground:'hsl(var(--secondary-foreground))'},destructive:{DEFAULT:'hsl(var(--destructive))',foreground:'hsl(var(--destructive-foreground))'},muted:{DEFAULT:'hsl(var(--muted))',foreground:'hsl(var(--muted-foreground))'},accent:{DEFAULT:'hsl(var(--accent))',foreground:'hsl(var(--accent-foreground))'},popover:{DEFAULT:'hsl(var(--popover))',foreground:'hsl(var(--popover-foreground))'},card:{DEFAULT:'hsl(var(--card))',foreground:'hsl(var(--card-foreground))'}},borderRadius:{lg:'var(--radius)',md:'calc(var(--radius) - 2px)',sm:'calc(var(--radius) - 4px)'}}}}}</script><script src="https://cdn.tailwindcss.com"></script>`;
  const next = /<base\b/i.test(html) ? html.replace(/<base\b[^>]*>/i, previewHead) : html;
  if (next !== html) return next;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head([^>]*)>/i, `<head$1>${previewHead}`);
  return `${previewHead}${html}`;
}

export const AgentPreview = ({ messages, fallbackUrl }: Props) => {
  // Live keep-alive URL ALWAYS wins over historic tool outputs — older
  // tool results can reference a sandbox that has since been recreated.
  const rawUrl = useMemo(() => fallbackUrl ?? findPreviewUrl(messages) ?? null, [messages, fallbackUrl]);
  // Always proxy through `daytona-preview` for the iframe so we bypass the
  // Daytona warning interstitial (Sec-Fetch-Site cross-site gate).
  const url = useMemo(() => (rawUrl ? toIframeProxyUrl(rawUrl) : null), [rawUrl]);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const picker = useElementPicker(iframeRef);
  const [device, setDevice] = useState<DeviceMode>("desktop");
  const [srcDoc, setSrcDoc] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const needsSrcDoc = useMemo(() => (url ? isPreviewProxyUrl(url) : false), [url]);

  useEffect(() => {
    if (!url || !needsSrcDoc) {
      setSrcDoc(null);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    setSrcDoc(null);
    setBlobUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
    setLoadError(null);

    fetch(url, { cache: "no-store" })
      .then(async (res) => {
        const html = await res.text();
        if (!res.ok) throw new Error(html || `Preview request failed (${res.status})`);
        if (!cancelled) {
          const documentHtml = withPreviewBase(html, url);
          const nextBlobUrl = URL.createObjectURL(new Blob([documentHtml], { type: "text/html" }));
          setSrcDoc(documentHtml);
          setBlobUrl(nextBlobUrl);
        }
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "Preview failed to load");
      });

    return () => {
      cancelled = true;
      setBlobUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
    };
  }, [needsSrcDoc, url]);

  if (!url) {
    return (
      <div className="h-full flex items-center justify-center bg-gradient-to-br from-muted/20 via-background to-primary/5 px-6 relative overflow-hidden">
        <div className="absolute -top-24 -left-24 size-72 rounded-full bg-primary/10 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 size-72 rounded-full bg-primary/5 blur-3xl pointer-events-none" />
        <div className="relative max-w-sm text-center space-y-4">
          <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-primary/60 shadow-xl shadow-primary/30 ring-1 ring-primary/20">
            <Eye size={26} className="text-primary-foreground" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-semibold text-foreground">
              Preview will appear here
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Describe an app in chat — the agent boots a sandbox and shares the live URL when the dev server is up.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-1.5 pt-1">
            {["Todo app", "Landing page", "Dashboard", "E-commerce"].map((s) => (
              <span key={s} className="px-2.5 py-1 text-[10px] font-medium rounded-full bg-background/80 border border-border/60 text-muted-foreground backdrop-blur-sm">
                {s}
              </span>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <DeviceFrame mode={device}>
        {needsSrcDoc && !srcDoc ? (
          <div className="flex h-full w-full items-center justify-center bg-background px-6 text-center text-sm text-muted-foreground">
            {loadError ? "Preview failed to load. Please run the app again." : "Loading preview…"}
          </div>
        ) : (
          <iframe
            ref={iframeRef}
            src={needsSrcDoc ? blobUrl ?? undefined : url}
            title="App preview"
            className="w-full h-full border-0 bg-background"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          />
        )}
      </DeviceFrame>
      {/* Top-center: device toggle */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10">
        <DeviceToggle mode={device} onChange={setDevice} />
      </div>
      {/* Floating toolbar — picker + inline edit toggles. */}
      <div className="absolute bottom-3 right-3 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={picker.toggleEdit}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium",
            "shadow-lg backdrop-blur-md transition-all active:scale-95",
            picker.editActive
              ? "bg-amber-500 text-white border-amber-500"
              : "bg-background/85 text-foreground border-border hover:bg-background",
          )}
          title={picker.editActive ? "Double-click any text to edit it" : "Enable inline edit mode"}
        >
          <Pencil size={13} />
          {picker.editActive ? "Editing…" : "Edit"}
        </button>
        <button
          type="button"
          onClick={picker.toggle}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium",
            "shadow-lg backdrop-blur-md transition-all active:scale-95",
            picker.active
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-background/85 text-foreground border-border hover:bg-background",
          )}
          title={picker.active ? "Click an element in the preview…" : "Pick an element to reference in chat"}
        >
          <MousePointerClick size={13} />
          {picker.active ? "Click an element…" : "Select"}
        </button>
      </div>
    </div>
  );
};
