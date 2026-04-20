// (r) File summaries — extract a compact "what this file exposes" view
// instead of dumping full content into AI prompts. This keeps the context
// window focused on the CURRENT file being written/edited and prevents the
// model from getting confused by unrelated noise.
//
// A summary captures:
//   - imports the file uses (so we know its dependencies)
//   - exported symbols (names, kind: default/named, type: component/function/const/type)
//   - top-level component prop signatures (so other files can call them correctly)
//   - mock-data shape (array name + sample item keys) for /data/ files
//
// We do this with a regex-based scan rather than a full AST walk: it's
// dependency-free, runs in Deno without bundling, and is good enough for
// the small, hand-written files we generate.

export type FileSummary = {
  path: string;
  imports: string[]; // raw import sources, e.g. './components/Card'
  exports: ExportInfo[];
  mockData?: { name: string; sampleKeys: string[]; itemCount?: number };
};

export type ExportInfo = {
  name: string;
  kind: "default" | "named";
  type: "component" | "function" | "const" | "type" | "interface" | "enum" | "unknown";
  signature?: string; // for components: prop type; for functions: param list
};

const IMPORT_RE = /import\s+(?:[\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g;
const SIDE_EFFECT_IMPORT_RE = /import\s+['"]([^'"]+)['"]/g;

// Detect the prop type of a default-exported component.
// Handles: export default function Foo({...}: Props) {...}
//          export default function Foo(props: Props) {...}
//          export default ({...}: Props) => ...
function extractPropSignature(content: string, componentName: string): string | undefined {
  // Try function form first
  const fnRe = new RegExp(
    `function\\s+${componentName}\\s*\\(([^)]*)\\)`,
    "m"
  );
  const fnMatch = content.match(fnRe);
  if (fnMatch) {
    const params = fnMatch[1].trim();
    return params.length > 0 ? params : "()";
  }
  // Arrow form: const Foo = (props: X) => or const Foo: FC<X> = (...) =>
  const arrowRe = new RegExp(
    `(?:const|let)\\s+${componentName}\\s*(?::[^=]+)?=\\s*\\(([^)]*)\\)\\s*=>`,
    "m"
  );
  const arrowMatch = content.match(arrowRe);
  if (arrowMatch) {
    const params = arrowMatch[1].trim();
    return params.length > 0 ? params : "()";
  }
  return undefined;
}

function isComponentName(name: string): boolean {
  return /^[A-Z]/.test(name);
}

// Detect mock-data exports in /data/ files: `export const PRODUCTS = [{...}, ...]`
function extractMockData(content: string): FileSummary["mockData"] | undefined {
  const re = /export\s+const\s+([A-Z_][A-Z0-9_]*)\s*(?::\s*[^=]+)?=\s*\[\s*\{([\s\S]*?)\}/m;
  const m = content.match(re);
  if (!m) return undefined;
  const name = m[1];
  const firstObj = m[2];
  // Pull top-level keys from the first object literal (best-effort, ignores nested objects)
  const keyRe = /(?:^|,|\n)\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*:/g;
  const keys: string[] = [];
  let km: RegExpExecArray | null;
  while ((km = keyRe.exec(firstObj)) !== null) {
    if (!keys.includes(km[1])) keys.push(km[1]);
    if (keys.length >= 8) break;
  }
  // Rough count of items in the array
  const arrMatch = content.match(new RegExp(`export\\s+const\\s+${name}\\s*(?::\\s*[^=]+)?=\\s*\\[([\\s\\S]*?)\\];`, "m"));
  let itemCount: number | undefined;
  if (arrMatch) {
    // Count top-level "{" balanced — cheap heuristic: count "{ id" or "{\n"
    const body = arrMatch[1];
    let depth = 0;
    let count = 0;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (ch === "{") {
        if (depth === 0) count++;
        depth++;
      } else if (ch === "}") depth--;
    }
    itemCount = count;
  }
  return { name, sampleKeys: keys, itemCount };
}

export function summarizeFile(path: string, content: string): FileSummary {
  const imports: string[] = [];
  let m: RegExpExecArray | null;
  IMPORT_RE.lastIndex = 0;
  while ((m = IMPORT_RE.exec(content)) !== null) {
    if (!imports.includes(m[1])) imports.push(m[1]);
  }
  SIDE_EFFECT_IMPORT_RE.lastIndex = 0;
  while ((m = SIDE_EFFECT_IMPORT_RE.exec(content)) !== null) {
    if (!imports.includes(m[1])) imports.push(m[1]);
  }

  const exports: ExportInfo[] = [];

  // export default function Name(...) {}
  const defFnRe = /export\s+default\s+function\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
  while ((m = defFnRe.exec(content)) !== null) {
    const name = m[1];
    exports.push({
      name,
      kind: "default",
      type: isComponentName(name) ? "component" : "function",
      signature: extractPropSignature(content, name),
    });
  }
  // export default Name; (ref to a previously declared symbol)
  const defRefRe = /export\s+default\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*;/g;
  while ((m = defRefRe.exec(content)) !== null) {
    const name = m[1];
    if (exports.some((e) => e.kind === "default")) continue;
    exports.push({
      name,
      kind: "default",
      type: isComponentName(name) ? "component" : "unknown",
      signature: extractPropSignature(content, name),
    });
  }
  // export default (props) => ...   (anonymous arrow — fallback)
  if (
    !exports.some((e) => e.kind === "default") &&
    /export\s+default\s+\(/.test(content)
  ) {
    exports.push({ name: "(anonymous)", kind: "default", type: "component" });
  }

  // export function Name(...) {}
  const namedFnRe = /export\s+function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(([^)]*)\)/g;
  while ((m = namedFnRe.exec(content)) !== null) {
    const name = m[1];
    exports.push({
      name,
      kind: "named",
      type: isComponentName(name) ? "component" : "function",
      signature: m[2].trim() || "()",
    });
  }
  // export const Name = ...
  const namedConstRe = /export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=/g;
  while ((m = namedConstRe.exec(content)) !== null) {
    const name = m[1];
    if (exports.some((e) => e.name === name)) continue;
    const sig = isComponentName(name) ? extractPropSignature(content, name) : undefined;
    exports.push({
      name,
      kind: "named",
      type: isComponentName(name) ? "component" : "const",
      signature: sig,
    });
  }
  // export type / interface / enum
  const typeRe = /export\s+(type|interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
  while ((m = typeRe.exec(content)) !== null) {
    exports.push({
      name: m[2],
      kind: "named",
      type: m[1] as "type" | "interface" | "enum",
    });
  }

  const mockData = path.includes("/data/") || /\/mock/i.test(path)
    ? extractMockData(content)
    : undefined;

  return { path, imports, exports, mockData };
}

// Render a summary as compact text suitable for an AI prompt.
export function renderSummary(s: FileSummary): string {
  const lines: string[] = [];
  lines.push(`📄 ${s.path}`);
  if (s.imports.length > 0) {
    const localImports = s.imports.filter((i) => i.startsWith(".") || i.startsWith("/"));
    const pkgImports = s.imports.filter((i) => !i.startsWith(".") && !i.startsWith("/"));
    if (pkgImports.length > 0) lines.push(`   imports (pkg): ${pkgImports.join(", ")}`);
    if (localImports.length > 0) lines.push(`   imports (local): ${localImports.join(", ")}`);
  }
  if (s.exports.length === 0) {
    lines.push(`   exports: (none detected)`);
  } else {
    for (const e of s.exports) {
      const kind = e.kind === "default" ? "default" : "named";
      const sig = e.signature ? ` (${e.signature})` : "";
      lines.push(`   ${kind} ${e.type} ${e.name}${sig}`);
    }
  }
  if (s.mockData) {
    const count = s.mockData.itemCount != null ? `${s.mockData.itemCount} items` : "array";
    lines.push(`   mock: ${s.mockData.name} — ${count}, keys: ${s.mockData.sampleKeys.join(", ")}`);
  }
  return lines.join("\n");
}

export function renderSummaries(files: { path: string; content: string }[]): string {
  if (!files || files.length === 0) return "(no files)";
  return files.map((f) => renderSummary(summarizeFile(f.path, f.content))).join("\n\n");
}

// (t) Project state snapshot — a compact "you are here" block to prepend to
// per-file generation prompts. Includes:
//   - file tree (paths only, grouped)
//   - progress counter (N/M files written this session)
//   - recent validation errors (last few failed files with their error messages)
export type RecentError = { path: string; message: string; line?: number };

export function buildStateSnapshot(opts: {
  allPlannedPaths: string[];
  writtenPaths: string[];
  existingPaths: string[];
  currentPath: string;
  totalFiles: number;
  fileIndex: number; // 0-based
  recentErrors: RecentError[];
}): string {
  const { allPlannedPaths, writtenPaths, existingPaths, currentPath, totalFiles, fileIndex, recentErrors } = opts;

  const writtenSet = new Set(writtenPaths);
  const existingSet = new Set(existingPaths);

  // Group paths by top-level folder for readability
  const byFolder = new Map<string, string[]>();
  const allPaths = new Set<string>([...allPlannedPaths, ...existingPaths, ...writtenPaths]);
  for (const p of allPaths) {
    const parts = p.split("/").filter(Boolean);
    const folder = parts.length > 2 ? `/${parts[0]}/${parts[1]}` : `/${parts[0] ?? ""}`;
    if (!byFolder.has(folder)) byFolder.set(folder, []);
    byFolder.get(folder)!.push(p);
  }
  const treeLines: string[] = [];
  const folders = Array.from(byFolder.keys()).sort();
  for (const folder of folders) {
    treeLines.push(`  ${folder}/`);
    for (const p of byFolder.get(folder)!.sort()) {
      const status = p === currentPath ? "👉" : writtenSet.has(p) ? "✅" : existingSet.has(p) ? "📁" : "🕐";
      treeLines.push(`    ${status} ${p.split("/").pop()}`);
    }
  }

  const errorBlock =
    recentErrors.length === 0
      ? "  (none — clean run so far)"
      : recentErrors
          .slice(-3)
          .map((e) => `  ❌ ${e.path.split("/").pop()}${e.line ? `:${e.line}` : ""} — ${e.message.slice(0, 120)}`)
          .join("\n");

  return `═══ PROJECT STATE SNAPSHOT ═══
Progress: file ${fileIndex + 1} of ${totalFiles}  |  written: ${writtenPaths.length}  |  current: ${currentPath}

File tree (👉 current  ✅ written  📁 existing  🕐 planned):
${treeLines.join("\n")}

Recent validation errors (avoid repeating these patterns):
${errorBlock}
═══ END SNAPSHOT ═══

`;
}
