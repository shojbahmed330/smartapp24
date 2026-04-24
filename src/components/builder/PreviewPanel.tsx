import { forwardRef, useEffect, useMemo, useRef, useState, useCallback } from "react";
import { RefreshCw, Smartphone, Monitor, ExternalLink, Terminal, Share2, Check, AlertTriangle, Loader2, Eye, X, RotateCw, Sun, Moon, Tablet } from "lucide-react";
import { toast } from "sonner";
import {
  SandpackProvider,
  SandpackPreview,
  SandpackLayout,
  useSandpack,
} from "@codesandbox/sandpack-react";
import { haptic } from "@/lib/haptics";
import type { ProjectFile } from "@/lib/store";
import { runVisualReview, type VisualIssue } from "@/lib/visualReview";
import { DeviceFrame, DEVICE_SPECS, type DeviceId, type Orientation, type ColorScheme } from "./DeviceFrame";

// Simplified Sandpack-powered preview. Sandpack handles the bundler,
// JSX/TS transform, module resolution, and runtime — so we don't have to
// keep patching a hand-rolled Babel runtime.

const DEFAULT_APP = `export default function App() {
  return (
    <div style={{minHeight:'100vh',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',padding:24,background:'linear-gradient(180deg,#1a0a18,#0a0510)',color:'#fff',textAlign:'center',fontFamily:'-apple-system,sans-serif'}}>
      <div style={{fontSize:48,marginBottom:16}}>📱</div>
      <h1 style={{margin:0,fontSize:20}}>Ready to build</h1>
      <p style={{opacity:0.6,fontSize:13,marginTop:8}}>Generate an app from chat to see it live.</p>
    </div>
  );
}`;

