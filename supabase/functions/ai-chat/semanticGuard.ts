// semanticGuard.ts  (v2 — tightened)
// ═══════════════════════════════════════════════════════════════
// Layer 1.5 — Semantic Runtime Guard
//
// Scope: ONLY catches patterns that cause definite runtime crashes:
//   - Hook-returned variable used with .toFixed/.map/.length etc
//     WITHOUT optional chaining or nullish coalescing
//   - Hook destructuring with NO default values at all
//
// Deliberately NOT checked here (too many false positives):
//   - Generic prop spreading (className={x}, onClick={fn} are safe)
//   - Non-hook variables (we can't know their lifecycle)
//   - Object field access chains (obj.a.b — too context-dependent)
//
// Auto-fix rules:
//   - Array method (.map/.filter/…) → (var ?? []).method()
//   - Number method (.toFixed/…)    → (var ?? 0).method()
//   - .length access                → var?.length ?? 0
//   - Destructuring default uses shape inference from hook name + var
//     name together — NOT just var name alone.
//
// "Claude fix" escalation: caller must pass claudeReviewFix() —
//   this module only exports the analysis + auto-fix. It does NOT
//   call writeFullFile() itself.
// ═══════════════════════════════════════════════════════════════

export interface SemanticIssue {
  line: number;
  column?: number;
  message: string;
  severity: "error" | "warn";
  kind: "array-method" | "number-method" | "length-access" | "no-default";
  varName: string;
  methodName?: string;
  autoFixable: boolean;
  suggestedFix: string;
}

// ── Constants ────────────────────────────────────────────────────

const ARRAY_METHODS = [
  "map", "filter", "reduce", "reduceRight", "forEach",
  "find", "findIndex", "some", "every",
  "flat", "flatMap", "slice", "join", "sort", "includes", "indexOf",
] as const;

const NUMBER_METHODS = [
  "toFixed", "toLocaleString", "toPrecision", "toExponential",
] as const;

// ── Shape inference ──────────────────────────────────────────────
// Uses BOTH hook name and variable name together.
// Returns "unknown" when not confident — we never add a wrong default.

type VarShape = "array" | "number" | "string" | "boolean" | "object" | "unknown";

function inferShape(hookName: string, varName: string): VarShape {
  const h = hookName.toLowerCase();
  const v = varName.toLowerCase();

  // Definite array indicators in var name
  if (/^(list|items|history|transactions|records|entries|results|orders|products|messages|comments|notifications|posts|friends|followers|categories|tags|ids)$/.test(v)) return "array";

  // Definite number indicators in var name
  if (/^(balance|amount|count|total|price|rate|score|quantity|qty|progress|percentage|index)$/.test(v)) return "number";

  // Definite string indicators in var name
  if (/^(name|title|label|text|description|address|email|phone|status|role|currency|locale)$/.test(v)) return "string";

  // Definite boolean indicators in var name
  if (/^(loading|isloading|isfetching|ispending|iserror|issuccess|enabled|visible|open|checked|selected|active)$/.test(v)) return "boolean";

  // Definite object indicators in var name
  if (/^(user|profile|settings|config|meta|error)$/.test(v)) return "object";

  // Hook name hints — only if var name is generic (data, result, state…)
  if (/^(data|result|state|value|response)$/.test(v)) {
    if (/list|history|feed|collection|items|records/.test(h)) return "array";
    if (/balance|wallet|finance|count|score/.test(h)) return "number";
    if (/auth|user|session|profile/.test(h)) return "object";
  }

  return "unknown";
}

function defaultLiteralForShape(shape: VarShape): string | null {
  switch (shape) {
    case "array":   return "[]";
    case "number":  return "0";
    case "string":  return '""';
    case "boolean": return "false";
    case "object":  return "null";
    case "unknown": return null; // never guess
  }
}

// ── Hook variable collector ──────────────────────────────────────

interface HookVar {
  name: string;
  shape: VarShape;
  hasDefault: boolean;
  hookName: string;
}

function collectHookVars(content: string): Map<string, HookVar> {
  const result = new Map<string, HookVar>();
  const lines = content.split("\n");

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;

    // Pattern A: const { a, b = 0, c } = useXxx(...)
    const destructureRe = /const\s+\{\s*([^}]+)\s*\}\s*=\s*(use[A-Z]\w+)\s*\(/;
    const dMatch = trimmed.match(destructureRe);
    if (dMatch) {
      const hookName = dMatch[2];
      for (const part of dMatch[1].split(",")) {
        const trimmedPart = part.trim();
        if (!trimmedPart) continue;
        // Handle rename: { transactions: txList } — use the local name (after colon)
        const afterColon = trimmedPart.split(":").pop()!.trim();
        // Handle default: txList = []
        const eqIdx = afterColon.indexOf("=");
        const varName = (eqIdx === -1 ? afterColon : afterColon.slice(0, eqIdx)).trim();
        const hasDefault = eqIdx !== -1;
        if (varName && /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(varName)) {
          result.set(varName, {
            name: varName,
            shape: inferShape(hookName, varName),
            hasDefault,
            hookName,
          });
        }
      }
      continue;
    }

    // Pattern B: const data = useXxx(...)
    const directRe = /const\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*(use[A-Z]\w+)\s*\(/;
    const directMatch = trimmed.match(directRe);
    if (directMatch) {
      const varName = directMatch[1];
      const hookName = directMatch[2];
      result.set(varName, {
        name: varName,
        shape: inferShape(hookName, varName),
        hasDefault: false,
        hookName,
      });
    }
  }

  return result;
}

