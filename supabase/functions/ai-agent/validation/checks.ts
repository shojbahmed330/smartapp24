// ═══════════════════════════════════════════════════════════════════════════
// VALIDATION — High-level file & project validators
// ───────────────────────────────────────────────────────────────────────────
// Composes the low-level parsers from ./parsers.ts to produce a list of
// ValidationIssue records for a single file (validateFile) or every file in
// the project (validateProject). Used by the run_typecheck / validate_files
// tools and by the post-write auto-verify pass.
// ═══════════════════════════════════════════════════════════════════════════

import type { ToolContext, ValidationIssue } from "../types.ts";
import {
  FORBIDDEN_IMPORT_PATTERNS,
  ALLOWED_BARE_PACKAGES,
  extractImports,
  normalizePath,
  resolveRelativeImport,
  stripStringsAndComments,
  bracketDelta,
  jsxTagDelta,
  requiresDefaultExport,
  isComponentFile,
  scanRuntimeSafety,
} from "./parsers.ts";

export function fileExports(src: string): { named: Set<string>; hasDefault: boolean } {
  const named = new Set<string>();
  let hasDefault = false;
  const namedRe = /export\s+(?:(?:declare\s+)?(?:const|let|var|function|class|interface|type|enum))\s+([A-Za-z_$][\w$]*)/g;
  let m: RegExpExecArray | null;
  while ((m = namedRe.exec(src)) !== null) named.add(m[1]);
  const reExportRe = /export\s*\{([^}]+)\}/g;
  while ((m = reExportRe.exec(src)) !== null) {
    for (const part of m[1].split(",")) {
      const trimmed = part.trim().split(/\s+as\s+/i).pop()?.trim();
      if (trimmed && /^[A-Za-z_$][\w$]*$/.test(trimmed)) named.add(trimmed);
    }
  }
  if (/export\s+default\s/.test(src)) hasDefault = true;
  return { named, hasDefault };
}

export function parseImportNames(stmt: string): { default?: string; named: string[] } {
  const out: { default?: string; named: string[] } = { named: [] };
  // import Foo from '...'
  const def = stmt.match(/^\s*([A-Za-z_$][\w$]*)\s*(?:,|from)/);
  if (def) out.default = def[1];
  // import { A, B as C } from '...'
  const named = stmt.match(/\{([^}]+)\}/);
  if (named) {
    for (const part of named[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/i)[0].trim();
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) out.named.push(name);
    }
  }
  return out;
}

export function validateFile(
  path: string,
  content: string,
  allPaths: Set<string>,
  contentByPath?: Map<string, string>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!/\.(tsx?|jsx?)$/.test(path)) return issues;

  const scrubbed = stripStringsAndComments(content);

  // ── Bracket balance (now string/comment-aware) ─────────────────────────
  const delta = bracketDelta(scrubbed);
  if (delta.round !== 0) {
    issues.push({
      path,
      problem: `Unbalanced parentheses (${delta.round > 0 ? `${delta.round} extra '('` : `${-delta.round} extra ')'`})`,
      severity: "error",
      hint: "Re-read the file and match every '(' with a ')'.",
    });
  }
  if (delta.curly !== 0) {
    issues.push({
      path,
      problem: `Unbalanced braces (${delta.curly > 0 ? `${delta.curly} extra '{'` : `${-delta.curly} extra '}'`})`,
      severity: "error",
      hint: "Re-read the file and match every '{' with a '}'.",
    });
  }
  if (delta.square !== 0) {
    issues.push({
      path,
      problem: `Unbalanced brackets (${delta.square > 0 ? `${delta.square} extra '['` : `${-delta.square} extra ']'`})`,
      severity: "error",
      hint: "Re-read the file and match every '[' with a ']'.",
    });
  }

  // ── JSX tag balance ────────────────────────────────────────────────────
  if (/\.(tsx|jsx)$/.test(path) && /<[A-Za-z]/.test(scrubbed)) {
    const jsxDelta = jsxTagDelta(scrubbed);
    if (jsxDelta !== 0) {
      issues.push({
        path,
        problem: `Possible unclosed JSX tag (open vs close mismatch by ${jsxDelta})`,
        severity: jsxDelta > 0 ? "error" : "warn",
        hint: jsxDelta > 0
          ? "Add the missing `</Tag>` or convert to a self-closing `<Tag />`."
          : "Remove the extra `</Tag>` closing.",
      });
    }
  }

  // ── Default export requirement ─────────────────────────────────────────
  if (requiresDefaultExport(path) && !/export\s+default\s/.test(scrubbed)) {
    issues.push({
      path,
      problem: `Missing \`export default\` (required for ${path})`,
      severity: "error",
      hint: "Add `export default ComponentName;` at the bottom of the file.",
    });
  }

  // ── Imports ────────────────────────────────────────────────────────────
  // Re-extract on the original src so we can see the full statement for
  // named-import parsing.
  const importStmts: { spec: string; stmt: string }[] = [];
  const importRe = /(?:^|\n)\s*import\s[^\n]*?from\s*['"]([^'"]+)['"];?|(?:^|\n)\s*import\s*['"]([^'"]+)['"];?/g;
  let im: RegExpExecArray | null;
  while ((im = importRe.exec(content)) !== null) {
    importStmts.push({ spec: im[1] || im[2], stmt: im[0] });
  }

  for (const { spec, stmt } of importStmts) {
    // Forbidden first
    let forbidden = false;
    for (const f of FORBIDDEN_IMPORT_PATTERNS) {
      if (f.pattern.test(spec)) {
        issues.push({
          path,
          problem: `Forbidden import "${spec}" — ${f.reason}`,
          severity: "error",
          hint: f.hint,
        });
        forbidden = true;
        break;
      }
    }
    if (forbidden) continue;

    if (spec.startsWith(".")) {
      const r = resolveRelativeImport(normalizePath(path), spec, allPaths);
      if (!r.ok) {
        issues.push({
          path,
          problem: `Unresolved import "${spec}" — no matching file in project`,
          severity: "error",
          hint: "Either create the missing file or fix the import path. Use list_files first if unsure.",
        });
        continue;
      }
      // Cross-file export validation when we have the target's content
      if (r.resolved && contentByPath?.has(r.resolved)) {
        const targetSrc = contentByPath.get(r.resolved)!;
        const exports = fileExports(targetSrc);
        const want = parseImportNames(stmt);
        if (want.default && !exports.hasDefault) {
          issues.push({
            path,
            problem: `Imports default from "${spec}" but that file has no \`export default\``,
            severity: "error",
            hint: `Add \`export default ${want.default};\` to ${r.resolved}, or switch to a named import.`,
          });
        }
        for (const n of want.named) {
          if (!exports.named.has(n)) {
            issues.push({
              path,
              problem: `Imports \`${n}\` from "${spec}" but it isn't exported there`,
              severity: "error",
              hint: `Add \`export const ${n} = …\` (or \`export function ${n}\`) in ${r.resolved}.`,
            });
          }
        }
      }
    } else {
      // Bare module — must be in the allowed set
      if (!ALLOWED_BARE_PACKAGES.has(spec)) {
        issues.push({
          path,
          problem: `Unknown package "${spec}" — not in the allowed import set`,
          severity: "error",
          hint: `Allowed packages: ${[...ALLOWED_BARE_PACKAGES].slice(0, 6).join(", ")}, … . Use a relative import or remove this dependency.`,
        });
      }
    }
  }

  // ── Runtime-safety scan (only for component files) ─────────────────────
  if (isComponentFile(path, content)) {
    for (const w of scanRuntimeSafety(scrubbed)) {
      issues.push({ ...w, path });
    }
  }

  return issues;
}

