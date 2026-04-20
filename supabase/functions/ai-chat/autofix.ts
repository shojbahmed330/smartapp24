// (k) Lightweight ESLint-style auto-fix for AI-generated TSX/TS files.
// Runs in Deno without ESLint (which is Node-only). Applies safe textual fixes:
//   - Add missing semicolons at end of statements that need them
//   - Remove unused named imports (and drop the whole import line if empty)
//   - Strip trailing whitespace
//   - Collapse 3+ consecutive blank lines into 1
//   - Ensure file ends with exactly one newline
//
// Combined with (j) lightweight type check (in typecheck.ts), this catches the
// most common runtime/correctness issues without requiring tsc or eslint.

import * as parser from "https://esm.sh/@babel/parser@7.24.7";

const PARSER_PLUGINS: any[] = ["jsx", "typescript"];

export type AutoFixResult = {
  content: string;
  fixes: string[]; // human-readable list of what was changed
};

// Parse and return the AST, or null on failure (caller should not auto-fix
// files that don't even parse — those go through the syntax-error path).
function tryParse(content: string): any | null {
  try {
    return parser.parse(content, {
      sourceType: "module",
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
      errorRecovery: false,
      plugins: PARSER_PLUGINS,
    });
  } catch {
    return null;
  }
}

// Walk every node in the AST, calling visitor(node) on each.
function walk(node: any, visit: (n: any) => void): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (typeof node.type === "string") visit(node);
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "range" || key === "start" || key === "end") continue;
    walk(node[key], visit);
  }
}

// Collect every Identifier "name" actually used (not just declared).
// We deliberately ignore the `local` of an ImportSpecifier so we can detect unused.
function collectUsedIdentifiers(ast: any): Set<string> {
  const used = new Set<string>();
  walk(ast, (n: any) => {
    if (!n) return;
    // JSX: <Foo /> uses the identifier "Foo"
    if (n.type === "JSXIdentifier" && n.name) used.add(n.name);
    if (n.type === "JSXMemberExpression") {
      // <Foo.Bar /> — root identifier is "Foo"
      let root = n;
      while (root && root.type === "JSXMemberExpression") root = root.object;
      if (root && root.type === "JSXIdentifier" && root.name) used.add(root.name);
    }
    // Generic Identifier — but ONLY if it's a usage, not a declaration.
    // Heuristic: skip if it's the `id` of a declaration node, or `local` of an ImportSpecifier.
    // Easier: include every Identifier name; declarations only matter for the import we're checking.
    // Then we just verify "used count > 1" (one use = the declaration itself).
    if (n.type === "Identifier" && n.name) used.add(n.name);
    // Type references like `: User` — TSTypeReference -> typeName
    if (n.type === "TSTypeReference" && n.typeName) {
      let t = n.typeName;
      while (t && t.type === "TSQualifiedName") t = t.left;
      if (t && t.type === "Identifier" && t.name) used.add(t.name);
    }
  });
  return used;
}

// Count how many times each identifier name appears as an Identifier/JSXIdentifier
// node, INCLUDING the import declaration itself. Used to spot "imported but never referenced".
function countIdentifierOccurrences(ast: any): Map<string, number> {
  const counts = new Map<string, number>();
  const bump = (name: string) => counts.set(name, (counts.get(name) || 0) + 1);
  walk(ast, (n: any) => {
    if (!n) return;
    if ((n.type === "Identifier" || n.type === "JSXIdentifier") && typeof n.name === "string") {
      bump(n.name);
    }
    if (n.type === "TSTypeReference" && n.typeName) {
      let t = n.typeName;
      while (t && t.type === "TSQualifiedName") t = t.left;
      if (t && t.type === "Identifier" && t.name) bump(t.name);
    }
  });
  return counts;
}

// Remove unused named imports from a single import statement.
// Returns the new line, or "" if the entire import should be deleted.
function rewriteImportLine(
  importLine: string,
  unusedNames: Set<string>
): string {
  if (unusedNames.size === 0) return importLine;
  // Match: import [Default,] { a, b as c } [, * as ns] from 'x';
  // We only touch the named-specifier list inside { ... }.
  const namedMatch = importLine.match(/\{([^}]*)\}/);
  let kept: string[] = [];
  let allKept = true;
  if (namedMatch) {
    const inside = namedMatch[1];
    const specs = inside.split(",").map((s) => s.trim()).filter(Boolean);
    for (const spec of specs) {
      // "a" or "a as b" — the LOCAL binding is the part after "as", or the spec itself
      const m = spec.match(/^(\w+)(?:\s+as\s+(\w+))?$/);
      if (!m) {
        kept.push(spec);
        continue;
      }
      const localName = m[2] || m[1];
      if (unusedNames.has(localName)) {
        allKept = false;
        continue;
      }
      kept.push(spec);
    }
  }

  // Rebuild
  let newLine = importLine;
  if (namedMatch) {
    if (kept.length === 0) {
      // Drop the whole "{...}" group (and the comma adjacent to it, if any)
      newLine = newLine.replace(/\s*,\s*\{[^}]*\}/, ""); // ", { ... }"
      newLine = newLine.replace(/\{[^}]*\}\s*,\s*/, ""); // "{ ... }, "
      newLine = newLine.replace(/\{[^}]*\}\s*/, "");     // "{ ... } "
    } else if (!allKept) {
      newLine = newLine.replace(/\{[^}]*\}/, `{ ${kept.join(", ")} }`);
    }
  }

  // If the resulting line has no default, no namespace, and no named imports
  // (e.g. "import  from 'x';"), drop it entirely.
  const stripped = newLine.replace(/^\s*import\s*/, "").replace(/\s*from\s*['"][^'"]+['"]\s*;?\s*$/, "").trim();
  if (stripped === "") return "";
  return newLine;
}

