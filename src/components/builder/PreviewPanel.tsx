import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, Smartphone, Monitor, ExternalLink, Terminal, Share2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { haptic } from "@/lib/haptics";
import type { ProjectFile } from "@/lib/store";

const DEFAULT_APP = `export default function App() {
  return (
    <div style={{height:'100vh',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',padding:24,background:'linear-gradient(180deg,#1a0a18,#0a0510)',color:'#fff',textAlign:'center',fontFamily:'-apple-system,sans-serif'}}>
      <div style={{fontSize:48,marginBottom:16}}>📱</div>
      <h1 style={{margin:0,fontSize:20}}>Ready to build</h1>
      <p style={{opacity:0.6,fontSize:13,marginTop:8}}>Generate an app from chat to see it live.</p>
    </div>
  );
}`;

const MODULE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js"];
const INDEX_CANDIDATES = MODULE_EXTENSIONS.map((ext) => `/index${ext}`);

type View = "phone" | "desktop";
const PREVIEW_RUNTIME_VERSION = "2026-04-20-preview-v4";

function normalizePath(path: string): string {
  let next = path.startsWith("/") ? path : `/${path}`;
  if (!next.startsWith("/src/") && !next.startsWith("/public/") && next !== "/index.html") {
    next = `/src${next}`;
  }
  return next.replace(/\/+/g, "/");
}

function dirname(path: string): string {
  const parts = path.split("/");
  parts.pop();
  return parts.join("/") || "/";
}

function buildFileMap(files: ProjectFile[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const file of files) {
    map[normalizePath(file.path)] = file.content;
  }
  if (!map["/src/App.tsx"] && !map["/src/main.tsx"]) {
    map["/src/App.tsx"] = DEFAULT_APP;
  }
  return map;
}

