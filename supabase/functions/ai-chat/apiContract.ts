// API Contract Validator — catches function/hook signature mismatches across files.
//
// THE BUG THIS PREVENTS:
//   usePlayer.ts exports:  playSong = (index: number) => { ... }   // 1 param
//   HomeScreen.tsx calls:  onPress={() => playSong(song, index)}    // 2 args
// → No syntax error, no TS error in loose generated code, but clicking does nothing
//   because `song` (object) becomes `index` and the guard `index >= 0` fails silently.
//
// We do a regex-based, best-effort scan:
//   1. From each hook/util file, extract every exported function-like binding
//      and its declared parameter count (treating `...rest` as variadic = ∞).
//   2. From each consumer file that imports those symbols, find every call site
//      and count actual arguments passed.
//   3. Flag mismatches where caller passes MORE positional args than the export
//      accepts (that's the silent-fail class).
//   4. Also flag callers that destructure properties from a hook return that
//      the hook never actually returns.
//
// AST-free on purpose — runs in Deno edge, must stay light. False positives are
// surfaced as warnings; only confident mismatches are errors.

export type ApiContractIssue = {
  severity: "error" | "warn";
  file: string;
  message: string;
  line?: number;
};

type ExportedFn = {
  name: string;
  // Minimum positional params the function declares (excluding ...rest).
  minParams: number;
  // Maximum positional params (Infinity if it has a rest param).
  maxParams: number;
  // For hooks: the literal property names on the returned object, if we can detect.
  returnKeys?: Set<string>;
};

type FileExports = {
  path: string;
  // Symbol name → declaration info
  fns: Map<string, ExportedFn>;
};

// ---------- Param parsing ----------

// Parse a raw param list like `(index: number, opts = {}, ...rest: any[])`
// Returns { min, max }. Defaults / optional `?` make a param optional → not counted in min.
function parseParamList(raw: string): { min: number; max: number } {
  const trimmed = raw.trim();
  if (!trimmed) return { min: 0, max: 0 };
  // Split on top-level commas (ignore commas inside <>, [], {}, ()).
  const params: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of trimmed) {
    if (ch === "<" || ch === "[" || ch === "{" || ch === "(") depth++;
    else if (ch === ">" || ch === "]" || ch === "}" || ch === ")") depth--;
    if (ch === "," && depth === 0) {
      params.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) params.push(cur);

  let min = 0;
  let max = 0;
  let hasRest = false;
  for (const p of params) {
    const t = p.trim();
    if (!t) continue;
    if (t.startsWith("...")) {
      hasRest = true;
      continue;
    }
    max++;
    const isOptional = /[?:]?\s*=/.test(t) || /^\w+\??\s*:/.test(t) && /\?\s*:/.test(t);
    // Required if no `=` default AND no `?` after the name.
    const hasDefault = /=/.test(t);
    const isOptMark = /^[A-Za-z_$][\w$]*\?/.test(t);
    if (!hasDefault && !isOptMark) min++;
  }
  return { min, max: hasRest ? Infinity : max };
}

// ---------- Extract exports from a hook/util file ----------

// Detect `return { a, b, c };` blocks inside a function and return the key names.
function extractReturnKeys(fnBody: string): Set<string> | undefined {
  // Find the LAST `return { ... }` in the body (hooks usually return at the end).
  const re = /return\s*\{([\s\S]*?)\}\s*;?\s*\}?\s*$/m;
  const m = fnBody.match(re);
  if (!m) {
    // Try any return-object pattern anywhere.
    const any = fnBody.match(/return\s*\{([\s\S]*?)\}/);
    if (!any) return undefined;
    return parseObjectKeys(any[1]);
  }
  return parseObjectKeys(m[1]);
}