// Add missing semicolons to top-level statements ending on a line.
// Conservative: only adds when the line clearly is a statement and doesn't end with
// `;`, `,`, `{`, `}`, `(`, `=>`, `&&`, `||`, `+`, `-`, `*`, `/`, `?`, `:`, `\``, or a JSX `>`.
const SEMI_SAFE_END = /[;,{}(\[\?:\+\-\*\/&|=`>]\s*(?:\/\/.*)?$/;
function addMissingSemicolons(content: string): { content: string; added: number } {
  const lines = content.split("\n");
  let added = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trimEnd();
    if (!trimmed) continue;
    // Skip lines that are comments, JSX-y, or already terminator-friendly
    const t = trimmed.trim();
    if (t.startsWith("//") || t.startsWith("/*") || t.startsWith("*") || t.endsWith("*/")) continue;
    if (t.startsWith("<") || t.startsWith("{") || t.startsWith("}")) continue;
    if (SEMI_SAFE_END.test(trimmed)) continue;
    // Only add to lines that look like a statement: start with a keyword or identifier
    if (!/^(import|export|const|let|var|return|throw|break|continue|await|yield|delete|void|typeof|[A-Za-z_$])/.test(t)) continue;
    // Don't add to control-flow headers ("if (...)", "while (...)", "for (...)", "function ...")
    if (/^(if|else|for|while|switch|do|try|catch|finally|function|class|interface|type|enum)\b/.test(t)) continue;
    lines[i] = trimmed + ";";
    added++;
  }
  return { content: lines.join("\n"), added };
}

// Strip trailing whitespace, collapse blank-line runs, ensure single trailing newline.
function whitespaceCleanup(content: string): { content: string; changed: boolean } {
  const before = content;
  let out = content
    .split("\n")
    .map((ln) => ln.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\s*$/, "") + "\n";
  return { content: out, changed: out !== before };
}

export function autoFix(path: string, content: string): AutoFixResult {
  const fixes: string[] = [];
  if (!/\.(tsx?|jsx?)$/.test(path)) return { content, fixes };

  let working = content;

  // 1) Whitespace cleanup
  const ws = whitespaceCleanup(working);
  if (ws.changed) {
    working = ws.content;
    fixes.push("trimmed trailing whitespace / collapsed blank lines");
  }

  // 2) Missing semicolons
  const semi = addMissingSemicolons(working);
  if (semi.added > 0) {
    working = semi.content;
    fixes.push(`added ${semi.added} missing semicolon${semi.added === 1 ? "" : "s"}`);
  }

  // 3) Unused named-import removal — needs successful parse
  const ast = tryParse(working);
  if (ast) {
    const counts = countIdentifierOccurrences(ast);
    // For each import declaration, find named specifiers whose local name appears <= 1 times
    // (the only occurrence being the import itself).
    type ImportInfo = {
      lineStart: number; // 1-indexed
      lineEnd: number;
      unused: Set<string>;
    };
    const imports: ImportInfo[] = [];
    walk(ast, (n: any) => {
      if (n?.type !== "ImportDeclaration") return;
      const unused = new Set<string>();
      for (const spec of n.specifiers || []) {
        if (spec.type !== "ImportSpecifier") continue; // skip default + namespace
        const localName = spec.local?.name;
        if (!localName) continue;
        if ((counts.get(localName) || 0) <= 1) unused.add(localName);
      }
      if (unused.size > 0 && n.loc) {
        imports.push({
          lineStart: n.loc.start.line,
          lineEnd: n.loc.end.line,
          unused,
        });
      }
    });

    if (imports.length > 0) {
      const lines = working.split("\n");
      // Process from bottom up so line numbers stay valid
      imports.sort((a, b) => b.lineStart - a.lineStart);
      let removedCount = 0;
      let prunedCount = 0;
      for (const imp of imports) {
        const block = lines.slice(imp.lineStart - 1, imp.lineEnd).join("\n");
        const rewritten = rewriteImportLine(block, imp.unused);
        if (rewritten === "") {
          lines.splice(imp.lineStart - 1, imp.lineEnd - imp.lineStart + 1);
          removedCount++;
        } else if (rewritten !== block) {
          lines.splice(imp.lineStart - 1, imp.lineEnd - imp.lineStart + 1, rewritten);
          prunedCount++;
        }
      }
      if (removedCount > 0) fixes.push(`removed ${removedCount} fully-unused import${removedCount === 1 ? "" : "s"}`);
      if (prunedCount > 0) fixes.push(`pruned unused names from ${prunedCount} import${prunedCount === 1 ? "" : "s"}`);
      working = lines.join("\n");
    }
  }

  // Final whitespace pass after edits
  const ws2 = whitespaceCleanup(working);
  working = ws2.content;

  return { content: working, fixes };
}
