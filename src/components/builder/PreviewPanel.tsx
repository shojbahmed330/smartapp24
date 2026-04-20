// Live mobile preview — compiles generated React/TSX in-browser via Babel standalone
// and renders inside a small iPhone frame iframe. No Sandpack — faster + more reliable.
import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, Smartphone, Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProjectFile } from "@/lib/store";

const DEFAULT_APP = `export default function App(){
  return (
    <div style={{height:'100vh',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',padding:24,background:'linear-gradient(180deg,#1a0a18,#0a0510)',color:'#fff',textAlign:'center',fontFamily:'-apple-system,sans-serif'}}>
      <div style={{fontSize:48,marginBottom:16}}>📱</div>
      <h1 style={{margin:0,fontSize:20}}>Ready to build</h1>
      <p style={{opacity:0.6,fontSize:13,marginTop:8}}>Generate an app from chat to see it live.</p>
    </div>
  );
}`;

// Find the entry app file from the project files
function findAppFile(files: ProjectFile[]): { path: string; content: string } {
  const candidates = ["src/App.tsx", "src/App.jsx", "src/App.js", "App.tsx", "App.jsx", "/src/App.tsx"];
  for (const c of candidates) {
    const f = files.find((x) => x.path === c || x.path === `/${c}`);
    if (f) return { path: f.path, content: f.content };
  }
  // fallback: first .tsx/.jsx file with `export default`
  const fallback = files.find((f) => /\.(tsx|jsx|js)$/.test(f.path) && /export\s+default/.test(f.content));
  if (fallback) return { path: fallback.path, content: fallback.content };
  return { path: "src/App.tsx", content: DEFAULT_APP };
}

// Strip imports from user code (we provide React/hooks globally) and rewrite default export.
function transformUserCode(src: string): string {
  // Remove all import statements (we shim React + hooks globally)
  let code = src.replace(/^\s*import\s+[^;]+;?\s*$/gm, "");
  // Replace `export default function X` -> `function X` and remember name
  code = code.replace(/export\s+default\s+function\s+(\w+)/, (_m, name) => {
    return `function ${name}; window.__App = ${name}; function ${name}`;
  });
  // Replace `export default X` (identifier or expression)
  code = code.replace(/export\s+default\s+/g, "window.__App = ");
  // Strip any other `export ` keywords
  code = code.replace(/\bexport\s+(const|let|var|function|class)\s+/g, "$1 ");
  return code;
}

function buildPreviewHtml(appCode: string): string {
  const transformed = transformUserCode(appCode);
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
<style>
  *,*::before,*::after{box-sizing:border-box}
  html,body,#root{height:100%;margin:0;padding:0;overflow:hidden}
  body{font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display','Segoe UI',Roboto,sans-serif;background:#000;color:#fff;-webkit-font-smoothing:antialiased;overscroll-behavior:none}
  button{font-family:inherit;cursor:pointer;border:none;background:none;color:inherit}
  input,textarea{font-family:inherit}
  ::-webkit-scrollbar{width:0;display:none}
  .__err{padding:16px;color:#ff6b8a;font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;background:#1a0a14;height:100%;overflow:auto}
</style>
<script crossorigin src="https://unpkg.com/react@18/umd/react.development.js"></script>
<script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.development.js"></script>
<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
</head>
<body>
<div id="root"></div>
<script>
  window.addEventListener('error', function(e){
    var r=document.getElementById('root');
    if(r) r.innerHTML='<div class="__err">Runtime error:\\n'+(e.error&&e.error.stack||e.message)+'</div>';
  });
</script>
<script type="text/babel" data-presets="react,typescript">
  const { useState, useEffect, useRef, useMemo, useCallback, useReducer, useContext, createContext, Fragment } = React;
  // Shim lucide-react with a generic icon so missing icons don't crash
  const __Icon = ({ size = 20, color = 'currentColor', ...rest }) =>
    React.createElement('span', { style: { display: 'inline-block', width: size, height: size, ...rest.style } });
  window.__lucide = new Proxy({}, { get: () => __Icon });

  try {
    ${transformed}
    const App = window.__App;
    if (!App) throw new Error('No default export found in App file.');
    const root = ReactDOM.createRoot(document.getElementById('root'));
    root.render(React.createElement(App));
  } catch (err) {
    document.getElementById('root').innerHTML =
      '<div class="__err">Compile error:\\n' + (err && err.stack || err) + '</div>';
  }
</script>
</body>
</html>`;
}

type View = "phone" | "desktop";

export const PreviewPanel = ({ files }: { files: ProjectFile[] }) => {
  const [view, setView] = useState<View>("phone");
  const [reloadKey, setReloadKey] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const html = useMemo(() => {
    const app = findAppFile(files);
    return buildPreviewHtml(app.content || DEFAULT_APP);
  }, [files, reloadKey]);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    iframe.srcdoc = html;
  }, [html]);

  return (
    <div className="flex h-full flex-col bg-card">
      <div className="flex items-center justify-between border-b border-border/50 px-4 py-2">
        <div className="text-sm font-medium">Live Preview</div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setReloadKey((k) => k + 1)} title="Reload">
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button size="sm" variant={view === "phone" ? "default" : "outline"} onClick={() => setView("phone")}>
            <Smartphone className="h-4 w-4" />
          </Button>
          <Button size="sm" variant={view === "desktop" ? "default" : "outline"} onClick={() => setView("desktop")}>
            <Monitor className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center overflow-auto bg-gradient-to-br from-background via-background to-card p-6">
        {view === "phone" ? (
          // Compact iPhone-style frame (matches reference screenshot)
          <div
            className="relative"
            style={{
              width: 280,
              height: 580,
              borderRadius: 40,
              padding: 10,
              background: "linear-gradient(135deg,#1a1a1a,#0a0a0a)",
              boxShadow:
                "0 25px 60px -15px hsl(var(--primary) / 0.35), 0 0 0 1.5px hsl(var(--border)), inset 0 0 0 1px rgba(255,255,255,0.04)",
            }}
          >
            <div
              className="relative h-full w-full overflow-hidden rounded-[32px] bg-black"
              style={{ boxShadow: "inset 0 0 0 1.5px #000" }}
            >
              {/* Notch */}
              <div
                className="absolute left-1/2 top-1.5 z-50 -translate-x-1/2 rounded-full bg-black"
                style={{ width: 80, height: 22, pointerEvents: "none" }}
              />
              <iframe
                ref={iframeRef}
                title="preview"
                sandbox="allow-scripts allow-same-origin"
                className="h-full w-full border-0 bg-black"
              />
              {/* Home indicator */}
              <div
                className="absolute bottom-1 left-1/2 z-50 -translate-x-1/2 rounded-full bg-white/70"
                style={{ width: 90, height: 3, pointerEvents: "none" }}
              />
            </div>
          </div>
        ) : (
          <div className="h-full w-full max-w-5xl overflow-hidden rounded-lg border border-border/50 shadow-xl">
            <iframe
              ref={iframeRef}
              title="preview-desktop"
              sandbox="allow-scripts allow-same-origin"
              className="h-full w-full border-0 bg-black"
            />
          </div>
        )}
      </div>
    </div>
  );
};
