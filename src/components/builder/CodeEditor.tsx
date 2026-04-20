import Editor from "@monaco-editor/react";
import { FileCode } from "lucide-react";
import type { ProjectFile } from "@/lib/store";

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
        <Editor
          height="100%"
          path={file.path}
          language={langFor(file.path)}
          value={file.content}
          onChange={(v) => onChange(v ?? "")}
          theme="vs-dark"
          options={{
            fontSize: 13,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            padding: { top: 12 },
            fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
            smoothScrolling: true,
          }}
        />
      </div>
    </div>
  );
};