// ── Main analyzer ────────────────────────────────────────────────

export function analyzeSemanticRisks(
  _filePath: string,
  content: string,
): SemanticIssue[] {
  const issues: SemanticIssue[] = [];
  const hookVars = collectHookVars(content);
  if (hookVars.size === 0) return [];

  const lines = content.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("import")) continue;

    for (const [varName, hookVar] of hookVars) {
      // ── Array method access without guard ──
      for (const method of ARRAY_METHODS) {
        // Matches varName.method( but skips varName?.method(
        const re = new RegExp(`\\b${varName}\\.(${method})\\s*\\(`, "g");
        let m: RegExpExecArray | null;
        while ((m = re.exec(line)) !== null) {
          // Check the character immediately before ".method" — if "?" then already safe
          const dotPos = m.index + varName.length;
          if (line[dotPos - 1] === "?") continue;
          // Check if wrapped in (varName ?? [...]) already
          if (new RegExp(`\\(${varName}\\s*\\?\\?`).test(line)) continue;

          issues.push({
            line: lineNum,
            column: m.index + 1,
            message: `"${varName}.${method}()" — ${varName} is from ${hookVar.hookName}() and may be undefined on mount. Use (${varName} ?? []).${method}(...)`,
            severity: "error",
            kind: "array-method",
            varName,
            methodName: method,
            autoFixable: true,
            suggestedFix: `(${varName} ?? []).${method}(`,
          });
        }
      }

      // ── Number method access without guard ──
      for (const method of NUMBER_METHODS) {
        const re = new RegExp(`\\b${varName}\\.(${method})\\s*\\(`, "g");
        let m: RegExpExecArray | null;
        while ((m = re.exec(line)) !== null) {
          const dotPos = m.index + varName.length;
          if (line[dotPos - 1] === "?") continue;
          if (new RegExp(`\\(${varName}\\s*\\?\\?`).test(line)) continue;

          issues.push({
            line: lineNum,
            column: m.index + 1,
            message: `"${varName}.${method}()" — ${varName} is from ${hookVar.hookName}() and may be undefined. Use (${varName} ?? 0).${method}(...)`,
            severity: "error",
            kind: "number-method",
            varName,
            methodName: method,
            autoFixable: true,
            suggestedFix: `(${varName} ?? 0).${method}(`,
          });
        }
      }

      // ── .length without optional chaining ──
      const lengthRe = new RegExp(`\\b${varName}\\.length\\b`, "g");
      let lm: RegExpExecArray | null;
      while ((lm = lengthRe.exec(line)) !== null) {
        const dotPos = lm.index + varName.length;
        if (line[dotPos - 1] === "?") continue;
        if (line.includes(`${varName}?.length`)) continue;

        issues.push({
          line: lineNum,
          column: lm.index + 1,
          message: `"${varName}.length" — ${varName} is from ${hookVar.hookName}() and may be undefined. Use ${varName}?.length ?? 0`,
          severity: "warn",
          kind: "length-access",
          varName,
          autoFixable: true,
          suggestedFix: `${varName}?.length ?? 0`,
        });
      }
    }
  }

  // ── No-default warning — only for vars that appear in a risky pattern ──
  for (const [varName, hookVar] of hookVars) {
    if (hookVar.hasDefault) continue;
    const defaultVal = defaultLiteralForShape(hookVar.shape);
    if (!defaultVal) continue; // unknown shape — don't suggest
    const usedRisky = issues.some((i) => i.varName === varName);
    if (!usedRisky) continue;

    issues.push({
      line: 1,
      message: `"${varName}" from ${hookVar.hookName}() has no default — add: ${varName} = ${defaultVal} in the destructuring`,
      severity: "warn",
      kind: "no-default",
      varName,
      autoFixable: true,
      suggestedFix: `const { ..., ${varName} = ${defaultVal}, ... } = ${hookVar.hookName}(...)`,
    });
  }

  // De-duplicate
  const seen = new Set<string>();
  return issues.filter((issue) => {
    const key = `${issue.line}:${issue.varName}:${issue.kind}:${issue.methodName ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ── Auto-fix applicator ─────────────────────────────────────────
// Conservative textual transforms only. Does NOT rewrite whole lines.

export function semanticAutoFix(
  _filePath: string,
  content: string,
): { content: string; fixes: string[] } {
  const fixes: string[] = [];
  let result = content;
  const hookVars = collectHookVars(result);
  if (hookVars.size === 0) return { content, fixes };

  for (const [varName, hookVar] of hookVars) {
    // Fix 1: varName.arrayMethod( → (varName ?? []).arrayMethod(
    for (const method of ARRAY_METHODS) {
      const re = new RegExp(`\\b${varName}\\.(${method})\\(`, "g");
      const before = result;
      result = result.replace(re, (match, m, offset, str) => {
        // Skip if already has optional chaining
        if (str[offset + varName.length - 1] === "?") return match;
        // Skip if already wrapped in ?? guard
        if (new RegExp(`\\(${varName}\\s*\\?\\?`).test(str.slice(Math.max(0, offset - 20), offset + 20))) return match;
        return `(${varName} ?? []).${m}(`;
      });
      if (result !== before) fixes.push(`${varName}.${method}() → (${varName} ?? []).${method}()`);
    }

    // Fix 2: varName.numberMethod( → (varName ?? 0).numberMethod(
    for (const method of NUMBER_METHODS) {
      const re = new RegExp(`\\b${varName}\\.(${method})\\(`, "g");
      const before = result;
      result = result.replace(re, (match, m, offset, str) => {
        if (str[offset + varName.length - 1] === "?") return match;
        if (new RegExp(`\\(${varName}\\s*\\?\\?`).test(str.slice(Math.max(0, offset - 20), offset + 20))) return match;
        return `(${varName} ?? 0).${m}(`;
      });
      if (result !== before) fixes.push(`${varName}.${method}() → (${varName} ?? 0).${method}()`);
    }

    // Fix 3: varName.length → varName?.length ?? 0
    const lengthRe = new RegExp(`\\b${varName}\\.length\\b`, "g");
    const beforeLen = result;
    result = result.replace(lengthRe, (match, offset, str) => {
      if (str[offset + varName.length - 1] === "?") return match;
      return `${varName}?.length ?? 0`;
    });
    if (result !== beforeLen) fixes.push(`${varName}.length → ${varName}?.length ?? 0`);

    // Fix 4: Add default to destructuring — ONLY for confident shapes
    if (!hookVar.hasDefault) {
      const defaultVal = defaultLiteralForShape(hookVar.shape);
      if (!defaultVal) continue;

      // Target the exact destructuring pattern for this specific hook + var
      // We match: { ..., varName, ... } or { ..., varName } but NOT { ..., varName = something }
      const destrRe = new RegExp(
        `(const\\s*\\{[^}]*?)\\b(${varName})\\b(?!\\s*[=:])([^}]*?\\}\\s*=\\s*${hookVar.hookName}\\s*\\()`,
      );
      const beforeDestr = result;
      result = result.replace(destrRe, (_, pre, name, post) => `${pre}${name} = ${defaultVal}${post}`);
      if (result !== beforeDestr) {
        fixes.push(`Added default ${defaultVal} to "${varName}" in ${hookVar.hookName}() destructuring`);
        hookVar.hasDefault = true;
      }
    }
  }

  return { content: result, fixes };
}

// ── Render for prompt (used by claudeReviewFix caller) ───────────

export function renderSemanticIssuesForPrompt(issues: SemanticIssue[]): string {
  if (issues.length === 0) return "";

  const errors = issues.filter((i) => i.severity === "error");
  const warns  = issues.filter((i) => i.severity === "warn");
  const lines: string[] = [
    "═══ SEMANTIC RUNTIME ISSUES (Babel passed, but these crash at runtime) ═══",
    "",
  ];

  if (errors.length > 0) {
    lines.push(`❌ WILL CRASH (${errors.length}):`);
    for (const e of errors) {
      lines.push(`  Line ${e.line}: ${e.message}`);
      lines.push(`  → ${e.suggestedFix}`);
    }
    lines.push("");
  }
  if (warns.length > 0) {
    lines.push(`⚠️  LIKELY CRASH (${warns.length}):`);
    for (const w of warns.slice(0, 5)) {
      lines.push(`  Line ${w.line}: ${w.message}`);
      lines.push(`  → ${w.suggestedFix}`);
    }
    lines.push("");
  }

  lines.push(
    "FIX RULES (apply to every hook-returned variable):",
    "  • Array method  → (value ?? []).map(...)",
    "  • Number method → (value ?? 0).toFixed(...)",
    "  • .length       → value?.length ?? 0",
    "  • Destructuring → const { balance = 0, transactions = [] } = useXxx()",
    "  • Child component props → add defaults in the function signature too",
    "═══ END SEMANTIC ISSUES ═══",
  );

  return lines.join("\n");
}
