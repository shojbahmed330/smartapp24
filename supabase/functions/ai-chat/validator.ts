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

// (i) Validate that every import in `content` resolves:
//   - bare specifiers (no '.' or '/') must be in ALLOWED_PACKAGES
//   - relative specifiers (./ or ../) must point at a file in `allPaths`
// `allPaths` should include the file currently being validated AND every other
// file the project knows about (already-written + planned).
export function validateImports(
  path: string,
  content: string,
  allPaths: string[]
): ValidationError | null {
  if (!/\.(tsx?|jsx?)$/.test(path)) return null;
  const fileMap = new Map<string, true>();
  for (const p of allPaths) fileMap.set(normalizePath(p), true);

  const sources = extractImportSources(content);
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