export async function validateProject(
  ctx: ToolContext,
  filterPaths?: string[],
): Promise<{ ok: boolean; issues: ValidationIssue[]; checked: number }> {
  const { data, error } = await ctx.supabase
    .from("project_files")
    .select("path, content")
    .eq("project_id", ctx.projectId);
  if (error) return { ok: false, issues: [{ path: "*", problem: error.message, severity: "error" }], checked: 0 };

  const rows = (data ?? []) as { path: string; content: string }[];
  const allPaths = new Set(rows.map((r) => normalizePath(r.path)));
  // Index for cross-file export resolution.
  const contentByPath = new Map(rows.map((r) => [normalizePath(r.path), r.content]));
  const filterSet = filterPaths
    ? new Set(filterPaths.map((p) => normalizePath(p)))
    : null;

  const issues: ValidationIssue[] = [];
  let checked = 0;
  for (const row of rows) {
    const norm = normalizePath(row.path);
    if (filterSet && !filterSet.has(norm)) continue;
    checked++;
    issues.push(...validateFile(row.path, row.content, allPaths, contentByPath));
  }
  // Errors first, warns last — agent always sees the must-fix items at top.
  issues.sort((a, b) => {
    const sa = a.severity === "warn" ? 1 : 0;
    const sb = b.severity === "warn" ? 1 : 0;
    return sa - sb;
  });
  return { ok: issues.filter((i) => i.severity !== "warn").length === 0, issues, checked };
}

// ═══════════════════════════════════════════════════════════════════════════
// AUTO-FIX ENGINE (Phase 7 — Self-Healing / Self-Correction)
// ───────────────────────────────────────────────────────────────────────────
// Deterministic, side-effect-free transforms that resolve the most common
// classes of build/typecheck failures BEFORE asking the LLM to retry. Every
// fix is small, safe, and reversible. Each pass returns a list of human-
// readable fix descriptions so the agent can learn what was repaired.
//
// Categories handled:
//   1. Missing imports        — lucide-react icons + React hooks used in JSX/TSX
//   2. Forbidden imports      — @/ alias → relative path (when target resolvable)
//   3. Missing default export — auto-append for App/screens when a clear
//                               component identifier exists
//   4. Duplicate imports      — collapse two `import {x} from 'y'` lines
//   5. Stripped junk          — remove dangling `// ... rest of file` markers
// ═══════════════════════════════════════════════════════════════════════════

// All single-word PascalCase exports of `lucide-react` (subset — top ~250 most
// common icons). If the LLM uses an icon name not in this list, we leave it
