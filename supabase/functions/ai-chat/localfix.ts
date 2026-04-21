// (Layer 1) Aggressive LOCAL syntax repair — runs BEFORE any AI call.
// Goal: fix the most common AI-generated syntax mistakes for free, so we
// burn 0 tokens on issues a few lines of regex/AST work can solve.
//
// Each fix is conservative: it only applies when the change is unambiguous
// and provably moves the file CLOSER to parsing. After every fix we re-parse
// and accept it only if (a) it now parses, OR (b) the parse error moved
// further down the file (= we made progress, didn't break something earlier).
//
// Fixes implemented:
//   1) Inject `import React from "react"` when JSX is used but React isn't imported.
//   2) Append `export default <Component>` when a top-level component exists but
//      no default export is present.
//   3) Auto-close unbalanced JSX tags at end of file (best-effort).
//   4) Balance trailing braces / parens / brackets (append missing closers).
//   5) Close unterminated template literals / strings on the offending line.
//   6) Convert obvious typos:  `class=` → `className=`,  `for=` → `htmlFor=`.
//
// Public API: `localSyntaxFix(path, content) → { content, fixes[], parsed }`

import * as parser from "https://esm.sh/@babel/parser@7.24.7";

const PARSER_PLUGINS: any[] = ["jsx", "typescript"];

export type LocalFixResult = {
  content: string;
  fixes: string[];
  parsed: boolean; // does the FINAL content parse cleanly?
};

// Try to parse; return location + message so we can compare progress between attempts.
function tryParse(content: string): { ok: boolean; errLine: number; errMessage?: string } {
  try {
    parser.parse(content, {
      sourceType: "module",
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
      errorRecovery: false,
      plugins: PARSER_PLUGINS,
    });
    return { ok: true, errLine: Infinity };
  } catch (e: any) {
    return { ok: false, errLine: e?.loc?.line ?? 0, errMessage: e?.message ?? "" };
  }
}

// Apply a candidate fix; keep it only if it improves the parse (later error line or fully parses).
function applyIfImproves(
  before: string,
  after: string,
  beforeRes: { ok: boolean; errLine: number }
): { content: string; res: { ok: boolean; errLine: number }; improved: boolean } {
  if (after === before) return { content: before, res: beforeRes, improved: false };
  const afterRes = tryParse(after);
  if (afterRes.ok) return { content: after, res: afterRes, improved: true };
  if (afterRes.errLine > beforeRes.errLine) {
    return { content: after, res: afterRes, improved: true };
  }
  return { content: before, res: beforeRes, improved: false };
}

// ─── Fix 1: inject React import when JSX is used ──────────────────────────────
function injectReactImport(content: string): { content: string; changed: boolean } {
  // Has JSX?
  const hasJSX = /<[A-Za-z][\w.]*(\s[^<>]*)?\/?>/.test(content) || /<\/[A-Za-z]/.test(content);
  if (!hasJSX) return { content, changed: false };
  // Already imports React (default or namespace)?
  if (/import\s+React(\s*,|\s+from)/m.test(content)) return { content, changed: false };
  if (/import\s+\*\s+as\s+React\s+from/m.test(content)) return { content, changed: false };
  // Insert at top, after any leading comment block or "use client" directive.
  const lines = content.split("\n");
  let insertAt = 0;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t === "" || t.startsWith("//") || t.startsWith("/*") || t.startsWith("*") || t.endsWith("*/")) {
      insertAt = i + 1;
      continue;
    }
    if (/^["']use [a-z]+["'];?/.test(t)) {
      insertAt = i + 1;
      continue;
    }
    break;
  }
  lines.splice(insertAt, 0, `import React from "react";`);
  return { content: lines.join("\n"), changed: true };
}

