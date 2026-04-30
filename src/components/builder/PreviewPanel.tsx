import { forwardRef, useEffect, useMemo, useRef, useState, useCallback } from "react";
import { RefreshCw, Smartphone, Monitor, ExternalLink, Terminal, Share2, Check, AlertTriangle, Loader2, Eye, X, RotateCw, Sun, Moon, Tablet, Wand2 } from "lucide-react";
import { toast } from "sonner";
import {
  SandpackProvider,
  SandpackPreview,
  SandpackLayout,
  useSandpack,
} from "@codesandbox/sandpack-react";
import { haptic } from "@/lib/haptics";
import type { ProjectFile } from "@/lib/store";
import { supabase } from "@/integrations/supabase/client";
import {
  runVisualReview,
  registerPreviewElement,
  setPreviewReady,
  recordPreviewConsoleError,
  type VisualIssue,
} from "@/lib/visualReview";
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

const VITE_INDEX_HTML = `<!DOCTYPE html>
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
    <script type="module" src="/index.tsx"></script>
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

const stringifyError = (value: unknown) => {
  if (value instanceof Error) return { message: value.message, stack: value.stack || "" };
  if (typeof value === "string") return { message: value, stack: "" };
  try { return { message: JSON.stringify(value), stack: "" }; }
  catch { return { message: String(value), stack: "" }; }
};

const reportPreviewError = (kind: string, value: unknown, extra: Record<string, unknown> = {}) => {
  const normalized = stringifyError(value);
  window.parent?.postMessage({
    type: "lovable-preview-error",
    kind,
    message: normalized.message || "Unknown preview error",
    stack: normalized.stack || "",
    ...extra,
  }, "*");
};

const isReactDevWarning = (text: string) =>
  /^\\s*Warning:/i.test(text) ||
  /Function components cannot be given refs|ref[^a-z]+is not a prop|React does not recognize/i.test(text);

const isFatalConsoleError = (args: unknown[], text: string) => {
  if (isReactDevWarning(text)) return false;
  if (args.some((arg) => arg instanceof Error)) return true;
  return /\\b(TypeError|ReferenceError|SyntaxError|RangeError|Failed to resolve|Cannot find module|is not defined|Cannot read properties|Invalid hook call|Hydration failed)\\b/i.test(text);
};

window.addEventListener("error", (event) => {
  reportPreviewError("runtime", event.error || event.message, {
    filename: event.filename,
    line: event.lineno,
    column: event.colno,
  });
});

window.addEventListener("unhandledrejection", (event) => {
  reportPreviewError("unhandledrejection", event.reason);
});

const originalConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  const text = args.map((arg) => stringifyError(arg).message).filter(Boolean).join(" ");
  if (isFatalConsoleError(args, text)) {
    reportPreviewError("console", text);
  }
  originalConsoleError(...args);
};

class PreviewErrorBoundary extends React.Component<React.PropsWithChildren, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    reportPreviewError("react", error, { componentStack: info.componentStack || "" });
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{minHeight:'100%',display:'flex',alignItems:'center',justifyContent:'center',padding:24,background:'#050505',color:'#fff',fontFamily:'ui-monospace, SFMono-Regular, Menlo, monospace',textAlign:'center'}}>
          <div style={{maxWidth:520}}>
            <div style={{fontSize:13,fontWeight:700,marginBottom:8,color:'#ff6b6b'}}>Preview code crashed</div>
            <div style={{fontSize:11,opacity:.72,wordBreak:'break-word'}}>{this.state.error.message}</div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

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
        <PreviewErrorBoundary>
          <App />
        </PreviewErrorBoundary>
      </div>
    );
  });
}
`;

type View = "phone" | "desktop";

