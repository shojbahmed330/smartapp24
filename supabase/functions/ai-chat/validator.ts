// Pre-validates AI-generated TSX/TS code by parsing with Babel.
// (h) Real AST parser validation — catches 100% of syntax errors before write.
// (i) Import resolution check — verifies every local import resolves to a real file
//     and every package import is in the allow-list.

import * as parser from "https://esm.sh/@babel/parser@7.24.7";

export type ValidationError = {
  message: string;       // human-readable error
  line?: number;
  column?: number;
  snippet?: string;      // ~3 lines of code around the error
  kind?: "syntax" | "import";
};

const PARSER_PLUGINS: any[] = ["jsx", "typescript"];

// Packages the preview runtime ships with. Anything else = unresolved import.
const ALLOWED_PACKAGES = new Set([
  "react",
  "react-dom",
  "react-dom/client",
  "lucide-react",
  "framer-motion",
]);

const CODE_EXTS = [".tsx", ".ts", ".jsx", ".js"];

export function validateCode(path: string, content: string): ValidationError | null {
  // Skip non-code files
  if (!/\.(tsx?|jsx?)$/.test(path)) return null;
  if (!content || content.trim().length === 0) {
    return { message: "File is empty.", kind: "syntax" };
  }

  try {
    parser.parse(content, {
      sourceType: "module",
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
      errorRecovery: false,
      plugins: PARSER_PLUGINS,
    });
    return null;
  } catch (e: any) {
    const loc = e?.loc;
    const line: number | undefined = loc?.line;
    const column: number | undefined = loc?.column;
    let snippet = "";
    if (typeof line === "number") {
      const lines = content.split("\n");
      const start = Math.max(0, line - 3);
      const end = Math.min(lines.length, line + 2);
      snippet = lines
        .slice(start, end)
        .map((ln, i) => {
          const n = start + i + 1;
          const marker = n === line ? ">>" : "  ";
          return `${marker} ${String(n).padStart(4)} | ${ln}`;
        })
        .join("\n");
    }
    return {
      message: e?.message || "Syntax error",
      line,
      column,
      snippet,
      kind: "syntax",
    };
  }
}

// Extract every import/export source string from a parsed file using a tiny regex pass.
// Regex is fine here — by this point the file has already passed full Babel parsing,
// so import statements are syntactically well-formed. We just want the strings.
export function extractImportSources(content: string): { source: string; line: number }[] {
  const out: { source: string; line: number }[] = [];
  const lines = content.split("\n");
  // Matches: import ... from 'x'; import 'x'; export ... from 'x';
  const re = /^\s*(?:import|export)\b[\s\S]*?from\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm;
  // Easier line-by-line scan to keep accurate line numbers.
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    // dynamic import('x')
    const dyn = ln.match(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/);
    if (dyn) out.push({ source: dyn[1], line: i + 1 });
    // single-line import / re-export
    const m1 = ln.match(/^\s*(?:import|export)[\s\S]*?from\s*['"]([^'"]+)['"]/);
    if (m1) {
      out.push({ source: m1[1], line: i + 1 });
      continue;
    }
    // bare side-effect: import 'x';
    const m2 = ln.match(/^\s*import\s*['"]([^'"]+)['"]/);
    if (m2) out.push({ source: m2[1], line: i + 1 });
  }
  // Handle multi-line imports too, e.g.
  //   import {
  //     a, b
  //   } from './foo';
  // The line-by-line scan above misses these. Run a global regex as backup,
  // and approximate the line by counting newlines up to the match index.
  re.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = re.exec(content)); ) {
    const src = m[1] || m[2];
    if (!src) continue;
    if (out.some((o) => o.source === src)) continue;
    const line = content.slice(0, m.index).split("\n").length;
    out.push({ source: src, line });
  }
  return out;
}