const TAILWIND_INDEX_HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
    <script src="https://cdn.tailwindcss.com"></script>
    <style>
      *,*::before,*::after{box-sizing:border-box}
      html,body,#root{width:100%;height:100%;min-height:100%;margin:0;padding:0}
      body{font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display','Segoe UI',Roboto,sans-serif;background:#000;color:#fff;-webkit-font-smoothing:antialiased;overflow:hidden}
      #root{display:flex;flex-direction:column;overflow:hidden}
    </style>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

const PREVIEW_RESET_CSS = `
*,*::before,*::after{box-sizing:border-box}
html,body,#root{width:100%;height:100%;min-height:100%;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display','Segoe UI',Roboto,sans-serif;background:#000;color:#fff;-webkit-font-smoothing:antialiased;overflow:hidden}
#root{display:flex;flex-direction:column;overflow:hidden}
#preview-viewport{
  position:relative;
  width:100%;
  height:100%;
  min-height:100%;
  display:flex;
  flex-direction:column;
  overflow:hidden;
  background:#000;
  padding-top:env(safe-area-inset-top, 24px);
  padding-bottom:env(safe-area-inset-bottom, 8px);
}
#preview-viewport > *{
  flex:1 1 auto !important;
  width:100% !important;
  min-height:0 !important;
  height:100% !important;
  display:flex;
  flex-direction:column;
}
/* Neutralize fixed viewport units inside the phone frame so apps fit the
   actual preview height instead of the desktop window height. */
#preview-viewport .h-screen{height:100% !important}
#preview-viewport .min-h-screen{min-height:100% !important}
#preview-viewport .w-screen{width:100% !important}
button,input,textarea,select{font:inherit}
`;

const BROWSER_PREVIEW_HTML = `<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
    <script src="https://cdn.tailwindcss.com"></script>
    <style>${PREVIEW_RESET_CSS}</style>
  </head>
  <body>
    <div id="preview-viewport">
      <iframe
        title="Live app preview"
        src="about:blank"
        style="width:100%;height:100%;border:0;background:#000;display:block;"
      ></iframe>
    </div>
  </body>
</html>`;

const ENTRY_INDEX = `import React from "react";
import { createRoot } from "react-dom/client";
import App from "./src/App";
import "./src/preview-reset.css";

const ensureTailwind = () =>
  new Promise<void>((resolve) => {
    if ((window as any).tailwind) {
      resolve();
      return;
    }
    const existing = document.querySelector('script[src="https://cdn.tailwindcss.com"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => resolve(), { once: true });
      setTimeout(() => resolve(), 1200);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://cdn.tailwindcss.com";
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.appendChild(script);
    setTimeout(() => resolve(), 1200);
  });

const container = document.getElementById("root");
if (container) {
  ensureTailwind().finally(() => {
    createRoot(container).render(
      <div id="preview-viewport">
        <App />
      </div>
    );
  });
}
`;

type View = "phone" | "desktop";

function normalizePath(path: string): string {
  let next = path.startsWith("/") ? path : `/${path}`;
  if (!next.startsWith("/src/") && !next.startsWith("/public/") && next !== "/index.html") {
    next = `/src${next}`;
  }
  return next.replace(/\/+/g, "/");
}

function buildSandpackFiles(files: ProjectFile[]): Record<string, { code: string }> {
  const map: Record<string, { code: string }> = {};
  for (const file of files) {
    map[normalizePath(file.path)] = { code: file.content };
  }
  // Always provide a working App if the AI hasn't written one yet.
  if (!map["/src/App.tsx"] && !map["/src/App.jsx"] && !map["/src/App.ts"] && !map["/src/App.js"]) {
    map["/src/App.tsx"] = { code: DEFAULT_APP };
  }
  // Sandpack's react-ts template uses a root entry file, not /src/index.tsx.
  map["/index.tsx"] = { code: ENTRY_INDEX };
  map["/src/preview-reset.css"] = { code: PREVIEW_RESET_CSS };
  // Inject Tailwind CDN via a custom index.html so generated apps using
  // Tailwind classes look right out-of-the-box.
  map["/public/index.html"] = { code: TAILWIND_INDEX_HTML };
  return map;
}

// Bridge component — listens to Sandpack errors + startup status and forwards
// them to the Builder's auto-heal pipeline via `preview-error` window events.
const SandpackErrorBridge = forwardRef<
  HTMLDivElement,
  {
    onError: (msg: string) => void;
    onReady: () => void;
    onStartupTimeout: () => void;
    startupTimeoutMs?: number;
  }
>(({ onError, onReady, onStartupTimeout, startupTimeoutMs = 20000 }, _ref) => {
  const { sandpack } = useSandpack();
  const lastSentRef = useRef<string>("");
  const readyFiredRef = useRef(false);
  const status = (sandpack as any).status;

  useEffect(() => {
    if (!readyFiredRef.current && (status === "running" || status === "idle")) {
      readyFiredRef.current = true;
      onReady();
    }
  }, [status, onReady]);

  useEffect(() => {
    readyFiredRef.current = false;
    const t = window.setTimeout(() => {
      if (!readyFiredRef.current) onStartupTimeout();
    }, startupTimeoutMs);
    return () => window.clearTimeout(t);
  }, [onStartupTimeout, startupTimeoutMs]);

  useEffect(() => {
    const error = sandpack.error;
    if (!error) return;
    const message = error.message || "Unknown preview error";
    const path = (error as any).path || "";
    const line = (error as any).line ?? "";
    const column = (error as any).column ?? "";
    const stack = `${message}\n  at ${path}${line ? `:${line}` : ""}${column ? `:${column}` : ""}`;
    const key = `${message}|${path}|${line}`;
    if (key === lastSentRef.current) return;
    lastSentRef.current = key;
    onError(stack);
    window.dispatchEvent(
      new CustomEvent("preview-error", {
        detail: { message, stack, componentStack: "" },
      }),
    );
  }, [sandpack.error, onError]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data: any = e?.data;
      if (!data || typeof data !== "object") return;
      const isErr =
        data.type === "action" && (data.action === "show-error" || data.action === "notification" && data.notificationType === "error");
      const payload = data.payload || data;
      const message: string = payload?.message || payload?.title || data?.message || "";
      if (!isErr && !(message && /error|read-only|is not defined|unexpected token|cannot find/i.test(message))) return;
      const path: string = payload?.path || "";
      const line = payload?.line ?? "";
      const stack = `${message}\n  at ${path}${line ? `:${line}` : ""}`;
      const key = `${message}|${path}|${line}`;
      if (!message || key === lastSentRef.current) return;
      lastSentRef.current = key;
      onError(stack);
      window.dispatchEvent(
        new CustomEvent("preview-error", {
          detail: { message, stack, componentStack: "" },
        }),
      );
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onError]);

  return null;
});
SandpackErrorBridge.displayName = "SandpackErrorBridge";

const MAX_AUTO_RETRIES = 2;