function normalizePath(path: string): string {
  let next = path.startsWith("/") ? path : `/${path}`;
  const rootFiles = new Set([
    "/package.json",
    "/package-lock.json",
    "/pnpm-lock.yaml",
    "/yarn.lock",
    "/bun.lockb",
    "/index.html",
    "/vite.config.ts",
    "/vite.config.js",
    "/tailwind.config.ts",
    "/tailwind.config.js",
    "/postcss.config.js",
    "/tsconfig.json",
    "/.env",
  ]);
  if (!next.startsWith("/src/") && !next.startsWith("/public/") && !rootFiles.has(next)) {
    next = `/src${next}`;
  }
  return next.replace(/\/+/g, "/");
}

function extractPackageDependencies(files: Record<string, { code: string }>): Record<string, string> {
  const raw = files["/package.json"]?.code;
  if (!raw) return {};
  try {
    const pkg = JSON.parse(raw);
    const deps = {
      ...(pkg.dependencies && typeof pkg.dependencies === "object" ? pkg.dependencies : {}),
      ...(pkg.devDependencies && typeof pkg.devDependencies === "object" ? pkg.devDependencies : {}),
    };
    return {
      ...Object.fromEntries(Object.entries(deps).filter((entry): entry is [string, string] => typeof entry[1] === "string")),
    };
  } catch {
    return {};
  }
}