// ─── Fix 2: append default export when missing ────────────────────────────────
function ensureDefaultExport(content: string): { content: string; changed: boolean } {
  if (/export\s+default\s+/m.test(content)) return { content, changed: false };
  // Find a top-level component candidate: `function Foo(` or `const Foo = (` returning JSX.
  const fnMatch = content.match(/(?:^|\n)\s*(?:export\s+)?function\s+([A-Z][A-Za-z0-9_]*)\s*\(/);
  const constMatch = content.match(/(?:^|\n)\s*(?:export\s+)?const\s+([A-Z][A-Za-z0-9_]*)\s*[:=]/);
  const name = fnMatch?.[1] ?? constMatch?.[1];
  if (!name) return { content, changed: false };
  const trimmed = content.replace(/\s*$/, "");
  return { content: trimmed + `\n\nexport default ${name};\n`, changed: true };
}

// ─── Fix 3: balance trailing braces / parens / brackets ───────────────────────
// Counts, ignoring strings / template literals / comments. Appends missing closers.
function balanceBrackets(content: string): { content: string; changed: boolean } {
  let depthCurly = 0, depthParen = 0, depthSquare = 0;
  let i = 0;
  const n = content.length;
  while (i < n) {
    const c = content[i];
    const c2 = content[i + 1];
    // line comment
    if (c === "/" && c2 === "/") { while (i < n && content[i] !== "\n") i++; continue; }
    // block comment
    if (c === "/" && c2 === "*") { i += 2; while (i < n && !(content[i] === "*" && content[i + 1] === "/")) i++; i += 2; continue; }
    // strings
    if (c === '"' || c === "'") {
      const q = c; i++;
      while (i < n && content[i] !== q) { if (content[i] === "\\") i++; i++; }
      i++; continue;
    }
    // template literal
    if (c === "`") {
      i++;
      while (i < n && content[i] !== "`") {
        if (content[i] === "\\") { i += 2; continue; }
        if (content[i] === "$" && content[i + 1] === "{") {
          i += 2;
          let inner = 1;
          while (i < n && inner > 0) {
            if (content[i] === "{") inner++;
            else if (content[i] === "}") inner--;
            i++;
          }
          continue;
        }
        i++;
      }
      i++; continue;
    }
    if (c === "{") depthCurly++;
    else if (c === "}") depthCurly--;
    else if (c === "(") depthParen++;
    else if (c === ")") depthParen--;
    else if (c === "[") depthSquare++;
    else if (c === "]") depthSquare--;
    i++;
  }
  if (depthCurly <= 0 && depthParen <= 0 && depthSquare <= 0) {
    return { content, changed: false };
  }
  // Only append if missing closers (not extra). Negative depths = too many closers, leave alone.
  let suffix = "";
  for (let k = 0; k < depthSquare; k++) suffix += "]";
  for (let k = 0; k < depthParen; k++) suffix += ")";
  for (let k = 0; k < depthCurly; k++) suffix += "}";
  if (!suffix) return { content, changed: false };
  return { content: content.replace(/\s*$/, "") + "\n" + suffix + "\n", changed: true };
}

// ─── Fix 4: close unterminated template / string on offending line ────────────
function closeUnterminatedString(content: string, errLine: number): { content: string; changed: boolean } {
  if (!errLine || errLine <= 0) return { content, changed: false };
  const lines = content.split("\n");
  if (errLine > lines.length) return { content, changed: false };
  const idx = errLine - 1;
  const line = lines[idx];
  // Count unescaped backticks; if odd, append one at end.
  const ticks = (line.match(/(?<!\\)`/g) || []).length;
  if (ticks % 2 === 1) {
    lines[idx] = line + "`";
    return { content: lines.join("\n"), changed: true };
  }
  // Same for single/double quotes — but only when there's no existing closer at end.
  const dq = (line.match(/(?<!\\)"/g) || []).length;
  if (dq % 2 === 1 && !line.trimEnd().endsWith(",") && !line.trimEnd().endsWith(";")) {
    lines[idx] = line + '"';
    return { content: lines.join("\n"), changed: true };
  }
  const sq = (line.match(/(?<!\\)'/g) || []).length;
  if (sq % 2 === 1 && !line.trimEnd().endsWith(",") && !line.trimEnd().endsWith(";")) {
    lines[idx] = line + "'";
    return { content: lines.join("\n"), changed: true };
  }
  return { content, changed: false };
}

// ─── Fix 5: convert HTML-isms to JSX (class=, for=) ───────────────────────────
function jsxAttrTypos(content: string): { content: string; changed: boolean } {
  let out = content;
  // class="..." → className="..."  (only inside a JSX-looking tag context, conservatively)
  out = out.replace(/(<[A-Za-z][^>]*?\s)class=/g, "$1className=");
  out = out.replace(/(<[A-Za-z][^>]*?\s)for=/g, "$1htmlFor=");
  return { content: out, changed: out !== content };
}

// ─── Fix 6: auto-close orphan JSX tags at end of file ─────────────────────────
// Walk tokens, push opening tag names, pop on close. If stack non-empty at EOF,
// append matching close tags. Best-effort — only triggers when a tag stack is shallow.
function closeOrphanJsxTags(content: string): { content: string; changed: boolean } {
  const stack: string[] = [];
  const tagRe = /<\/?([A-Za-z][A-Za-z0-9.]*)\b([^>]*)>/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(content)) !== null) {
    const isClose = content[m.index + 1] === "/";
    const isSelf = m[2].trimEnd().endsWith("/");
    const name = m[1];
    if (isClose) {
      // pop the matching open tag if any (forgive mismatches)
      const idx = stack.lastIndexOf(name);
      if (idx >= 0) stack.splice(idx, 1);
    } else if (!isSelf) {
      stack.push(name);
    }
  }
  if (stack.length === 0 || stack.length > 4) return { content, changed: false };
  let suffix = "";
  while (stack.length) suffix += `</${stack.pop()}>`;
  return { content: content.replace(/\s*$/, "") + suffix + "\n", changed: true };
}

// ─── Fix 7: wrap adjacent JSX roots in a fragment ─────────────────────────────
// Babel often reports: "Adjacent JSX elements must be wrapped..." for AI output like:
// return (
//   <Header />
//   <Main />
// );
// This wraps the entire parenthesized return body in <>...</>.
function wrapAdjacentJsxReturn(content: string, errLine: number, errMessage = ""): { content: string; changed: boolean } {
  if (!/Adjacent JSX elements must be wrapped/i.test(errMessage)) return { content, changed: false };
  if (!errLine || errLine <= 0) return { content, changed: false };

  const lines = content.split("\n");
  const errIdx = Math.min(lines.length - 1, errLine - 1);
  let start = -1;

  for (let i = errIdx; i >= Math.max(0, errIdx - 50); i--) {
    if (/\breturn\s*\(\s*$/.test(lines[i]) || /=>\s*\(\s*$/.test(lines[i])) {
      start = i;
      break;
    }
  }

  if (start < 0) return { content, changed: false };

  const bodyStart = start + 1;
  const firstBodyLine = lines.slice(bodyStart).find((line) => line.trim().length > 0)?.trim() ?? "";
  if (firstBodyLine.startsWith("<>") || firstBodyLine.startsWith("<React.Fragment")) {
    return { content, changed: false };
  }

  let end = -1;
  for (let i = Math.max(bodyStart, errIdx); i < lines.length; i++) {
    if (/^\s*\)\s*;?\s*$/.test(lines[i])) {
      end = i;
      break;
    }
  }

  if (end <= bodyStart) return { content, changed: false };

  const baseIndent = (lines[bodyStart].match(/^\s*/) ?? [""])[0];
  const wrapped = [...lines];
  wrapped.splice(end, 0, `${baseIndent}</>`);
  wrapped.splice(bodyStart, 0, `${baseIndent}<>`);
  return { content: wrapped.join("\n"), changed: true };
}

// ─── Public entry ─────────────────────────────────────────────────────────────
export function localSyntaxFix(path: string, content: string): LocalFixResult {
  const fixes: string[] = [];
  if (!/\.(tsx?|jsx?)$/.test(path)) {
    return { content, fixes, parsed: tryParse(content).ok };
  }

  let working = content;
  let res = tryParse(working);

  // Always try the cheap "structural" fixes first (these don't need the file to parse).
  const t1 = jsxAttrTypos(working);
  if (t1.changed) { working = t1.content; fixes.push("converted class/for to className/htmlFor"); res = tryParse(working); }

  const r1 = injectReactImport(working);
  if (r1.changed) {
    const att = applyIfImproves(working, r1.content, res);
    if (att.improved) { working = att.content; res = att.res; fixes.push("injected missing React import"); }
  }

  // Now iteratively try parse-driven fixes until stable / parsed.
  for (let pass = 0; pass < 4 && !res.ok; pass++) {
    let changedThisPass = false;

    // Wrap adjacent JSX siblings in a fragment when Babel reports that exact issue.
    const a1 = wrapAdjacentJsxReturn(working, res.errLine, res.errMessage);
    if (a1.changed) {
      const att = applyIfImproves(working, a1.content, res);
      if (att.improved) { working = att.content; res = att.res; fixes.push("wrapped adjacent JSX roots in a fragment"); changedThisPass = true; continue; }
    }

    // Close unterminated string on the failing line
    const s1 = closeUnterminatedString(working, res.errLine);
    if (s1.changed) {
      const att = applyIfImproves(working, s1.content, res);
      if (att.improved) { working = att.content; res = att.res; fixes.push(`closed unterminated literal at line ${res.errLine || "?"}`); changedThisPass = true; continue; }
    }

    // Balance brackets
    const b1 = balanceBrackets(working);
    if (b1.changed) {
      const att = applyIfImproves(working, b1.content, res);
      if (att.improved) { working = att.content; res = att.res; fixes.push("appended missing closing brackets"); changedThisPass = true; continue; }
    }

    // Close orphan JSX tags
    const j1 = closeOrphanJsxTags(working);
    if (j1.changed) {
      const att = applyIfImproves(working, j1.content, res);
      if (att.improved) { working = att.content; res = att.res; fixes.push("auto-closed orphan JSX tags"); changedThisPass = true; continue; }
    }

    if (!changedThisPass) break;
  }

  // Default export check is structural (doesn't need parse). Run last so component
  // detection sees the final, closed file.
  if (res.ok) {
    const d1 = ensureDefaultExport(working);
    if (d1.changed) {
      const att = applyIfImproves(working, d1.content, res);
      if (att.improved) { working = att.content; res = att.res; fixes.push("appended missing default export"); }
    }
  }

  return { content: working, fixes, parsed: res.ok };
}