export const PreviewPanel = ({ files, appDescription }: { files: ProjectFile[]; appDescription?: string }) => {
  const [device, setDevice] = useState<DeviceId>("iphone15");
  const [orientation, setOrientation] = useState<Orientation>("portrait");
  const [scheme, setScheme] = useState<ColorScheme>("dark");
  const [reloadKey, setReloadKey] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showConsole, setShowConsole] = useState(false);
  const [shared, setShared] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [startupFailed, setStartupFailed] = useState(false);
  const [autoRetries, setAutoRetries] = useState(0);
  const [visualLoading, setVisualLoading] = useState(false);
  const [visualIssues, setVisualIssues] = useState<VisualIssue[] | null>(null);
  const [visualSummary, setVisualSummary] = useState<string>("");
  const [showVisual, setShowVisual] = useState(false);
  const previewWrapRef = useRef<HTMLDivElement>(null);

  const sandpackFiles = useMemo(() => buildSandpackFiles(files), [files]);

  // Reset transient state when files change or user manually reloads.
  useEffect(() => {
    setErrorMsg(null);
    setIsReady(false);
    setStartupFailed(false);
  }, [files, reloadKey]);

  useEffect(() => {
    if (errorMsg) setShowConsole(true);
  }, [errorMsg]);

  const handleReady = useCallback(() => {
    setIsReady(true);
    setStartupFailed(false);
    setAutoRetries(0);
  }, []);

  const handleStartupTimeout = useCallback(() => {
    if (autoRetries < MAX_AUTO_RETRIES) {
      setAutoRetries((n) => n + 1);
      setReloadKey((v) => v + 1); // silent retry
    } else {
      setStartupFailed(true);
    }
  }, [autoRetries]);

  const handleManualReload = useCallback(() => {
    haptic("light");
    setAutoRetries(0);
    setStartupFailed(false);
    setReloadKey((v) => v + 1);
  }, []);

  // Share — copy a snapshot of /src/App.tsx since Sandpack runs in its own iframe.
  const handleShare = async () => {
    haptic("medium");
    try {
      const appFile = files.find((f) => /App\.(tsx|jsx|ts|js)$/.test(f.path));
      const code = appFile?.content ?? DEFAULT_APP;
      await navigator.clipboard.writeText(code);
      toast.success("App.tsx copied to clipboard", {
        description: "Paste it into any sandbox to share your work.",
      });
      setShared(true);
      setTimeout(() => setShared(false), 2000);
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      toast.error("Couldn't copy preview", { description: err?.message });
    }
  };

  const handleVisualReview = useCallback(async () => {
    if (!previewWrapRef.current) return;
    if (!isReady) {
      toast.info("Wait for the preview to finish loading first.");
      return;
    }
    haptic("medium");
    setVisualLoading(true);
    setShowVisual(true);
    try {
      const result = await runVisualReview({
        element: previewWrapRef.current,
        appDescription,
        filePaths: files.map((f) => f.path),
      });
      if (result.error) {
        toast.error("Visual review failed", { description: result.error });
        setVisualIssues([]);
        setVisualSummary(result.error);
      } else {
        setVisualIssues(result.issues);
        setVisualSummary(result.summary);
        if (result.issues.length === 0) {
          toast.success("No visual issues detected");
        } else {
          toast.warning(`${result.issues.length} visual issue${result.issues.length === 1 ? "" : "s"} found`);
        }
      }
    } catch (err: any) {
      toast.error("Visual review failed", { description: err?.message });
      setVisualIssues([]);
    } finally {
      setVisualLoading(false);
    }
  }, [isReady, appDescription, files]);

  const sandpackKey = `${reloadKey}-${files.length}`;

  const previewArea = (
    <SandpackProvider
      key={sandpackKey}
      template="react-ts"
      files={sandpackFiles}
      customSetup={{
        dependencies: {
          "react": "^18.3.1",
          "react-dom": "^18.3.1",
          "lucide-react": "^0.462.0",
          "framer-motion": "^11.18.2",
        },
      }}
      options={{
        recompileMode: "delayed",
        recompileDelay: 400,
        classes: {
          "sp-wrapper": "!h-full !w-full !min-h-full",
          "sp-layout": "!h-full !w-full !min-h-full !border-0",
          "sp-preview": "!h-full !w-full !min-h-full",
          "sp-preview-container": "!h-full !w-full !min-h-full !bg-black",
          "sp-preview-iframe": "!h-full !w-full !min-h-full !bg-black",
        },
      }}
    >
      <SandpackErrorBridge
        onError={setErrorMsg}
        onReady={handleReady}
        onStartupTimeout={handleStartupTimeout}
      />
      <SandpackLayout style={{ height: "100%", minHeight: "100%", width: "100%", border: 0, borderRadius: 0 }}>
        <SandpackPreview
          showOpenInCodeSandbox={false}
          showRefreshButton={false}
          showRestartButton={false}
          showNavigator={false}
          showSandpackErrorOverlay={false}
          style={{ height: "100%", minHeight: "100%", width: "100%", border: 0, display: "flex" }}
        />
      </SandpackLayout>

      {/* Loading overlay — shown until Sandpack reports ready */}
      {!isReady && !startupFailed && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/85 backdrop-blur-sm pointer-events-none">
          <Loader2 className="h-6 w-6 animate-spin text-primary mb-3" />
          <div className="text-xs font-mono text-[hsl(var(--foreground-muted))]">
            Starting live preview…
          </div>
          {autoRetries > 0 && (
            <div className="text-[10px] font-mono text-[hsl(var(--foreground-subtle))] mt-1">
              Retry {autoRetries}/{MAX_AUTO_RETRIES}
            </div>
          )}
        </div>
      )}

      {/* Startup failure overlay — replaces "Sorry, we ran into an issue" */}
      {startupFailed && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/90 backdrop-blur-sm p-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/15">
            <AlertTriangle className="h-6 w-6 text-destructive" />
          </div>
          <div>
            <div className="text-sm font-semibold text-foreground">Preview couldn't start</div>
            <div className="text-xs text-[hsl(var(--foreground-muted))] mt-1 max-w-xs">
              The sandbox bundler timed out. This usually clears after a reload — slow network, blocked CDN, or low memory can cause it.
            </div>
          </div>
          <div className="flex gap-2">
            <button
              onClick={handleManualReload}
              className="px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors flex items-center gap-1.5"
            >
              <RefreshCw className="h-3 w-3" />
              Reload preview
            </button>
            <button
              onClick={() => setStartupFailed(false)}
              className="px-3 py-1.5 rounded-md border border-[hsl(0_0%_100%/0.1)] text-xs font-medium text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.04)] transition-colors"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </SandpackProvider>
  );

  return (
    <div className="flex h-full flex-col bg-[hsl(var(--bg-subtle))]">
      <div className="flex items-center justify-between border-b border-[hsl(0_0%_100%/0.06)] px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full bg-success animate-pulse-soft" aria-hidden />
          <span className="text-[10px] font-mono uppercase tracking-wider text-[hsl(var(--foreground-subtle))]">
            Live Preview
          </span>
        </div>

        <div className="flex items-center gap-1">
          {/* Device picker — iPhone / Pixel / iPad / Desktop */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.06)]">
            {(["iphone15", "pixel", "ipad", "desktop"] as DeviceId[]).map((id) => {
              const Icon = id === "desktop" ? Monitor : id === "ipad" ? Tablet : Smartphone;
              return (
                <button
                  key={id}
                  onClick={() => { haptic("light"); setDevice(id); }}
                  title={DEVICE_SPECS[id].label}
                  aria-label={DEVICE_SPECS[id].label}
                  className={`p-1.5 rounded transition-colors duration-150 ${
                    device === id
                      ? "bg-[hsl(var(--bg-elevated))] text-foreground shadow-xs"
                      : "text-[hsl(var(--foreground-muted))] hover:text-foreground"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>

          {/* Rotate (mobile devices only) */}
          {device !== "desktop" && (
            <button
              onClick={() => { haptic("light"); setOrientation((o) => o === "portrait" ? "landscape" : "portrait"); }}
              title={`Rotate (${orientation})`}
              aria-label="Rotate"
              className="p-1.5 rounded text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] transition-colors"
            >
              <RotateCw className={`h-3.5 w-3.5 transition-transform duration-300 ${orientation === "landscape" ? "rotate-90" : ""}`} />
            </button>
          )}

          {/* Light/Dark scheme toggle for the preview backdrop */}
          <button
            onClick={() => { haptic("light"); setScheme((s) => s === "dark" ? "light" : "dark"); }}
            title={`Preview theme: ${scheme}`}
            aria-label="Toggle preview theme"
            className="p-1.5 rounded text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] transition-colors"
          >
            {scheme === "dark" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          </button>

          <div className="w-px h-5 bg-[hsl(0_0%_100%/0.06)] mx-0.5" />

          <button
            onClick={() => setReloadKey((v) => v + 1)}
            title="Reload preview"
            aria-label="Reload preview"
            className="p-1.5 rounded text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => {
              toast.info("Open-in-tab not supported with the new sandboxed preview yet — use Share to copy the source.");
            }}
            title="Open in new tab (use Share for now)"
            aria-label="Open in new tab"
            className="p-1.5 rounded text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={handleShare}
            title="Copy App.tsx source"
            aria-label="Share preview"
            className={`p-1.5 rounded transition-colors ${
              shared
                ? "bg-success/15 text-success"
                : "text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)]"
            }`}
          >
            {shared ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={handleVisualReview}
            disabled={visualLoading}
            title="Run AI visual review"
            aria-label="Run visual review"
            className={`p-1.5 rounded transition-colors ${
              showVisual
                ? "bg-primary/15 text-primary"
                : "text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)]"
            } disabled:opacity-50`}
          >
            {visualLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={() => setShowConsole((v) => !v)}
            title="Toggle console"
            aria-label="Toggle console"
            className={`p-1.5 rounded transition-colors ${
              showConsole
                ? "bg-primary/15 text-primary"
                : "text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)]"
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div ref={previewWrapRef} className="flex flex-1 items-center justify-center overflow-auto bg-gradient-to-br from-background via-background to-[hsl(var(--bg-subtle))] p-6 relative">
        {view === "phone" ? (
          <div
            className="relative"
            style={{
              width: 320,
              height: 680,
              borderRadius: 40,
              padding: 10,
              background: "linear-gradient(135deg,#1a1a1a,#0a0a0a)",
              boxShadow:
                "0 25px 60px -15px hsl(var(--primary) / 0.35), 0 0 0 1.5px hsl(0 0% 100% / 0.06), inset 0 0 0 1px rgba(255,255,255,0.04)",
            }}
          >
            <div className="relative h-full w-full overflow-hidden rounded-[32px] bg-black" style={{ boxShadow: "inset 0 0 0 1.5px #000" }}>
              <div
                className="absolute left-1/2 top-1.5 z-50 -translate-x-1/2 rounded-full bg-black"
                style={{ width: 80, height: 22, pointerEvents: "none" }}
              />
              {previewArea}
              <div
                className="absolute bottom-1 left-1/2 z-50 -translate-x-1/2 rounded-full bg-white/70"
                style={{ width: 90, height: 3, pointerEvents: "none" }}
              />
            </div>
          </div>
        ) : (
          <div className="relative h-full w-full max-w-5xl overflow-hidden rounded-lg border border-[hsl(0_0%_100%/0.08)] shadow-2xl">
            {previewArea}
          </div>
        )}
      </div>

      {showConsole && errorMsg && (
        <div className="border-t border-destructive/30 bg-destructive/5 px-4 py-2 text-xs font-mono text-destructive max-h-32 overflow-auto animate-fade-in">
          <div className="font-semibold mb-1">Runtime error</div>
          <pre className="whitespace-pre-wrap break-all opacity-80">{errorMsg}</pre>
        </div>
      )}

      {showVisual && (visualLoading || visualIssues !== null) && (
        <div className="border-t border-[hsl(0_0%_100%/0.08)] bg-[hsl(var(--bg-muted))] max-h-48 overflow-auto animate-fade-in">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-[hsl(0_0%_100%/0.06)] sticky top-0 bg-[hsl(var(--bg-muted))]">
            <div className="flex items-center gap-2">
              <Eye className="h-3 w-3 text-primary" />
              <span className="text-[10px] font-mono uppercase tracking-wider text-[hsl(var(--foreground-subtle))]">
                Visual Review
              </span>
              {visualIssues && (
                <span className="text-[10px] font-mono text-[hsl(var(--foreground-muted))]">
                  {visualIssues.length} issue{visualIssues.length === 1 ? "" : "s"}
                </span>
              )}
            </div>
            <button
              onClick={() => setShowVisual(false)}
              className="p-0.5 rounded text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)]"
              aria-label="Close visual review"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <div className="px-3 py-2 space-y-2">
            {visualLoading && (
              <div className="flex items-center gap-2 text-xs text-[hsl(var(--foreground-muted))]">
                <Loader2 className="h-3 w-3 animate-spin" />
                Capturing & analyzing preview…
              </div>
            )}
            {!visualLoading && visualSummary && (
              <div className="text-xs text-[hsl(var(--foreground-muted))] italic">{visualSummary}</div>
            )}
            {!visualLoading && visualIssues && visualIssues.length > 0 && (
              <ul className="space-y-1.5">
                {visualIssues.map((issue, i) => (
                  <li
                    key={i}
                    className={`text-xs rounded-md px-2 py-1.5 border ${
                      issue.severity === "error"
                        ? "border-destructive/30 bg-destructive/5 text-destructive"
                        : "border-warning/30 bg-warning/5 text-warning"
                    }`}
                  >
                    <div className="font-semibold">{issue.message}</div>
                    {issue.suggestion && (
                      <div className="opacity-80 mt-0.5">→ {issue.suggestion}</div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
};