const OPTIONAL_PREVIEW_DEPENDENCIES: Record<string, string> = {
  "react-router-dom": "^6.26.2",
  "lucide-react": "^0.462.0",
  "framer-motion": "^11.18.2",
  "@supabase/supabase-js": "^2.45.0",
  "sonner": "^1.5.0",
  "clsx": "^2.1.1",
  "tailwind-merge": "^2.5.2",
  "zod": "^3.23.8",
  "recharts": "^2.15.4",
  "date-fns": "^3.6.0",
  "@tanstack/react-query": "^5.83.0",
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function inferPreviewDependencies(files: Record<string, { code: string }>): Record<string, string> {
  const source = Object.entries(files)
    .filter(([path]) => /\.(tsx?|jsx?)$/.test(path))
    .map(([, file]) => file.code)
    .join("\n");
  const deps: Record<string, string> = {
    react: "^18.3.1",
    "react-dom": "^18.3.1",
  };
  for (const [pkg, version] of Object.entries(OPTIONAL_PREVIEW_DEPENDENCIES)) {
    const p = escapeRegExp(pkg);
    const imported = new RegExp(
      `(?:from\\s+["']${p}(?:/[^"']*)?["']|import\\s*\\(["']${p}(?:/[^"']*)?["']\\)|require\\s*\\(["']${p}(?:/[^"']*)?["']\\))`,
    ).test(source);
    if (imported) deps[pkg] = version;
  }
  return deps;
}

type SupabaseCreds = { api_url: string | null; anon_key: string | null } | null;

function buildSandpackFiles(
  files: ProjectFile[],
  creds: SupabaseCreds,
): Record<string, { code: string }> {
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
  // Vite template avoids CRA/react-error-overlay crashes in Sandpack such as
  // `"message" is read-only`, while still injecting Tailwind for generated apps.
  map["/index.html"] = { code: VITE_INDEX_HTML };

  // ── Supabase env injection ────────────────────────────────────────────
  // If the user's project is linked, inject the credentials so generated
  // code that references `import.meta.env.VITE_SUPABASE_*` actually works.
  // We write a `.env` file (Vite reads it during dev) AND a globally-
  // accessible `src/lib/lovable-env.ts` as a safety net.
  const url = creds?.api_url ?? "";
  const key = creds?.anon_key ?? "";
  map["/.env"] = {
    code: `VITE_SUPABASE_URL=${url}\nVITE_SUPABASE_PUBLISHABLE_KEY=${key}\nVITE_SUPABASE_ANON_KEY=${key}\n`,
  };
  // Provide a fallback supabase client at the canonical path the AI agent
  // uses (`src/integrations/supabase/client.ts`) only if the AI hasn't
  // written one yet. Avoids "Failed to resolve import" crashes when the
  // app references `@/integrations/supabase/client` before the agent has
  // generated the file.
  if (
    url &&
    key &&
    !map["/src/integrations/supabase/client.ts"] &&
    !map["/src/integrations/supabase/client.tsx"] &&
    !map["/src/integrations/supabase/client.js"] &&
    !map["/src/lib/supabase.ts"] &&
    !map["/src/lib/supabase.js"]
  ) {
    const fallback = `import { createClient } from "@supabase/supabase-js";\nexport const supabase = createClient(${JSON.stringify(url)}, ${JSON.stringify(key)});\n`;
    map["/src/integrations/supabase/client.ts"] = { code: fallback };
    map["/src/lib/supabase.ts"] = { code: fallback };
  }

  return map;
}

// Bridge component — listens to Sandpack errors + startup status and forwards
// them to the Builder's auto-heal pipeline via `preview-error` window events.
const isReactDevWarningMessage = (text: string) =>
  /(^|["'\s])Warning:/i.test(text) ||
  /Function components cannot be given refs|Check the render method|validateFunctionComponentInDev|ref[^a-z]+is not a prop|React does not recognize/i.test(text);

type SandpackErrorBridgeProps = {
  onError: (msg: string) => void;
  onReady: () => void;
  onStartupTimeout: () => void;
  startupTimeoutMs?: number;
};

const SandpackErrorBridge = forwardRef<HTMLSpanElement, SandpackErrorBridgeProps>(({
  onError,
  onReady,
  onStartupTimeout,
  startupTimeoutMs = 60000,
}, ref) => {
  const { sandpack, listen } = useSandpack();
  const lastSentRef = useRef<string>("");
  const readyFiredRef = useRef(false);
  const erroredRef = useRef(false);
  const status = (sandpack as any).status;

  // Real readiness = Sandpack's iframe sent a "done" / "success" postMessage.
  // We CANNOT read iframe.contentDocument because Sandpack hosts the preview
  // on a different origin (csb.app), so DOM polling silently fails forever
  // and triggers a false "bundler timed out" overlay on top of a working app.
  // The `listen()` API is the official channel and is cross-origin safe.
  useEffect(() => {
    if (readyFiredRef.current) return;
    erroredRef.current = false;
    const unsub = listen((msg: any) => {
      if (readyFiredRef.current || erroredRef.current) return;
      if (sandpack.error) return;
      // Sandpack emits "done" after compilation. Do NOT use `status === running`
      // as readiness: Sandpack sets that while dependencies are still
      // downloading/building, which exposed the black terminal underneath.
      if (msg?.type === "done" && !msg?.compilatonError) {
        readyFiredRef.current = true;
        onReady();
      }
    });
    return () => { try { unsub?.(); } catch { /* noop */ } };
  }, [listen, onReady, sandpack.error]);

  // Some Sandpack sessions finish compiling before our listener is attached
  // (or don't emit a `done` message consistently). In that case the iframe is
  // already valid, but our opaque loading overlay stays up forever and looks
  // like a black screen. Treat Sandpack's final status as a safe readiness
  // fallback as long as no compile/runtime error is present.
  useEffect(() => {
    if (readyFiredRef.current || erroredRef.current || sandpack.error) return;
    if (status !== "done") return;
    readyFiredRef.current = true;
    onReady();
  }, [onReady, sandpack.error, status]);

  // Hard startup deadline — only fires if NEITHER ready NOR error happened
  // within `startupTimeoutMs`. Sandpack downloading dependencies on a cold
  // CDN can legitimately take 30-45s, so we use a generous window.
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (readyFiredRef.current || erroredRef.current) return;
      onStartupTimeout();
    }, startupTimeoutMs);
    return () => window.clearTimeout(t);
  }, [onStartupTimeout, startupTimeoutMs, status]);

  useEffect(() => {
    const error = sandpack.error;
    if (!error) {
      // Sandpack cleared the error (e.g. AI heal fixed the file). Reset our
      // dedupe guard so the next "done" message can fire onReady, and so a
      // future identical error is reported again instead of being swallowed.
      if (erroredRef.current) {
        erroredRef.current = false;
        lastSentRef.current = "";
      }
      return;
    }
    const message = error.message || "Unknown preview error";
    if (isReactDevWarningMessage(message)) return;
    erroredRef.current = true;
    readyFiredRef.current = false;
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
      if (data.type === "RESET_BLANK_CHECK") return;
      const isPreviewBridgeError = data.type === "lovable-preview-error";
      const isErr =
        isPreviewBridgeError ||
        data.type === "action" && (data.action === "show-error" || data.action === "notification" && data.notificationType === "error");
      const payload = data.payload || data;
      const message: string = payload?.message || payload?.title || data?.message || "";
      if (isReactDevWarningMessage(message)) return;
      if (!isErr && !(message && /error|read-only|is not defined|unexpected token|cannot find/i.test(message))) return;
      erroredRef.current = true;
      readyFiredRef.current = false;
      const path: string = payload?.path || "";
      const line = payload?.line ?? "";
      const stack = payload?.stack || `${message}\n  at ${path}${line ? `:${line}` : ""}`;
      const key = `${message}|${path}|${line}`;
      if (!message || key === lastSentRef.current) return;
      lastSentRef.current = key;
      recordPreviewConsoleError(`${payload?.kind || "Preview"}: ${message}`);
      onError(stack);
      window.dispatchEvent(
        new CustomEvent("preview-error", {
          detail: { message, stack, componentStack: payload?.componentStack || "" },
        }),
      );
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onError]);

  return <span ref={ref} hidden aria-hidden="true" />;
});
SandpackErrorBridge.displayName = "SandpackErrorBridge";