// Normalize a path: collapse '.' / '..' segments. No leading slash semantics —
// callers should pass an absolute-style path starting with '/'.
function normalizePath(p: string): string {
  const parts: string[] = [];
  for (const seg of p.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return "/" + parts.join("/");
}

function dirname(p: string): string {
  const i = p.lastIndexOf("/");
  return i <= 0 ? "/" : p.slice(0, i);
}

// Try to resolve a relative specifier against the project's file map.
// Tries: exact, with each code extension, and as /index.{ext}.
function resolveLocal(
  fromPath: string,
  spec: string,
  fileMap: Map<string, true>
): string | null {
  const base = normalizePath(dirname(fromPath) + "/" + spec);
  if (fileMap.has(base)) return base;
  for (const ext of CODE_EXTS) {
    if (fileMap.has(base + ext)) return base + ext;
  }
  for (const ext of CODE_EXTS) {
    if (fileMap.has(base + "/index" + ext)) return base + "/index" + ext;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Named-export awareness
// ─────────────────────────────────────────────────────────────────────────────
// We don't just want to know that `./bar` exists — we want to know which names
// it exports, so an `import { Foo } from './bar'` that targets a non-existent
// `Foo` fails fast (instead of crashing at runtime with "Foo is not defined").
//
// `extractExportedNames(content)` walks the AST and returns:
//   { names: Set<string>, hasDefault: boolean, hasStarReexport: boolean }
//
// `hasStarReexport` (e.g. `export * from './x'`) tells us we cannot prove what
// is/isn't exported — so we MUST skip the named-import check (avoid false
// positives). Same when a file fails to parse: skip rather than misreport.

export type ExportInfo = { names: Set<string>; hasDefault: boolean; hasStarReexport: boolean };

export function extractExportedNames(content: string): ExportInfo {
  const info: ExportInfo = { names: new Set(), hasDefault: false, hasStarReexport: false };
  if (!content || content.trim().length === 0) return info;

  let ast: any;
  try {
    ast = parser.parse(content, {
      sourceType: "module",
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
      errorRecovery: true,
      plugins: PARSER_PLUGINS,
    });
  } catch {
    // If we can't parse it, conservatively act as if it might export anything.
    info.hasStarReexport = true;
    return info;
  }

  const body: any[] = ast?.program?.body ?? [];
  for (const node of body) {
    if (!node) continue;
    const t = node.type;

    if (t === "ExportDefaultDeclaration") {
      info.hasDefault = true;
      continue;
    }

    if (t === "ExportAllDeclaration") {
      // export * from "./x"  →  unknown re-export surface.
      // export * as Ns from "./x" exports the namespace name.
      if (node.exported?.name) info.names.add(node.exported.name);
      else info.hasStarReexport = true;
      continue;
    }

    if (t === "ExportNamedDeclaration") {
      // export { a, b as c } from "./x";   or   export { a, b };
      if (Array.isArray(node.specifiers)) {
        for (const s of node.specifiers) {
          const exportedName = s?.exported?.name;
          if (exportedName) info.names.add(exportedName);
        }
      }
      // export const a = …;  export function foo() {} ;  export class Bar {} ;
      const decl = node.declaration;
      if (decl) {
        if (decl.type === "VariableDeclaration") {
          for (const d of decl.declarations || []) {
            collectIdsFromPattern(d.id, info.names);
          }
        } else if (
          decl.type === "FunctionDeclaration" ||
          decl.type === "ClassDeclaration" ||
          decl.type === "TSInterfaceDeclaration" ||
          decl.type === "TSTypeAliasDeclaration" ||
          decl.type === "TSEnumDeclaration"
        ) {
          if (decl.id?.name) info.names.add(decl.id.name);
        }
      }
    }
  }
  return info;
}

function collectIdsFromPattern(node: any, out: Set<string>) {
  if (!node) return;
  if (node.type === "Identifier") {
    out.add(node.name);
    return;
  }
  if (node.type === "ObjectPattern") {
    for (const prop of node.properties || []) {
      if (prop.type === "RestElement") collectIdsFromPattern(prop.argument, out);
      else collectIdsFromPattern(prop.value ?? prop.key, out);
    }
    return;
  }
  if (node.type === "ArrayPattern") {
    for (const el of node.elements || []) collectIdsFromPattern(el, out);
    return;
  }
  if (node.type === "AssignmentPattern") {
    collectIdsFromPattern(node.left, out);
    return;
  }
  if (node.type === "RestElement") collectIdsFromPattern(node.argument, out);
}

// Pull the imported binding names out of a single import statement so we can
// validate them against the resolved file's exports.
//   import Foo from './x'                → [{ name: "default", local: "Foo" }]
//   import * as Ns from './x'            → [{ name: "*", local: "Ns" }]
//   import { a, b as c } from './x'      → [{ name: "a" }, { name: "b", local: "c" }]
//   import Foo, { a } from './x'         → both
//   import './x'                          → []
type ImportBinding = { name: string; local?: string };
function parseImportBindings(line: string): ImportBinding[] {
  // Strip comments / whitespace at the front.
  const m = line.match(/import\s+([\s\S]*?)\s+from\s*['"][^'"]+['"]/);
  if (!m) return [];
  const clause = m[1].trim();
  const out: ImportBinding[] = [];

  // default + named:    Foo, { a, b as c }
  // default + ns:       Foo, * as Ns
  // namespace:          * as Ns
  // named only:         { a, b as c }
  // default only:       Foo
  let rest = clause;

  // Default specifier (must be first, no braces/star)
  const defMatch = rest.match(/^([A-Za-z_$][\w$]*)\s*(,\s*)?/);
  if (defMatch && !rest.startsWith("{") && !rest.startsWith("*")) {
    out.push({ name: "default", local: defMatch[1] });
    rest = rest.slice(defMatch[0].length).trim();
  }

  // Namespace specifier
  const nsMatch = rest.match(/^\*\s*as\s+([A-Za-z_$][\w$]*)/);
  if (nsMatch) {
    out.push({ name: "*", local: nsMatch[1] });
    rest = rest.slice(nsMatch[0].length).trim().replace(/^,/, "").trim();
  }

  // Named specifiers
  const namedMatch = rest.match(/^\{([\s\S]*)\}$/);
  if (namedMatch) {
    const inner = namedMatch[1];
    for (const raw of inner.split(",")) {
      const piece = raw.trim();
      if (!piece) continue;
      // skip pure-type imports like:  type Foo  /  Foo as type Bar  is rare.
      const cleaned = piece.replace(/^type\s+/, "");
      const asMatch = cleaned.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (asMatch) {
        out.push({ name: asMatch[1], local: asMatch[2] });
      } else {
        const bare = cleaned.match(/^([A-Za-z_$][\w$]*)$/);
        if (bare) out.push({ name: bare[1], local: bare[1] });
      }
    }
  }

  return out;
}

// (i) Validate that every import in `content` resolves:
//   - bare specifiers (no '.' or '/') must be in ALLOWED_PACKAGES
//   - relative specifiers (./ or ../) must point at a file in `allPaths`
//   - NEW: named imports from local files must match an actual export
//
// `allPaths` is required (file-existence check). `fileContents` is OPTIONAL —
// when supplied (path → content map), we additionally verify that named
// bindings (e.g. `import { Foo } from './bar'`) exist in `bar`'s exports.
// Without it, only existence is checked (unchanged behaviour).
//
// Type-only imports (`import type { … }`) are skipped for the named-export
// check since TS strips them at compile time and they often reference
// type-only names that erase to nothing at runtime.
export function validateImports(
  path: string,
  content: string,
  allPaths: string[],
  fileContents?: Map<string, string>
): ValidationError | null {
  if (!/\.(tsx?|jsx?)$/.test(path)) return null;
  const fileMap = new Map<string, true>();
  for (const p of allPaths) fileMap.set(normalizePath(p), true);

  const sources = extractImportSources(content);
  const lines = content.split("\n");

  // Cache parsed exports per file so we don't re-parse the same neighbour for
  // every named import in the current file.
  const exportCache = new Map<string, ExportInfo>();
  const getExports = (resolvedPath: string): ExportInfo | null => {
    if (!fileContents) return null;
    if (exportCache.has(resolvedPath)) return exportCache.get(resolvedPath)!;
    const src = fileContents.get(resolvedPath);
    if (typeof src !== "string") return null;
    const info = extractExportedNames(src);
    exportCache.set(resolvedPath, info);
    return info;
  };

  for (const { source, line } of sources) {
    if (source.startsWith("./") || source.startsWith("../") || source.startsWith("/")) {
      // Local relative or absolute import
      const fromPath = normalizePath(path);
      const resolved = source.startsWith("/")
        ? (() => {
            const norm = normalizePath(source);
            if (fileMap.has(norm)) return norm;
            for (const ext of CODE_EXTS) if (fileMap.has(norm + ext)) return norm + ext;
            for (const ext of CODE_EXTS) if (fileMap.has(norm + "/index" + ext)) return norm + "/index" + ext;
            return null;
          })()
        : resolveLocal(fromPath, source, fileMap);
      if (!resolved) {
        return {
          message: `Unresolved local import "${source}" — no matching file found in project.`,
          line,
          kind: "import",
        };
      }

      // ─── Named-export verification ───────────────────────────────────────
      // Only run when we have file contents and the import line is NOT a
      // type-only import. Skip if the resolved file has `export * from …`
      // (we can't see through it without resolving its re-exports too).
      const importLine = lines[line - 1] ?? "";
      const isTypeOnly = /^\s*import\s+type\b/.test(importLine);
      if (isTypeOnly) continue;

      const exportInfo = getExports(resolved);
      if (!exportInfo) continue; // no content map provided → skip
      if (exportInfo.hasStarReexport) continue;

      const bindings = parseImportBindings(importLine);
      for (const b of bindings) {
        if (b.name === "*") continue; // namespace import — always OK
        if (b.name === "default") {
          if (!exportInfo.hasDefault) {
            return {
              message: `Module "${source}" has no default export, but is imported as default (\`${b.local ?? "default"}\`).`,
              line,
              kind: "import",
            };
          }
          continue;
        }
        if (!exportInfo.names.has(b.name)) {
          // Suggest a near-match if there's an obvious typo target.
          const hint = nearest(b.name, [...exportInfo.names]);
          const did = hint ? ` Did you mean \`${hint}\`?` : "";
          const all = [...exportInfo.names].slice(0, 8).join(", ") || "(none)";
          return {
            message: `"${b.name}" is not exported by "${source}".${did} Available exports: ${all}.`,
            line,
            kind: "import",
          };
        }
      }
    } else {
      // Bare package specifier (allow subpaths like "lucide-react/icons/x")
      const root = source.split("/")[0];
      const isScoped = source.startsWith("@");
      const pkg = isScoped ? source.split("/").slice(0, 2).join("/") : root;
      if (!ALLOWED_PACKAGES.has(source) && !ALLOWED_PACKAGES.has(pkg)) {
        return {
          message: `Disallowed package import "${source}". Only allowed: ${[...ALLOWED_PACKAGES].join(", ")}.`,
          line,
          kind: "import",
        };
      }
    }
  }
  return null;
}

// Cheap Levenshtein-style "did you mean" — returns the closest name within
// edit distance 2, or null if none qualify.
function nearest(target: string, candidates: string[]): string | null {
  let best: { name: string; d: number } | null = null;
  for (const c of candidates) {
    const d = editDistance(target.toLowerCase(), c.toLowerCase());
    if (d <= 2 && (!best || d < best.d)) best = { name: c, d };
  }
  return best?.name ?? null;
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

// ============================================================================
// (smoke) Virtual Smoke Test — AST-based null-safety scan
// ============================================================================
// Walks the Babel AST, tracks variable shapes through scopes, and flags
// `.map/.filter/.toFixed/.length` etc. on identifiers we cannot prove are
// arrays/numbers/strings AND aren't guarded by `?.` / `?? []` / `Array.isArray`.
//
// The previous regex implementation lived inline here. It false-positived on
// safe code (member chains, computed access, ternaries) and missed real bugs
// (e.g. `obj.deepArr.map()` where `deepArr` is undefined). The full AST walker
// lives in ./nullSafetyCheck.ts; this module re-exports it under the same name
// + type for backward compatibility with any caller that imports from here.

export type { SmokeIssue } from "./nullSafetyCheck.ts";
export { runtimeSmokeCheckAst as runtimeSmokeCheck } from "./nullSafetyCheck.ts";

