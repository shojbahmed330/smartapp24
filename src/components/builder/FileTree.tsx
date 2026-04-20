import { File, Folder } from "lucide-react";
import type { ProjectFile } from "@/lib/store";
import { useMemo } from "react";

type TreeNode = {
  name: string;
  path: string;
  isFile: boolean;
  children: TreeNode[];
};

function buildTree(files: ProjectFile[]): TreeNode {
  const root: TreeNode = { name: "", path: "", isFile: false, children: [] };
  for (const f of files) {
    const parts = f.path.split("/");
    let node = root;
    parts.forEach((part, i) => {
      const isFile = i === parts.length - 1;
      let child = node.children.find((c) => c.name === part);
      if (!child) {
        child = { name: part, path: parts.slice(0, i + 1).join("/"), isFile, children: [] };
        node.children.push(child);
      }
      node = child;
    });
  }
  const sort = (n: TreeNode) => {
    n.children.sort((a, b) => (a.isFile === b.isFile ? a.name.localeCompare(b.name) : a.isFile ? 1 : -1));
    n.children.forEach(sort);
  };
  sort(root);
  return root;
}

const Node = ({ node, depth, active, onSelect }: { node: TreeNode; depth: number; active: string; onSelect: (path: string) => void }) => {
  if (node.isFile) {
    const isActive = active === node.path;
    return (
      <button
        onClick={() => onSelect(node.path)}
        className={`w-full flex items-center gap-2 px-2 py-1 rounded text-xs text-left transition-colors ${
          isActive ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-background/50 hover:text-foreground"
        }`}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
      >
        <File size={12} className="shrink-0" />
        <span className="truncate font-mono">{node.name}</span>
      </button>
    );
  }
  return (
    <div>
      {node.name && (
        <div
          className="flex items-center gap-2 px-2 py-1 text-xs text-foreground/80 font-medium"
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
        >
          <Folder size={12} className="text-primary/70" />
          <span>{node.name}</span>
        </div>
      )}
      {node.children.map((c) => (
        <Node key={c.path} node={c} depth={node.name ? depth + 1 : depth} active={active} onSelect={onSelect} />
      ))}
    </div>
  );
};

export const FileTree = ({
  files,
  activePath,
  onSelect,
}: {
  files: ProjectFile[];
  activePath: string;
  onSelect: (path: string) => void;
}) => {
  const tree = useMemo(() => buildTree(files), [files]);

  return (
    <div className="h-full overflow-y-auto p-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold px-2 mb-2">
        Files · {files.length}
      </div>
      {files.length === 0 ? (
        <div className="text-xs text-muted-foreground text-center py-8 px-2">
          No files yet. Use <span className="text-primary">Plan</span> then <span className="text-primary">Generate</span> to create your project.
        </div>
      ) : (
        <Node node={tree} depth={0} active={activePath} onSelect={onSelect} />
      )}
    </div>
  );
};