function resolveLocalPath(fromPath: string, specifier: string, fileMap: Record<string, string>): string | null {
  let raw = specifier;

  if (raw.startsWith("@/")) {
    raw = `/src/${raw.slice(2)}`;
  } else if (raw.startsWith("/")) {
    raw = raw;
  } else {
    raw = `${dirname(fromPath)}/${raw}`;
  }

  raw = raw.replace(/\/+/g, "/").replace(/\/\.\//g, "/");

  while (raw.includes("/../")) {
    raw = raw.replace(/\/[^/]+\/\.\.\//, "/");
  }

  const candidates = [raw];
  if (!/\.[a-z]+$/i.test(raw)) {
    candidates.push(...MODULE_EXTENSIONS.map((ext) => `${raw}${ext}`));
    candidates.push(...INDEX_CANDIDATES.map((suffix) => `${raw}${suffix}`));
    candidates.push(`${raw}.css`);
  }

  for (const candidate of candidates) {
    if (fileMap[candidate]) return candidate;
  }

  return candidates[0] ?? null;
}

function toNamedDestructure(namedClause: string): string {
  return namedClause.replace(/\bas\b/g, ":");
}

function transformImports(source: string, filePath: string, fileMap: Record<string, string>): string {
  let counter = 0;
  let code = source.replace(/^\s*import\s+type\s+[^;]+;?\s*$/gm, "");

  code = code.replace(/^\s*import\s+['"]([^'"]+)['"];?\s*$/gm, (_match, specifier: string) => {
    const resolved = specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("@/")
      ? resolveLocalPath(filePath, specifier, fileMap)
      : specifier;

    if (!resolved || resolved.endsWith(".css")) return "";
    return `require(${JSON.stringify(resolved)});`;
  });

  code = code.replace(/^\s*import\s+(.+?)\s+from\s+['"]([^'"]+)['"];?\s*$/gm, (_match, clause: string, specifier: string) => {
    const ref = `__module_${counter++}`;
    const resolved = specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("@/")
      ? resolveLocalPath(filePath, specifier, fileMap)
      : specifier;

    if (!resolved || resolved.endsWith(".css")) return "";

    const trimmed = clause.trim();
    const lines = [`const ${ref} = require(${JSON.stringify(resolved)});`];

    if (trimmed.startsWith("* as ")) {
      lines.push(`const ${trimmed.slice(5).trim()} = ${ref};`);
    } else if (trimmed.startsWith("{")) {
      lines.push(`const ${toNamedDestructure(trimmed)} = ${ref};`);
    } else if (trimmed.includes(",")) {
      const [defaultImport, namedImport] = trimmed.split(/,(.+)/).filter(Boolean);
      if (defaultImport?.trim()) lines.push(`const ${defaultImport.trim()} = ${ref}.default ?? ${ref};`);
      if (namedImport?.trim()) lines.push(`const ${toNamedDestructure(namedImport.trim())} = ${ref};`);
    } else {
      lines.push(`const ${trimmed} = ${ref}.default ?? ${ref};`);
    }

    return lines.join("\n");
  });

  return code;
}

function transformExports(source: string): string {
  const lateExports: string[] = [];
  let code = source;

  code = code.replace(/export\s+default\s+function\s+([A-Za-z_$][\w$]*)\s*\(/g, (_match, name: string) => {
    lateExports.push(`__exports.default = ${name};`);
    return `function ${name}(`;
  });

  code = code.replace(/export\s+default\s+class\s+([A-Za-z_$][\w$]*)/g, (_match, name: string) => {
    lateExports.push(`__exports.default = ${name};`);
    return `class ${name}`;
  });

  code = code.replace(/export\s+default\s+function\s*\(/g, "__exports.default = function(");
  code = code.replace(/export\s+default\s+class\s*\{/g, "__exports.default = class {");
  code = code.replace(/export\s+default\s+/g, "__exports.default = ");

  code = code.replace(/export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)/g, (_match, kind: string, name: string) => {
    lateExports.push(`__exports.${name} = ${name};`);
    return `${kind} ${name}`;
  });

  code = code.replace(/export\s+function\s+([A-Za-z_$][\w$]*)\s*\(/g, (_match, name: string) => {
    lateExports.push(`__exports.${name} = ${name};`);
    return `function ${name}(`;
  });

  code = code.replace(/export\s+class\s+([A-Za-z_$][\w$]*)/g, (_match, name: string) => {
    lateExports.push(`__exports.${name} = ${name};`);
    return `class ${name}`;
  });

  code = code.replace(/export\s*\{([^}]+)\};?/g, (_match, names: string) => {
    return names
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [local, exported] = part.split(/\s+as\s+/).map((value) => value.trim());
        return `__exports.${exported || local} = ${local};`;
      })
      .join("\n");
  });

  return `${code}\n${lateExports.join("\n")}`;
}

function compileModule(source: string, filePath: string, fileMap: Record<string, string>): string {
  const transformed = transformExports(transformImports(source, filePath, fileMap));
  return transformed.replace(/<\/script/gi, "<\\/script");
}

function buildPreviewHtml(files: ProjectFile[]): string {
  const fileMap = buildFileMap(files);
  // (boundary) Always mount through our synthetic entry so the ErrorBoundary
  // wraps the user's <App /> — even if they wrote their own main.tsx.
  // We pick the App module path: explicit /src/App.tsx, else first /src/App.* found.
  const appPath = ["/src/App.tsx", "/src/App.jsx", "/src/App.ts", "/src/App.js"].find((p) => fileMap[p])
    ?? "/src/App.tsx";

  const styles = Object.entries(fileMap)
    .filter(([path]) => path.endsWith(".css"))
    .map(([, content]) => content)
    .join("\n")
    .replace(/<\/style/gi, "<\\/style");

  const modules = Object.entries(fileMap)
    .filter(([path]) => /\.(tsx|ts|jsx|js)$/.test(path))
    .map(([path, content]) => `${JSON.stringify(path)}: ${JSON.stringify(compileModule(content, path, fileMap))}`)
    .join(",\n");

  const entryPath = appPath;

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=5,user-scalable=yes,viewport-fit=cover" />
<style>
  *,*::before,*::after{box-sizing:border-box}
  html,body,#root{height:100%;margin:0;padding:0}
  html{overflow:hidden;-webkit-text-size-adjust:100%}
  body{font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display','Segoe UI',Roboto,sans-serif;background:#000;color:#fff;-webkit-font-smoothing:antialiased;overscroll-behavior:none;touch-action:pan-x pan-y pinch-zoom;-webkit-touch-callout:default}
  button,input,textarea,select{font-family:inherit}
  button{cursor:pointer}
  img{max-width:100%;display:block}
  .__err{padding:16px;color:#ff7b9f;font:12px/1.6 ui-monospace,monospace;white-space:pre-wrap;background:#140811;height:100%;overflow:auto}
  ${styles}
</style>
<script crossorigin src="https://unpkg.com/react@18/umd/react.development.js"></script>
<script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.development.js"></script>
<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
<script src="https://cdn.tailwindcss.com"></script>
</head>
<body>
<div id="root"></div>
<script>
  const __modules = {
    ${modules}
  };

  const __cache = {};
  const __compiled = {};
  const __Icon = ({ size = 20, style, ...props }) => React.createElement('span', {
    ...props,
    style: { display: 'inline-block', width: size, height: size, flexShrink: 0, ...style }
  });
  const __lucide = new Proxy({}, { get: () => __Icon });
  const motion = new Proxy({}, {
    get: (_target, tag) => ({ children, ...props }) => React.createElement(tag, props, children)
  });
  const AnimatePresence = ({ children }) => children;

  // Minimal shadcn-style component shims so generated code can use them.
  const cn = (...args) => args.filter(Boolean).join(' ');
  const __shadButton = ({ className = '', variant, size, ...p }) =>
    React.createElement('button', { className: 'px-4 py-2 rounded-lg bg-pink-600 text-white font-medium ' + className, ...p });
  const __shadCard = ({ className = '', ...p }) =>
    React.createElement('div', { className: 'rounded-xl border bg-white shadow-sm ' + className, ...p });
  const __shadInput = ({ className = '', ...p }) =>
    React.createElement('input', { className: 'w-full px-3 py-2 rounded-lg border ' + className, ...p });
  const __shadcn = {
    Button: __shadButton,
    Card: __shadCard, CardHeader: __shadCard, CardContent: __shadCard, CardFooter: __shadCard, CardTitle: ({className='',...p}) => React.createElement('h3',{className:'text-lg font-semibold '+className,...p}),
    Input: __shadInput, Label: ({className='',...p}) => React.createElement('label',{className:'text-sm font-medium '+className,...p}),
    Textarea: ({className='',...p}) => React.createElement('textarea',{className:'w-full px-3 py-2 rounded-lg border '+className,...p}),
    Badge: ({className='',...p}) => React.createElement('span',{className:'inline-flex px-2 py-0.5 text-xs rounded-full bg-pink-100 text-pink-700 '+className,...p}),
    Switch: ({className='',...p}) => React.createElement('input',{type:'checkbox', className:'h-5 w-9 '+className,...p}),
  };

  function compileModuleSource(id) {
    if (__compiled[id]) return __compiled[id];
    const source = __modules[id];
    try {
      const output = Babel.transform(source, {
        filename: id,
        sourceType: 'unambiguous',
        presets: [
          ['react', { runtime: 'classic' }],
          ['typescript', { allExtensions: true, isTSX: true }]
        ]
      }).code + '\n//# sourceURL=preview:' + id;
      __compiled[id] = output;
      return output;
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      const wrapped = new Error('Compile error in ' + id + ': ' + message);
      wrapped.stack = (wrapped.message + '\n' + ((error && error.stack) || '')).trim();
      throw wrapped;
    }
  }

  function require(id) {
    if (id === 'react') return React;
    if (id === 'react-dom/client') return ReactDOM;
    if (id === 'lucide-react') return __lucide;
    if (id === 'framer-motion') return { motion, AnimatePresence };
    if (id === 'clsx' || id === 'class-variance-authority' || id === 'tailwind-merge') return { default: cn, cn, cva: () => cn };
    if (id.startsWith('@/components/ui/') || id.startsWith('@/lib/utils')) return { ...__shadcn, cn, default: __shadcn[Object.keys(__shadcn)[0]] };
    if (id === 'react/jsx-runtime') {
      return {
        Fragment: React.Fragment,
        jsx: React.createElement,
        jsxs: React.createElement
      };
    }
    if (id.endsWith('.css')) return {};
    if (!__modules[id]) throw new Error('Module not found: ' + id);
    if (__cache[id]) return __cache[id].exports;
    const module = { exports: {} };
    __cache[id] = module;
    try {
      const compiled = compileModuleSource(id);
      const factory = new Function('module', '__exports', 'require', compiled);
      factory(module, module.exports, require);
    } catch (error) {
      delete __cache[id];
      if (error && error.message && /^(Compile|Runtime) error in /.test(error.message)) throw error;
      const message = error && error.message ? error.message : String(error);
      const wrapped = new Error('Runtime error in ' + id + ': ' + message);
      wrapped.stack = (wrapped.message + '\n' + ((error && error.stack) || '')).trim();
      throw wrapped;
    }
    return module.exports;
  }

  function compactStack(value) {
    const text = String(value || 'Unknown preview error');
    const lines = text.split('\n').filter(Boolean);
    const important = lines.filter((line, index) => index === 0 || line.includes('/src/') || line.includes('preview:/src/')).slice(0, 8);
    return (important.length ? important : lines.slice(0, 6)).join('\n');
  }

  function reportError(error, info) {
    const stack = (error && (error.stack || error.message)) || String(error);
    const componentStack = (info && info.componentStack) || '';
    const payload = { message: String((error && error.message) || error), stack: String(stack), componentStack: String(componentStack) };
    try { parent.postMessage({ __preview_error: payload }, '*'); } catch (e) {}
  }
  function fatalError(error) {
    const msg = (error && (error.stack || error.message)) || String(error);
    const compact = compactStack(msg);
    document.getElementById('root').innerHTML =
      '<div class="__err"><div style="font-weight:600;color:#ff4d6d;margin-bottom:8px">⚠️ Preview runtime error</div>' +
      String(compact).replace(/[<>&]/g, (c) => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c])) +
      '</div>';
    reportError(error, null);
  }
  window.addEventListener('error', (e) => fatalError(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => fatalError(e.reason));

  // ── React ErrorBoundary so a crash in ONE screen doesn't blank the whole preview.
  class PreviewErrorBoundary extends React.Component {
    constructor(props) { super(props); this.state = { error: null, info: null }; }
    static getDerivedStateFromError(error) { return { error: error }; }
    componentDidCatch(error, info) {
      this.setState({ error: error, info: info });
      reportError(error, info);
    }
    render() {
      if (this.state.error) {
        const err = this.state.error;
        const stack = (err && (err.stack || err.message)) || String(err);
        return React.createElement(
          'div',
          { style: { padding: 16, height: '100%', overflow: 'auto', background: '#140811', color: '#ff7b9f', font: '12px/1.6 ui-monospace,monospace' } },
          React.createElement('div', { style: { fontWeight: 600, color: '#ff4d6d', marginBottom: 8, fontSize: 13 } }, '⚠️ A screen crashed — auto-heal triggered'),
          React.createElement('div', { style: { whiteSpace: 'pre-wrap', opacity: 0.85 } }, String(stack)),
          React.createElement(
            'button',
            {
              onClick: () => this.setState({ error: null, info: null }),
              style: { marginTop: 12, padding: '6px 12px', borderRadius: 6, border: '1px solid #ff4d6d', background: 'transparent', color: '#ff4d6d', cursor: 'pointer', font: 'inherit' }
            },
            'Try again'
          )
        );
      }
      return this.props.children;
    }
  }

  try {
    const entry = require(${JSON.stringify(entryPath)});
    const App = entry && (entry.default || entry.App);
    if (App && typeof App === 'function') {
      const rootEl = document.getElementById('root');
      const root = ReactDOM.createRoot(rootEl);
      root.render(React.createElement(PreviewErrorBoundary, null, React.createElement(App)));
    } else {
      // Entry already self-mounted (e.g. main.tsx with createRoot) — nothing to do.
    }
  } catch (error) {
    fatalError(error);
  }
</script>
</body>
</html>`;
}

export const PreviewPanel = ({ files }: { files: ProjectFile[] }) => {
  const [view, setView] = useState<View>("phone");
  const [reloadKey, setReloadKey] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [showConsole, setShowConsole] = useState(false);
  const [shared, setShared] = useState(false);
  const blobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      if (e.data && typeof e.data === "object" && "__preview_error" in e.data) {
        const raw = (e.data as any).__preview_error;
        // Payload is { message, stack, componentStack } (object) or string fallback.
        const detail =
          typeof raw === "string"
            ? { message: raw, stack: raw, componentStack: "" }
            : {
                message: String(raw?.message ?? ""),
                stack: String(raw?.stack ?? raw?.message ?? ""),
                componentStack: String(raw?.componentStack ?? ""),
              };
        setErrorMsg(detail.stack || detail.message);
        // Builder.tsx auto-heal listens for this event.
        window.dispatchEvent(new CustomEvent("preview-error", { detail }));
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  useEffect(() => {
    setErrorMsg(null);
    setIframeLoaded(false);
  }, [files, reloadKey]);

  useEffect(() => {
    if (errorMsg) setShowConsole(true);
  }, [errorMsg]);

  // Clean up any blob URL on unmount so we don't leak memory.
  useEffect(() => {
    return () => {
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    };
  }, []);

  const html = useMemo(() => buildPreviewHtml(files), [files, reloadKey, PREVIEW_RUNTIME_VERSION]);

  // Share preview as a temporary blob: URL.
  // - Mobile: Web Share API → opens native share sheet (WhatsApp, Messages, AirDrop…)
  // - Desktop / unsupported: copy URL to clipboard.
  // The blob URL is in-memory and lives until the page is closed; perfect for
  // a quick "show this to a friend on the same device" flow.
  const handleShare = async () => {
    haptic("medium");
    try {
      // Revoke previous URL so each share reflects the latest code.
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
      const blob = new Blob([html], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      blobUrlRef.current = url;

      const shareData = {
        title: "Preview from Forge AI",
        text: "Check out this app I built with Forge AI 🚀",
        url,
      };

      // Web Share API (mobile-first). canShare() guards against unsupported payloads.
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        (!navigator.canShare || navigator.canShare(shareData))
      ) {
        await navigator.share(shareData);
        setShared(true);
        setTimeout(() => setShared(false), 2000);
        return;
      }

      // Desktop fallback — copy URL + open in new tab so user can grab it.
      await navigator.clipboard.writeText(url);
      window.open(url, "_blank", "noopener");
      toast.success("Preview link copied & opened in new tab", {
        description: "Link works on this device until you close the tab.",
      });
      setShared(true);
      setTimeout(() => setShared(false), 2000);
    } catch (err: any) {
      // User cancelled the share sheet — silent.
      if (err?.name === "AbortError") return;
      toast.error("Couldn't share preview", { description: err?.message });
    }
  };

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
          {/* Device toggles */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.06)]">
            <button
              onClick={() => setView("phone")}
              title="Mobile preview"
              aria-label="Mobile preview"
              className={`p-1.5 rounded transition-colors duration-150 ${
                view === "phone"
                  ? "bg-[hsl(var(--bg-elevated))] text-foreground shadow-xs"
                  : "text-[hsl(var(--foreground-muted))] hover:text-foreground"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setView("desktop")}
              title="Desktop preview"
              aria-label="Desktop preview"
              className={`p-1.5 rounded transition-colors duration-150 ${
                view === "desktop"
                  ? "bg-[hsl(var(--bg-elevated))] text-foreground shadow-xs"
                  : "text-[hsl(var(--foreground-muted))] hover:text-foreground"
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
            </button>
          </div>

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
              const w = window.open("", "_blank");
              if (w) {
                w.document.open();
                w.document.write(html);
                w.document.close();
              }
            }}
            title="Open in new tab"
            aria-label="Open in new tab"
            className="p-1.5 rounded text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
          {/* Share — uses Web Share API on mobile (native sheet), copies link on desktop. */}
          <button
            onClick={handleShare}
            title="Share preview"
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

      <div className="flex flex-1 items-center justify-center overflow-auto bg-gradient-to-br from-background via-background to-[hsl(var(--bg-subtle))] p-6 relative">
        {/* Loading skeleton */}
        {!iframeLoaded && (
          <div className="absolute inset-0 flex items-center justify-center bg-[hsl(var(--bg-subtle))]/80 backdrop-blur-sm z-10 animate-fade-in">
            <div className="flex flex-col items-center gap-3">
              <div className="size-10 rounded-xl bg-gradient-primary-soft border border-primary/20 flex items-center justify-center animate-pulse-glow">
                <RefreshCw className="size-4 text-primary animate-spin" />
              </div>
              <p className="text-xs font-mono text-[hsl(var(--foreground-subtle))]">Booting preview…</p>
            </div>
          </div>
        )}

        {view === "phone" ? (
          <div
            className="relative"
            style={{
              width: 280,
              height: 580,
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
              <iframe
                key={`phone-${PREVIEW_RUNTIME_VERSION}-${reloadKey}-${files.length}`}
                title="preview"
                sandbox="allow-scripts allow-same-origin"
                srcDoc={html}
                onLoad={() => setIframeLoaded(true)}
                className="h-full w-full border-0 bg-black"
                style={{ touchAction: "pan-x pan-y pinch-zoom" }}
              />
              <div
                className="absolute bottom-1 left-1/2 z-50 -translate-x-1/2 rounded-full bg-white/70"
                style={{ width: 90, height: 3, pointerEvents: "none" }}
              />
            </div>
          </div>
        ) : (
          <div className="h-full w-full max-w-5xl overflow-hidden rounded-lg border border-[hsl(0_0%_100%/0.08)] shadow-2xl">
            <iframe
              key={`desktop-${PREVIEW_RUNTIME_VERSION}-${reloadKey}-${files.length}`}
              title="preview-desktop"
              sandbox="allow-scripts allow-same-origin"
              srcDoc={html}
              onLoad={() => setIframeLoaded(true)}
              className="h-full w-full border-0 bg-black"
              style={{ touchAction: "pan-x pan-y pinch-zoom" }}
            />
          </div>
        )}
      </div>

      {/* Console drawer */}
      {showConsole && errorMsg && (
        <div className="border-t border-destructive/30 bg-destructive/5 px-4 py-2 text-xs font-mono text-destructive max-h-32 overflow-auto animate-fade-in">
          <div className="font-semibold mb-1">Runtime error</div>
          <pre className="whitespace-pre-wrap break-all opacity-80">{errorMsg}</pre>
        </div>
      )}
    </div>
  );
};
