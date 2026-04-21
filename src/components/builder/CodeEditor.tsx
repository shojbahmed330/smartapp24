import { lazy, Suspense, useMemo } from "react";
import { FileCode } from "lucide-react";
import type { ProjectFile } from "@/lib/store";
import { CodeEditorSkeleton } from "./Skeletons";

// Monaco is ~2MB — keep it out of the initial bundle. It only loads when a user
// actually opens a file in the Builder.
const Editor = lazy(() => import("@monaco-editor/react").then((m) => ({ default: m.default })));

const langFor = (path: string) => {
  if (path.endsWith(".tsx") || path.endsWith(".ts")) return "typescript";
  if (path.endsWith(".jsx") || path.endsWith(".js")) return "javascript";
  if (path.endsWith(".css")) return "css";
  if (path.endsWith(".json")) return "json";
  if (path.endsWith(".md")) return "markdown";
  if (path.endsWith(".html")) return "html";
  return "plaintext";
};

export const CodeEditor = ({
  file,
  onChange,
}: {
  file: ProjectFile | null;
  onChange: (content: string) => void;
}) => {
  const loadingNode = useMemo(() => <CodeEditorSkeleton />, []);

  if (!file) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2">
        <FileCode size={32} className="opacity-50" />
        <p className="text-sm">Select a file to view its code</p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-4 py-2 border-b border-border/50 text-xs font-mono text-muted-foreground flex items-center gap-2">
        <FileCode size={12} className="text-primary" />
        {file.path}
      </div>
      <div className="flex-1 min-h-0">
        <Suspense fallback={<CodeEditorSkeleton />}>
          <Editor
            height="100%"
            path={file.path}
            language={langFor(file.path)}
            value={file.content}
            onChange={(v) => onChange(v ?? "")}
            theme="vs-dark"
            loading={loadingNode}
            options={{
              fontSize: 13,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              padding: { top: 12 },
              fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
              smoothScrolling: true,
            }}
          />
        </Suspense>
      </div>
    </div>
  );
};
