import { Smartphone, Monitor, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProjectFile } from "@/lib/store";
import { Button } from "@/components/ui/button";

// Build a self-contained HTML preview from the project's "App" file.
// This is a simplified preview — it extracts JSX-ish markup and renders a styled mock.
function buildPreviewHtml(files: ProjectFile[]): string {
  const app = files.find((f) => f.path.endsWith("App.tsx") || f.path.endsWith("App.jsx"));
  const pages = files.filter((f) => f.path.includes("/pages/"));
  const components = files.filter((f) => f.path.includes("/components/"));

  const summary = `
    <div style="font-family:Inter,system-ui;background:linear-gradient(180deg,#020617,#0f172a);min-height:100vh;color:#fff;padding:32px;">
      <div style="max-width:900px;margin:0 auto;">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:24px;">
          <div style="width:40px;height:40px;border-radius:10px;background:linear-gradient(135deg,#22d3ee,#a855f7);"></div>
          <div>
            <div style="font-size:20px;font-weight:700;">Live Preview</div>
            <div style="font-size:12px;color:#94a3b8;">Generated app · ${files.length} files</div>
          </div>
        </div>

        ${app ? `
          <div style="background:rgba(15,23,42,0.6);border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:24px;margin-bottom:16px;backdrop-filter:blur(10px);">
            <div style="font-size:11px;color:#22d3ee;text-transform:uppercase;letter-spacing:1px;font-weight:600;margin-bottom:8px;">Entry · App.tsx</div>
            <div style="font-size:14px;color:#cbd5e1;">Your app routes are wired up and ready.</div>
          </div>
        ` : `
          <div style="background:rgba(15,23,42,0.6);border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:48px;text-align:center;color:#64748b;">
            <div style="font-size:48px;margin-bottom:12px;">✨</div>
            <div style="font-weight:600;color:#cbd5e1;margin-bottom:4px;">Preview will appear here</div>
            <div style="font-size:13px;">Generate code with the AI to see your app live.</div>
          </div>
        `}

        ${pages.length > 0 ? `
          <div style="margin-top:16px;">
            <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;font-weight:600;margin-bottom:8px;">Pages</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;">
              ${pages.map((p) => `
                <div style="background:rgba(15,23,42,0.6);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:16px;">
                  <div style="width:32px;height:32px;border-radius:8px;background:linear-gradient(135deg,#a855f7,#ec4899);margin-bottom:8px;"></div>
                  <div style="font-size:13px;font-weight:600;">${p.path.split("/").pop()?.replace(/\.tsx?$/, "")}</div>
                </div>
              `).join("")}
            </div>
          </div>
        ` : ""}

        ${components.length > 0 ? `
          <div style="margin-top:16px;">
            <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;font-weight:600;margin-bottom:8px;">Components</div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;">
              ${components.map((c) => `
                <span style="background:rgba(34,211,238,0.1);border:1px solid rgba(34,211,238,0.3);color:#67e8f9;padding:4px 10px;border-radius:999px;font-size:12px;font-family:monospace;">
                  ${c.path.split("/").pop()?.replace(/\.tsx?$/, "")}
                </span>
              `).join("")}
            </div>
          </div>
        ` : ""}
      </div>
    </div>
  `;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Preview</title><style>body{margin:0;}</style></head><body>${summary}</body></html>`;
}

export const PreviewPanel = ({ files }: { files: ProjectFile[] }) => {
  const [view, setView] = useState<"phone" | "desktop">("phone");
  const [refreshKey, setRefreshKey] = useState(0);
  const html = useMemo(() => buildPreviewHtml(files), [files]);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (iframeRef.current) iframeRef.current.srcdoc = html;
  }, [html, refreshKey]);

  return (
    <div className="h-full flex flex-col bg-card/30">
      <div className="flex items-center justify-between px-4 py-2 border-b border-border/50">
        <div className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">Preview</div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setView("phone")}
            className={`p-1.5 rounded ${view === "phone" ? "bg-primary/20 text-primary" : "text-muted-foreground hover:text-foreground"}`}
          >
            <Smartphone size={14} />
          </button>
          <button
            onClick={() => setView("desktop")}
            className={`p-1.5 rounded ${view === "desktop" ? "bg-primary/20 text-primary" : "text-muted-foreground hover:text-foreground"}`}
          >
            <Monitor size={14} />
          </button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setRefreshKey((k) => k + 1)}>
            <RefreshCw size={12} />
          </Button>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-4 overflow-auto">
        {view === "phone" ? (
          <div className="relative">
            <div className="absolute inset-0 bg-gradient-hero opacity-20 blur-2xl" />
            <div className="relative w-[320px] h-[640px] bg-neutral-900 rounded-[40px] p-3 shadow-elegant border border-border">
              <div className="absolute top-3 left-1/2 -translate-x-1/2 w-24 h-5 bg-black rounded-b-2xl z-10" />
              <iframe
                ref={iframeRef}
                title="preview"
                className="w-full h-full rounded-[28px] bg-background"
                sandbox="allow-scripts"
              />
            </div>
          </div>
        ) : (
          <div className="w-full h-full max-w-4xl">
            <iframe
              ref={iframeRef}
              title="preview"
              className="w-full h-full rounded-xl bg-background border border-border"
              sandbox="allow-scripts"
            />
          </div>
        )}
      </div>
    </div>
  );
};