const MAX_AUTO_RETRIES = 2;

export const PreviewPanel = ({
  files,
  appDescription,
  onAutoFix,
  projectId,
  isBuilding = false,
}: {
  files: ProjectFile[];
  appDescription?: string;
  onAutoFix?: (prompt: string) => void;
  projectId?: string;
  isBuilding?: boolean;
}) => {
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
  const [supabaseCreds, setSupabaseCreds] = useState<SupabaseCreds>(null);
  const previewWrapRef = useRef<HTMLDivElement>(null);
  const readyTimerRef = useRef<number | null>(null);
  const isReadyRef = useRef(false);

  const cancelPendingReady = useCallback(() => {
    if (readyTimerRef.current !== null) {
      window.clearTimeout(readyTimerRef.current);
      readyTimerRef.current = null;
    }
  }, []);

  useEffect(() => cancelPendingReady, [cancelPendingReady]);

  // Fetch the user's linked Supabase credentials so generated apps that use
  // `import.meta.env.VITE_SUPABASE_*` or import `@supabase/supabase-js` work
  // out of the box in the live preview.
  useEffect(() => {
    if (!projectId) { setSupabaseCreds(null); return; }
    let alive = true;
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke(
          "get-project-supabase-creds",
          { body: { project_id: projectId } },
        );
        if (!alive) return;
        if (error || !data?.linked) { setSupabaseCreds(null); return; }
        setSupabaseCreds({ api_url: data.api_url, anon_key: data.anon_key });
      } catch {
        if (alive) setSupabaseCreds(null);
      }
    })();
    return () => { alive = false; };
  }, [projectId]);

  // ─── Mid-build flicker fix ────────────────────────────────────────────
  // While the agent is actively writing files, freeze the Sandpack input to
  // the last "stable" snapshot (the files as they were when the build
  // started). Without this, every partial file write — especially
  // index.css / tailwind.config.ts — hot-reloads into the preview and the
  // user sees the theme flicker between half-written states.
  // The frozen snapshot is released the moment `isBuilding` flips back to
  // false, so the final result appears in one clean swap.
  const frozenFilesRef = useRef<ProjectFile[] | null>(null);
  if (isBuilding && frozenFilesRef.current === null) {
    frozenFilesRef.current = files;
  }
  if (!isBuilding && frozenFilesRef.current !== null) {
    frozenFilesRef.current = null;
  }
  const effectiveFiles = isBuilding && frozenFilesRef.current ? frozenFilesRef.current : files;

  useEffect(() => {
    if (!isBuilding) return;
    cancelPendingReady();
    setStartupFailed(false);
  }, [isBuilding, cancelPendingReady]);

  const sandpackFiles = useMemo(
    () => buildSandpackFiles(effectiveFiles, supabaseCreds),
    [effectiveFiles, supabaseCreds],
  );
  const packageDependencies = useMemo(() => extractPackageDependencies(sandpackFiles), [sandpackFiles]);
  const inferredDependencies = useMemo(() => inferPreviewDependencies(sandpackFiles), [sandpackFiles]);

  // Reset transient state ONLY on manual reload — NOT on every file change.
  // File edits/additions are hot-applied by Sandpack without remounting the
  // dev server, so we must not reset isReady (would flash the loading overlay
  // and Vite boot logs on every keystroke from the agent).
  useEffect(() => {
    cancelPendingReady();
    isReadyRef.current = false;
    setErrorMsg(null);
    setIsReady(false);
    setStartupFailed(false);
  }, [reloadKey, cancelPendingReady]);

  // Register the preview wrapper + readiness with the visual-review module so
  // the auto-polish loop in useBuilderAgent can find the live iframe without
  // prop drilling. Cleanup on unmount.
  useEffect(() => {
    registerPreviewElement(previewWrapRef.current);
    return () => registerPreviewElement(null);
  }, []);
  useEffect(() => {
    setPreviewReady(isReady);
  }, [isReady]);

  // Sync the preview iframe's color scheme so apps using Tailwind `dark:` or
  // `prefers-color-scheme` actually flip when the user toggles the Sun/Moon button.
  useEffect(() => {
    if (!previewWrapRef.current) return;
    const apply = () => {
      try {
        const iframe = previewWrapRef.current?.querySelector("iframe") as HTMLIFrameElement | null;
        const doc = iframe?.contentDocument;
        if (!doc?.documentElement) return false;
        const root = doc.documentElement;
        root.classList.toggle("dark", scheme === "dark");
        root.style.colorScheme = scheme;
        return true;
      } catch {
        // Sandpack previews are commonly cross-origin. Theme syncing is
        // best-effort only and must never crash or blank the builder UI.
        return true;
      }
    };
    if (apply()) return;
    // Iframe may not be ready yet — retry briefly.
    const id = window.setInterval(() => { if (apply()) window.clearInterval(id); }, 200);
    const stop = window.setTimeout(() => window.clearInterval(id), 5000);
    return () => { window.clearInterval(id); window.clearTimeout(stop); };
  }, [scheme, reloadKey, isReady]);

  // Capture runtime errors from inside the preview iframe so the agent can
  // see "did this actually work?" — broken renders, undefined access, failed
  // imports, network failures inside the app. Recorded into a module-level
  // buffer that the auto-polish loop reads after each build.
  useEffect(() => {
    if (!isReady) return;
    const wrap = previewWrapRef.current;
    if (!wrap) return;
    const iframe = wrap.querySelector("iframe") as HTMLIFrameElement | null;
    const win = iframe?.contentWindow;
    if (!win) return;

    const onError = (ev: ErrorEvent) => {
      const msg = ev.message || (ev.error && String(ev.error)) || "Unknown runtime error";
      const where = ev.filename ? ` (${ev.filename}:${ev.lineno || 0})` : "";
      recordPreviewConsoleError(`Runtime: ${msg}${where}`);
    };
    const onRejection = (ev: PromiseRejectionEvent) => {
      const reason = ev.reason instanceof Error ? ev.reason.message : String(ev.reason);
      recordPreviewConsoleError(`UnhandledRejection: ${reason}`);
    };
    // Wrap console.error inside the iframe.
    let originalConsoleError: typeof console.error | null = null;
    try {
      const c = (win as any).console;
      if (c && typeof c.error === "function") {
        originalConsoleError = c.error.bind(c);
        c.error = (...args: unknown[]) => {
          try {
            const text = args
              .map((a) => (a instanceof Error ? a.message : typeof a === "string" ? a : JSON.stringify(a)))
              .join(" ")
              .slice(0, 500);
            recordPreviewConsoleError(`Console: ${text}`);
          } catch { /* swallow */ }
          originalConsoleError?.(...args);
        };
      }
    } catch { /* cross-origin or detached */ }

    try {
      win.addEventListener("error", onError);
      win.addEventListener("unhandledrejection", onRejection);
    } catch { /* cross-origin */ }

    return () => {
      try {
        win.removeEventListener("error", onError);
        win.removeEventListener("unhandledrejection", onRejection);
        if (originalConsoleError) {
          (win as any).console.error = originalConsoleError;
        }
      } catch { /* ignore */ }
    };
  }, [isReady, reloadKey]);

  useEffect(() => {
    if (errorMsg) setShowConsole(true);
  }, [errorMsg]);

  // handleReady is only called once SandpackErrorBridge has confirmed the
  // preview iframe's #root has actually painted real content. Any older
  // pending ready timer is cancelled first so errors cannot re-open a broken
  // terminal/black preview state.
  const handleReady = useCallback(() => {
    cancelPendingReady();
    isReadyRef.current = true;
    setStartupFailed(false);
    setAutoRetries(0);
    setErrorMsg(null);
    setIsReady(true);
  }, [cancelPendingReady]);

  const handleStartupTimeout = useCallback(() => {
    if (isReadyRef.current) return;
    if (autoRetries < MAX_AUTO_RETRIES) {
      setAutoRetries((n) => n + 1);
      setReloadKey((v) => v + 1); // silent retry
    } else {
      setStartupFailed(true);
    }
  }, [autoRetries]);

  const handleManualReload = useCallback(() => {
    haptic("light");
    isReadyRef.current = false;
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

  // Key only on manual reload — NOT on file count. Adding/removing a file
  // should hot-update inside the same Sandpack instance, not restart the
  // entire Vite dev server (which is what causes the "VITE v4.2.0 ready in…"
  // terminal output to flash on every agent edit).
  const sandpackKey = `sp-${reloadKey}`;

  const previewArea = (
    <SandpackProvider
      key={sandpackKey}
      template="vite-react-ts"
      files={sandpackFiles}
      customSetup={{
        dependencies: {
          ...inferredDependencies,
          ...packageDependencies,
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
        onError={(msg) => {
          cancelPendingReady();
            isReadyRef.current = false;
          setErrorMsg(msg);
          setIsReady(false);
        }}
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

      {/* Loading overlay — fully opaque so the nodebox terminal output
          ("[3/3] Running vite", "press h to show help", any boot-time Vite
          plugin errors) is never visible to the user. Stays up until the
          app iframe has actually painted. If a code error is detected we
          swap to a visible error overlay (instead of staying black forever)
          so the user knows auto-heal is working on it. */}
      {!isReady && !startupFailed && !errorMsg && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black">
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

      {/* Code-error overlay — shown when Sandpack/Vite reports a compile or
          runtime error. The auto-heal pipeline (useBuilderHeal) has already
          received the matching `preview-error` event and is fixing it. */}
      {!isReady && !startupFailed && errorMsg && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/95 backdrop-blur-sm p-6 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-destructive/15">
            <AlertTriangle className="h-5 w-5 text-destructive" />
          </div>
          <div className="max-w-md">
            <div className="text-sm font-semibold text-foreground">Code error in preview</div>
            <div className="mt-1 text-[11px] font-mono text-[hsl(var(--foreground-muted))] line-clamp-3 break-words">
              {errorMsg.split("\n")[0].slice(0, 220)}
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-primary">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>Auto-fixing… the AI agent is working on it.</span>
          </div>
          <button
            onClick={handleManualReload}
            className="mt-1 px-2.5 py-1 rounded-md border border-[hsl(0_0%_100%/0.1)] text-[11px] font-medium text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.04)] transition-colors flex items-center gap-1.5"
          >
            <RefreshCw className="h-3 w-3" />
            Reload
          </button>
        </div>
      )}

      {/* Subtle "Building…" badge — shown while the agent is actively writing
          files. Indicates the preview is intentionally frozen so partial
          theme/CSS writes don't flicker the UI. */}
      {isBuilding && isReady && !startupFailed && (
        <div className="pointer-events-none absolute bottom-3 right-3 z-30 flex items-center gap-2 rounded-full border border-primary/30 bg-black/70 px-3 py-1.5 text-[11px] font-medium text-primary backdrop-blur-md shadow-[0_4px_16px_-4px_hsl(var(--primary)/0.4)]">
          <Loader2 className="h-3 w-3 animate-spin" />
          <span>Building… preview paused</span>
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
            onClick={handleManualReload}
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
        <DeviceFrame device={device} orientation={orientation} scheme={scheme}>
          {previewArea}
        </DeviceFrame>
      </div>

      {showConsole && errorMsg && (
        <div className="border-t border-destructive/30 bg-destructive/5 px-4 py-2 text-xs font-mono text-destructive max-h-32 overflow-auto animate-fade-in">
          <div className="font-semibold mb-1">Runtime error</div>
          <pre className="whitespace-pre-wrap break-all opacity-80">{errorMsg}</pre>
        </div>
      )}

      {showVisual && (visualLoading || visualIssues !== null) && (
        <div className="border-t border-[hsl(0_0%_100%/0.08)] bg-[hsl(var(--bg-muted))] max-h-56 overflow-auto animate-fade-in">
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
            <div className="flex items-center gap-1">
              {!visualLoading && visualIssues && visualIssues.length > 0 && onAutoFix && (
                <button
                  onClick={() => {
                    haptic("medium");
                    const lines = visualIssues.map((iss, i) => {
                      const tag = iss.severity === "error" ? "🔴" : "🟡";
                      const sug = iss.suggestion ? ` — Suggested fix: ${iss.suggestion}` : "";
                      return `${i + 1}. ${tag} ${iss.message}${sug}`;
                    });
                    const prompt =
                      `Auto-fix the following ${visualIssues.length} visual issue(s) detected in the live preview.\n\n` +
                      `Summary: ${visualSummary || "(no summary)"}\n\n` +
                      `Issues:\n${lines.join("\n")}\n\n` +
                      `Read the relevant file(s) first, then apply targeted fixes (prefer edit_file over write_file). ` +
                      `Address every issue in one pass and verify with run_typecheck or validate_files when done.`;
                    onAutoFix(prompt);
                    setShowVisual(false);
                    setVisualIssues(null);
                    setVisualSummary("");
                  }}
                  className="text-[10px] font-medium px-2 py-1 rounded bg-primary/15 text-primary hover:bg-primary/25 transition-colors flex items-center gap-1"
                  aria-label="Auto-fix all issues with AI"
                >
                  <Wand2 className="h-3 w-3" />
                  Auto-fix all
                </button>
              )}
              <button
                onClick={() => setShowVisual(false)}
                className="p-0.5 rounded text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)]"
                aria-label="Close visual review"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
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
            {!visualLoading && visualIssues && visualIssues.length === 0 && (
              <div className="text-xs text-[hsl(var(--foreground-muted))]">
                ✨ No visual issues detected — looks good!
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};