function parseObjectKeys(body: string): Set<string> {
  const keys = new Set<string>();
  // Split on commas at depth 0
  let depth = 0;
  let cur = "";
  const parts: string[] = [];
  for (const ch of body) {
    if (ch === "{" || ch === "[" || ch === "(") depth++;
    else if (ch === "}" || ch === "]" || ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur);
  for (const p of parts) {
    const t = p.trim();
    if (!t) continue;
    // Forms: `name`, `name: value`, `name,`, `...spread` (skip)
    if (t.startsWith("...")) continue;
    const m = t.match(/^([A-Za-z_$][\w$]*)\s*[:,]?/);
    if (m) keys.add(m[1]);
  }
  return keys;
}

// Find function declarations and arrow assignments inside fn body region for
// inner declarations like `const playSong = useCallback((index) => {...}, [])`.
// We scan ANYWHERE in the file, not just exports — hook return objects often
// reference locally declared functions, and we need those signatures.
function extractAllFnSignatures(content: string): Map<string, ExportedFn> {
  const out = new Map<string, ExportedFn>();

  // Pattern A: `const NAME = (params) => ...` or `const NAME = useCallback((params) => ...)`
  //            also `function NAME(params)` and `export function NAME(params)`
  // We capture the param list up to the matching `)`.
  const arrowRe =
    /(?:^|\n)\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?=\s*(?:useCallback\s*\(\s*)?(?:async\s*)?\(([^)]*)\)\s*(?::\s*[^=]+)?=>/g;
  let m: RegExpExecArray | null;
  while ((m = arrowRe.exec(content))) {
    const name = m[1];
    const params = m[2];
    const { min, max } = parseParamList(params);
    if (!out.has(name)) out.set(name, { name, minParams: min, maxParams: max });
  }

  const fnDeclRe = /(?:^|\n)\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g;
  while ((m = fnDeclRe.exec(content))) {
    const name = m[1];
    const params = m[2];
    const { min, max } = parseParamList(params);
    if (!out.has(name)) out.set(name, { name, minParams: min, maxParams: max });
  }

  return out;
}

// Extract the symbols this file actually EXPORTS (named or default). For each
// exported function-like symbol, look up its signature from the all-fns map.
// Also detect hook-style return-object keys for `useXxx` exports.
export function extractFileExports(path: string, content: string): FileExports {
  const allFns = extractAllFnSignatures(content);
  const fns = new Map<string, ExportedFn>();

  // `export const NAME = ...` or `export function NAME(...)` or
  // `export { a, b as c }` or `export default ...`
  const namedExportRe = /\bexport\s+(?:const|let|var|function|async\s+function)\s+([A-Za-z_$][\w$]*)/g;
  let m: RegExpExecArray | null;
  while ((m = namedExportRe.exec(content))) {
    const name = m[1];
    const fn = allFns.get(name);
    if (fn) fns.set(name, fn);
  }

  const exportListRe = /\bexport\s*\{([^}]+)\}/g;
  while ((m = exportListRe.exec(content))) {
    const list = m[1];
    for (const piece of list.split(",")) {
      const t = piece.trim();
      if (!t) continue;
      const asMatch = t.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)/);
      const local = asMatch ? asMatch[1] : t.match(/^([A-Za-z_$][\w$]*)/)?.[1];
      const exported = asMatch ? asMatch[2] : local;
      if (!local || !exported) continue;
      const fn = allFns.get(local);
      if (fn) fns.set(exported, { ...fn, name: exported });
    }
  }

  // For hook files (exports a `useXxx`), capture the returned object keys.
  for (const [name, fn] of fns) {
    if (!/^use[A-Z]/.test(name)) continue;
    // Extract function body for this hook.
    // Find the assignment / declaration position.
    const idx = content.search(
      new RegExp(
        `(?:export\\s+)?(?:const|let|var)\\s+${name}\\b[\\s\\S]*?=>|(?:export\\s+)?function\\s+${name}\\s*\\(`,
      ),
    );
    if (idx < 0) continue;
    // Take a generous chunk — walk braces from the first `{` after the arrow/decl.
    const tail = content.slice(idx);
    const braceStart = tail.indexOf("{");
    if (braceStart < 0) continue;
    let depth = 0;
    let end = -1;
    for (let i = braceStart; i < tail.length; i++) {
      const ch = tail[i];
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end < 0) continue;
    const body = tail.slice(braceStart + 1, end);
    const keys = extractReturnKeys(body);
    if (keys && keys.size > 0) fn.returnKeys = keys;
  }

  return { path, fns };
}

// ---------- Caller analysis ----------

type ImportBinding = {
  // The local name used inside this file
  local: string;
  // The original exported name from the source module
  imported: string;
  // The module specifier
  source: string;
  // Whether it was a default import
  isDefault: boolean;
};

