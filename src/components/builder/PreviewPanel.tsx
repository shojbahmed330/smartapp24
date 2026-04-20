// Real live preview powered by Sandpack — runs the generated mobile app in a phone frame.
import { useMemo, useState } from "react";
import { Sandpack } from "@codesandbox/sandpack-react";
import { Smartphone, Monitor, Code2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProjectFile } from "@/lib/store";

const DEFAULT_APP = `export default function App() {
  return (
    <div style={{
      height: '100vh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
      fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif',
      background: 'linear-gradient(180deg, #1a1a2e 0%, #0f0f1e 100%)',
      color: '#fff',
      textAlign: 'center'
    }}>
      <div style={{ fontSize: 48, marginBottom: 16 }}>📱</div>
      <h1 style={{ margin: 0, fontSize: 22 }}>No app yet</h1>
      <p style={{ opacity: 0.7, fontSize: 14, marginTop: 8 }}>
        Generate a mobile app from the chat to see a live preview.
      </p>
    </div>
  );
}
`;

const DEFAULT_INDEX = `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode><App /></StrictMode>
);
`;

const DEFAULT_HTML = `<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"/><title>Mobile App Preview</title></head><body><div id="root"></div></body></html>`;

const DEFAULT_CSS = `*,*::before,*::after{box-sizing:border-box}
html,body,#root{height:100%;margin:0;padding:0;overflow:hidden}
body{font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display','Segoe UI',Roboto,sans-serif;background:#000;color:#fff;-webkit-font-smoothing:antialiased;overscroll-behavior:none}
button{font-family:inherit;cursor:pointer;border:none;background:none;color:inherit}
input,textarea{font-family:inherit}
::-webkit-scrollbar{width:0;display:none}`;

// Normalise project files into a Sandpack-compatible map.
function buildSandpackFiles(files: ProjectFile[]): Record<string, string> {
  const map: Record<string, string> = {};
  let hasApp = false;
  let hasIndex = false;
  let hasCss = false;
  let hasHtml = false;

  for (const f of files) {
    let path = f.path.startsWith("/") ? f.path : `/${f.path}`;
    if (!path.startsWith("/src/") && !path.startsWith("/public/") && path !== "/index.html") {
      path = `/src${path}`;
    }
    map[path] = f.content;
    if (path === "/src/App.tsx" || path === "/src/App.jsx" || path === "/src/App.js") hasApp = true;
    if (path === "/src/index.tsx" || path === "/src/index.jsx" || path === "/src/main.tsx") hasIndex = true;
    if (path === "/src/styles.css" || path === "/src/index.css") hasCss = true;
    if (path === "/index.html") hasHtml = true;
  }

  if (!hasApp) map["/src/App.tsx"] = DEFAULT_APP;
  if (!hasIndex) map["/src/index.tsx"] = DEFAULT_INDEX;
  if (!hasCss) map["/src/styles.css"] = DEFAULT_CSS;
  if (!hasHtml) map["/index.html"] = DEFAULT_HTML;

  return map;
}

type View = "phone" | "desktop";

export const PreviewPanel = ({ files }: { files: ProjectFile[] }) => {
  const [view, setView] = useState<View>("phone");
  const [showCode, setShowCode] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const sandpackFiles = useMemo(() => buildSandpackFiles(files), [files]);
  // Force Sandpack to remount whenever the file SET changes (path list or content hash).
  const filesKey = useMemo(
    () => files.map((f) => `${f.path}:${f.content.length}`).join("|") + `:${reloadKey}`,
    [files, reloadKey]
  );

  return (
    <div className="flex h-full flex-col bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <div className="text-sm font-medium">Live Preview</div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setReloadKey((k) => k + 1)} title="Reload">
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button size="sm" variant={showCode ? "default" : "outline"} onClick={() => setShowCode((v) => !v)}>
            <Code2 className="mr-1 h-4 w-4" />
            {showCode ? "Hide code" : "Show code"}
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
          // Realistic iPhone-style frame
          <div className="relative" style={{ width: 390, height: 780 }}>
            {/* Phone body */}
            <div
              className="absolute inset-0 rounded-[3rem] shadow-2xl"
              style={{
                background: "linear-gradient(135deg, #1a1a1a, #2a2a2a)",
                padding: 12,
                boxShadow: "0 30px 80px -20px rgba(0,0,0,0.7), 0 0 0 2px hsl(var(--border))",
              }}
            >
              {/* Screen */}
              <div
                className="relative h-full w-full overflow-hidden rounded-[2.25rem] bg-black"
                style={{ boxShadow: "inset 0 0 0 2px #000" }}
              >
                {/* Notch / Dynamic Island */}
                <div
                  className="absolute left-1/2 top-2 z-50 -translate-x-1/2 rounded-full bg-black"
                  style={{ width: 110, height: 28, pointerEvents: "none" }}
                />
                {/* Sandpack screen */}
                <div className="h-full w-full">
                  <Sandpack
                    key={filesKey}
                    template="react-ts"
                    files={sandpackFiles}
                    theme="dark"
                    options={{
                      showNavigator: false,
                      showTabs: showCode,
                      showLineNumbers: showCode,
                      showConsole: showCode,
                      showConsoleButton: true,
                      editorHeight: "100%",
                      editorWidthPercentage: showCode ? 50 : 0,
                      recompileMode: "delayed",
                      recompileDelay: 400,
                      autorun: true,
                    }}
                    customSetup={{
                      dependencies: {
                        react: "^18.2.0",
                        "react-dom": "^18.2.0",
                        "lucide-react": "^0.462.0",
                        "framer-motion": "^11.0.0",
                      },
                    }}
                  />
                </div>
                {/* Home indicator */}
                <div
                  className="absolute bottom-1.5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-white/80"
                  style={{ width: 130, height: 4, pointerEvents: "none" }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="h-full w-full max-w-6xl overflow-hidden rounded-lg border border-border shadow-xl">
            <Sandpack
              key={filesKey}
              template="react-ts"
              files={sandpackFiles}
              theme="dark"
              options={{
                showNavigator: true,
                showTabs: showCode,
                showLineNumbers: showCode,
                showConsole: showCode,
                showConsoleButton: true,
                editorHeight: "100%",
                editorWidthPercentage: showCode ? 50 : 0,
                recompileMode: "delayed",
                recompileDelay: 400,
                autorun: true,
              }}
              customSetup={{
                dependencies: {
                  react: "^18.2.0",
                  "react-dom": "^18.2.0",
                  "lucide-react": "^0.462.0",
                  "framer-motion": "^11.0.0",
                },
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
