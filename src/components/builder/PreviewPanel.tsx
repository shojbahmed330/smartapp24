// Real live preview powered by Sandpack — runs the generated React code in-browser.
import { useMemo, useState } from "react";
import { Sandpack } from "@codesandbox/sandpack-react";
import { Smartphone, Monitor, Code2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProjectFile } from "@/lib/store";

const DEFAULT_APP = `export default function App() {
  return (
    <div style={{ padding: 24, fontFamily: 'system-ui', textAlign: 'center' }}>
      <h1>No code yet</h1>
      <p>Generate a project from the chat to see a live preview.</p>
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

const DEFAULT_HTML = `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Preview</title></head><body><div id="root"></div></body></html>`;
const DEFAULT_CSS = `body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#0b0b12;color:#e5e7eb}*{box-sizing:border-box}`;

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
  const [view, setView] = useState<View>("desktop");
  const [showCode, setShowCode] = useState(false);

  const sandpackFiles = useMemo(() => buildSandpackFiles(files), [files]);

  return (
    <div className="flex h-full flex-col bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <div className="text-sm font-medium">Live Preview</div>
        <div className="flex items-center gap-2">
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

      <div className="flex flex-1 items-center justify-center overflow-auto bg-background p-4">
        <div
          className={
            view === "phone"
              ? "h-[640px] w-[360px] overflow-hidden rounded-[2rem] border-4 border-border shadow-2xl"
              : "h-full w-full max-w-6xl overflow-hidden rounded-lg border border-border shadow-xl"
          }
        >
          <Sandpack
            template="react-ts"
            files={sandpackFiles}
            theme="dark"
            options={{
              showNavigator: view === "desktop",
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
              },
            }}
          />
        </div>
      </div>
    </div>
  );
};