function extractImports(content: string): ImportBinding[] {
  const out: ImportBinding[] = [];
  const re = /import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    const clause = m[1].trim();
    const source = m[2];
    // default + named: `Foo, { a, b as c }`
    const defaultMatch = clause.match(/^([A-Za-z_$][\w$]*)\s*(?:,|$)/);
    if (defaultMatch && !clause.startsWith("{")) {
      out.push({ local: defaultMatch[1], imported: "default", source, isDefault: true });
    }
    const namedMatch = clause.match(/\{([^}]+)\}/);
    if (namedMatch) {
      for (const piece of namedMatch[1].split(",")) {
        const t = piece.trim();
        if (!t) continue;
        const asMatch = t.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)/);
        const imported = asMatch ? asMatch[1] : t.match(/^([A-Za-z_$][\w$]*)/)?.[1];
        const local = asMatch ? asMatch[2] : imported;
        if (!local || !imported) continue;
        out.push({ local, imported, source, isDefault: false });
      }
    }
  }
  return out;
}

// Resolve an import source like `../hooks/usePlayer` from a caller path
// against a list of known absolute file paths.
function resolveImportPath(callerPath: string, source: string, allPaths: string[]): string | null {
  if (!source.startsWith(".") && !source.startsWith("/")) return null;
  const callerDir = callerPath.slice(0, callerPath.lastIndexOf("/"));
  const baseRaw = source.startsWith("/") ? source : `${callerDir}/${source}`;
  const parts: string[] = [];
  for (const seg of baseRaw.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  const base = "/" + parts.join("/");
  const candidates = [
    base,
    `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.jsx`,
    `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.js`, `${base}/index.jsx`,
  ];
  const set = new Set(allPaths);
  for (const c of candidates) {
    if (set.has(c)) return c;
  }
  return null;
}

// Find all call sites of `name(` in content and return arg counts.
// We balance parens to handle nested calls like `playSong(getSong(), 0)`.
function findCallSites(content: string, name: string): { argCount: number; line: number }[] {
  const out: { argCount: number; line: number }[] = [];
  // Match `name(` not preceded by `.` (we want bare calls, not `.name(`).
  // Allow optional chaining `?.name(` — that's still a direct call.
  const re = new RegExp(`(?<![A-Za-z0-9_$\\.])${name}\\s*\\(`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    const startLine = content.slice(0, m.index).split("\n").length;
    // Find matching `)` and count top-level commas inside.
    let i = m.index + m[0].length;
    let depth = 1;
    let argCount = 0;
    let sawAnyArg = false;
    let inStr: string | null = null;
    let escape = false;
    while (i < content.length && depth > 0) {
      const ch = content[i];
      if (escape) { escape = false; i++; continue; }
      if (inStr) {
        if (ch === "\\") escape = true;
        else if (ch === inStr) inStr = null;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") { inStr = ch; i++; continue; }
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") {
        depth--;
        if (depth === 0) break;
      } else if (ch === "," && depth === 1) {
        argCount++;
        sawAnyArg = true;
      } else if (!/\s/.test(ch) && depth === 1) {
        sawAnyArg = true;
      }
      i++;
    }
    if (sawAnyArg) argCount++;
    out.push({ argCount, line: startLine });
  }
  return out;
}

// Find destructuring of a hook return: `const { a, b, c } = useFoo();`
function findHookDestructures(content: string, hookName: string): { keys: string[]; line: number }[] {
  const out: { keys: string[]; line: number }[] = [];
  const re = new RegExp(
    `(?:const|let|var)\\s*\\{([^}]+)\\}\\s*=\\s*${hookName}\\s*\\(`,
    "g",
  );
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    const line = content.slice(0, m.index).split("\n").length;
    const keys: string[] = [];
    for (const piece of m[1].split(",")) {
      const t = piece.trim();
      if (!t) continue;
      // Skip `...rest`
      if (t.startsWith("...")) continue;
      // `key: alias` → check `key`
      const k = t.match(/^([A-Za-z_$][\w$]*)/)?.[1];
      if (k) keys.push(k);
    }
    out.push({ keys, line });
  }
  return out;
}

// ---------- Main entry ----------

export function validateApiContracts(
  files: { path: string; content: string }[],
): ApiContractIssue[] {
  const issues: ApiContractIssue[] = [];
  if (!files || files.length < 2) return issues;

  // Build export map for every code file.
  const exportsByPath = new Map<string, FileExports>();
  for (const f of files) {
    if (!/\.(tsx?|jsx?)$/.test(f.path)) continue;
    exportsByPath.set(f.path, extractFileExports(f.path, f.content));
  }

  const allPaths = files.map((f) => f.path);

  // For each consumer file, compare every imported symbol's calls to its
  // declared signature.
  for (const f of files) {
    if (!/\.(tsx?|jsx?)$/.test(f.path)) continue;
    const imports = extractImports(f.content);
    for (const imp of imports) {
      const targetPath = resolveImportPath(f.path, imp.source, allPaths);
      if (!targetPath) continue;
      const targetExports = exportsByPath.get(targetPath);
      if (!targetExports) continue;

      // Look up the original exported name.
      const exportedName = imp.isDefault ? "default" : imp.imported;
      const fn = targetExports.fns.get(exportedName);

      // Hook destructuring check: if the consumer destructures a hook return,
      // every key it pulls must exist in the hook's actual return object.
      if (/^use[A-Z]/.test(imp.local) && fn?.returnKeys && fn.returnKeys.size > 0) {
        const dests = findHookDestructures(f.content, imp.local);
        for (const d of dests) {
          for (const k of d.keys) {
            if (!fn.returnKeys.has(k)) {
              issues.push({
                severity: "error",
                file: f.path,
                line: d.line,
                message: `${f.path.split("/").pop()} destructures \`${k}\` from \`${imp.local}()\`, but ${targetPath.split("/").pop()} does not return \`${k}\`. Returned keys: ${[...fn.returnKeys].join(", ") || "(none detected)"}.`,
              });
            }
          }
        }
      }

      // Call-site arg-count check.
      if (fn) {
        const calls = findCallSites(f.content, imp.local);
        for (const c of calls) {
          if (c.argCount > fn.maxParams) {
            issues.push({
              severity: "error",
              file: f.path,
              line: c.line,
              message: `${f.path.split("/").pop()}:${c.line} calls \`${imp.local}(${c.argCount} args)\` but \`${exportedName}\` in ${targetPath.split("/").pop()} only accepts ${fn.maxParams === Infinity ? "variadic" : fn.maxParams} parameter${fn.maxParams === 1 ? "" : "s"} (declared as \`(${"x".repeat(0)}${Array.from({ length: fn.maxParams === Infinity ? 0 : fn.maxParams }).map((_, i) => `arg${i + 1}`).join(", ")})\`). Extra args are silently ignored — UI will appear dead.`,
            });
          } else if (c.argCount < fn.minParams) {
            issues.push({
              severity: "warn",
              file: f.path,
              line: c.line,
              message: `${f.path.split("/").pop()}:${c.line} calls \`${imp.local}(${c.argCount} args)\` but \`${exportedName}\` requires ${fn.minParams} — missing args will be \`undefined\`.`,
            });
          }
        }
      }
    }

    // ALSO: catch destructured hook keys that are then CALLED with too many args.
    // (covered by the destructure key check above + call sites of those local names
    // are ambiguous because we don't know which hook they came from. Skip for now.)
  }

  // Dedupe.
  const seen = new Set<string>();
  return issues.filter((i) => {
    const k = `${i.severity}|${i.file}|${i.line ?? ""}|${i.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function renderApiContractIssuesForPrompt(issues: ApiContractIssue[]): string {
  const errs = issues.filter((i) => i.severity === "error");
  const warns = issues.filter((i) => i.severity === "warn");
  const lines: string[] = [];
  if (errs.length > 0) {
    lines.push("API CONTRACT ERRORS (must fix — these cause silent UI failures):");
    for (const e of errs) lines.push(`  - ${e.message}`);
  }
  if (warns.length > 0) {
    lines.push("API CONTRACT WARNINGS:");
    for (const w of warns) lines.push(`  - ${w.message}`);
  }
  return lines.join("\n");
}

// Pick the file most likely to need editing. Prefer the consumer (caller)
// since the hook signature is usually correct and the caller passed wrong args.
export function pickApiFixTarget(issues: ApiContractIssue[]): string | null {
  const errs = issues.filter((i) => i.severity === "error");
  if (errs.length === 0) return null;
  // Group by file, return the one with the most errors.
  const counts = new Map<string, number>();
  for (const e of errs) counts.set(e.file, (counts.get(e.file) ?? 0) + 1);
  let best: string | null = null;
  let bestN = 0;
  for (const [file, n] of counts) {
    if (n > bestN) {
      bestN = n;
      best = file;
    }
  }
  return best;
}
