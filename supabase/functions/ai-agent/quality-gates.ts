// ═══════════════════════════════════════════════════════════════════════════
// QUALITY GATES — lint, a11y, security audit, tests + runtime-error classifier
// ───────────────────────────────────────────────────────────────────────────
// Each gate returns a GateResult { name, ok, findings, checked }. The
// run_quality_gates tool calls runAllQualityGates which fans out and merges.
// Individual gates (accessibility_scan, security_audit, code_quality_lint,
// run_tests) call the matching runner directly.
//
// classifyRuntimeError translates raw runtime/TS-style messages into
// actionable hints for the agent ("X is a lucide-react icon — add ...").
// ═══════════════════════════════════════════════════════════════════════════

import type { ToolContext, GateFinding, GateResult } from "./types.ts";
import { normalizePath, stripStringsAndComments } from "./validation/parsers.ts";
import { validateProject } from "./validation/checks.ts";
import { LUCIDE_ICONS, REACT_NAMED } from "./autofix.ts";

export function lintFile(path: string, content: string): GateFinding[] {
  const findings: GateFinding[] = [];
  if (!/\.(tsx?|jsx?)$/.test(path)) return findings;

  const scrubbed = stripStringsAndComments(content);
  const lines = content.split("\n");

  // no-debugger
  scrubbed.split("\n").forEach((ln, i) => {
    if (/\bdebugger\b/.test(ln)) {
      findings.push({
        path,
        line: i + 1,
        rule: "no-debugger",
        severity: "error",
        problem: "`debugger` statement left in code",
        hint: "Remove the `debugger` before shipping.",
      });
    }
  });

  // no-console (warn — common but noisy)
  let consoleCount = 0;
  scrubbed.split("\n").forEach((ln, i) => {
    if (/\bconsole\.(log|debug|info)\s*\(/.test(ln)) {
      consoleCount++;
      if (consoleCount <= 3) {
        findings.push({
          path,
          line: i + 1,
          rule: "no-console",
          severity: "warn",
          problem: "`console.log` left in code",
          hint: "Replace with proper logging or remove. (console.warn / console.error are allowed.)",
        });
      }
    }
  });

  // no-alert
  if (/\b(alert|confirm|prompt)\s*\(/.test(scrubbed)) {
    findings.push({
      path,
      rule: "no-alert",
      severity: "warn",
      problem: "Browser `alert()`/`confirm()`/`prompt()` used",
      hint: "Use a `toast` (sonner) or a proper modal — alert() is jarring and breaks the design.",
    });
  }

  // no-eval
  if (/\beval\s*\(/.test(scrubbed) || /\bnew Function\s*\(/.test(scrubbed)) {
    findings.push({
      path,
      rule: "no-eval",
      severity: "error",
      problem: "Dynamic code execution (`eval` / `new Function`) detected",
      hint: "Refactor to avoid runtime code generation — it's a security risk and breaks bundling.",
    });
  }

  // prefer-const (let X = ... never reassigned)
  const letRe = /\blet\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=/g;
  let lm: RegExpExecArray | null;
  while ((lm = letRe.exec(scrubbed)) !== null) {
    const name = lm[1];
    const reassign = new RegExp(`\\b${name}\\s*=(?!=)`, "g");
    const matches = scrubbed.match(reassign) ?? [];
    if (matches.length === 1) {
      findings.push({
        path,
        rule: "prefer-const",
        severity: "warn",
        problem: `\`let ${name}\` is never reassigned — use \`const\``,
      });
    }
  }

  // no-var
  if (/(^|\s)var\s+[A-Za-z_$]/.test(scrubbed)) {
    findings.push({
      path,
      rule: "no-var",
      severity: "warn",
      problem: "`var` used — prefer `let` or `const`",
    });
  }

  // no-explicit-any (TypeScript files)
  if (/\.tsx?$/.test(path)) {
    const anyMatches = scrubbed.match(/:\s*any\b/g);
    if (anyMatches && anyMatches.length > 0) {
      findings.push({
        path,
        rule: "no-explicit-any",
        severity: "warn",
        problem: `\`any\` type used (${anyMatches.length} occurrence${anyMatches.length === 1 ? "" : "s"})`,
        hint: "Replace `any` with a concrete type or `unknown` for better safety.",
      });
    }
  }

  // max-lines (file complexity)
  if (lines.length > 400) {
    findings.push({
      path,
      rule: "max-lines",
      severity: "warn",
      problem: `File is ${lines.length} lines — consider splitting into smaller modules`,
      hint: "Extract logical sections into separate files.",
    });
  }

  // react-hooks/rules-of-hooks (very lightweight: hook call inside if/for)
  if (/\.(tsx|jsx)$/.test(path)) {
    const hookCondRe = /\b(?:if|for|while)\s*\([^)]*\)\s*\{[^}]*\buse[A-Z]\w+\s*\(/g;
    if (hookCondRe.test(scrubbed)) {
      findings.push({
        path,
        rule: "rules-of-hooks",
        severity: "error",
        problem: "React hook called inside a conditional / loop",
        hint: "Hooks must be called at the top level of a component, never inside `if`/`for`/`while`.",
      });
    }
  }

  return findings;
}

// ── Accessibility rules (axe-core-inspired heuristics on JSX) ─────────────
export function a11yScanFile(path: string, content: string): GateFinding[] {
  const findings: GateFinding[] = [];
  if (!/\.(tsx|jsx)$/.test(path)) return findings;

  // <img> without alt
  const imgRe = /<img\b([^>]*)\/?>/gi;
  let im: RegExpExecArray | null;
  while ((im = imgRe.exec(content)) !== null) {
    const attrs = im[1];
    if (!/\balt\s*=/.test(attrs)) {
      findings.push({
        path,
        rule: "img-alt",
        severity: "error",
        problem: "<img> missing `alt` attribute",
        hint: 'Add `alt="…"` describing the image, or `alt=""` for purely decorative images.',
      });
    }
  }

  // <a> without href
  const anchorRe = /<a\b([^>]*)>/gi;
  let am: RegExpExecArray | null;
  while ((am = anchorRe.exec(content)) !== null) {
    const attrs = am[1];
    if (!/\bhref\s*=/.test(attrs)) {
      findings.push({
        path,
        rule: "anchor-has-href",
        severity: "warn",
        problem: "<a> missing `href` — use a <button> instead for actions",
        hint: "Anchors without href are not focusable / not announced as links.",
      });
    }
  }

  // <button> without text and without aria-label (icon-only buttons)
  const btnRe = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
  let bm: RegExpExecArray | null;
  while ((bm = btnRe.exec(content)) !== null) {
    const attrs = bm[1];
    const inner = bm[2].trim();
    const hasAria = /\baria-label\s*=/.test(attrs) || /\baria-labelledby\s*=/.test(attrs);
    // strip JSX tags from inner; if only icon component remains, no accessible text
    const visibleText = inner.replace(/<[^>]+>/g, "").replace(/\{[^}]*\}/g, "").trim();
    if (!hasAria && !visibleText) {
      findings.push({
        path,
        rule: "button-name",
        severity: "error",
        problem: "Icon-only <button> missing `aria-label`",
        hint: 'Add `aria-label="Close"` (or similar) so screen readers announce the action.',
      });
    }
  }

  // <input> without label/aria
  const inputRe = /<input\b([^>]*)\/?>/gi;
  let inpm: RegExpExecArray | null;
  while ((inpm = inputRe.exec(content)) !== null) {
    const attrs = inpm[1];
    const type = attrs.match(/\btype\s*=\s*["']([^"']+)["']/)?.[1];
    if (type === "hidden" || type === "submit" || type === "button") continue;
    const hasAria = /\baria-label\s*=/.test(attrs) || /\baria-labelledby\s*=/.test(attrs) || /\bid\s*=/.test(attrs);
    if (!hasAria) {
      findings.push({
        path,
        rule: "label-has-associated-control",
        severity: "warn",
        problem: "<input> has no `id`/`aria-label` — likely no accessible label",
        hint: "Either wrap with <label> + matching id, or add `aria-label`.",
      });
    }
  }

  // role="button" without keyboard handler
  if (/role\s*=\s*["']button["']/.test(content) && !/onKey(Down|Press|Up)\s*=/.test(content)) {
    findings.push({
      path,
      rule: "interactive-supports-focus",
      severity: "warn",
      problem: "Element with role='button' but no keyboard handler",
      hint: "Add `onKeyDown` to handle Enter/Space, or use a real <button>.",
    });
  }

  // <html> lang (only meaningful in index.html)
  if (/index\.html$/.test(path) && /<html[^>]*>/i.test(content) && !/<html[^>]*\blang\s*=/i.test(content)) {
    findings.push({
      path,
      rule: "html-has-lang",
      severity: "error",
      problem: "<html> missing `lang` attribute",
      hint: 'Add `lang="en"` (or appropriate language code) to <html>.',
    });
  }

  // tabindex > 0
  if (/\btabIndex\s*=\s*\{?\s*["']?[1-9]/.test(content)) {
    findings.push({
      path,
      rule: "no-positive-tabindex",
      severity: "warn",
      problem: "Positive tabIndex disrupts natural tab order",
      hint: "Use tabIndex={0} or tabIndex={-1} only.",
    });
  }

  // autoFocus (disorienting for screen readers)
  if (/\bautoFocus\b/.test(content)) {
    findings.push({
      path,
      rule: "no-autofocus",
      severity: "info",
      problem: "`autoFocus` can disorient screen-reader users",
      hint: "Use only on a primary input where focus is genuinely expected (e.g. modal search).",
    });
  }

  return findings;
}

// ── Security audit: combines (1) Supabase DB linter findings, (2) static
//    code scan for obvious risks (hard-coded secrets, service-role exposure,
//    SQL string interpolation, etc).
export async function runSecurityAudit(ctx: ToolContext): Promise<GateResult> {
  const findings: GateFinding[] = [];

  // (1) DB linter via Supabase Management API — best-effort.
  try {
    const { data: link } = await ctx.supabase
      .from("project_supabase_links")
      .select("supabase_project_ref")
      .eq("project_id", ctx.projectId)
      .maybeSingle();
    const ref = link?.supabase_project_ref;
    const mgmtToken = Deno.env.get("SUPABASE_ACCESS_TOKEN") ?? Deno.env.get("SUPABASE_MANAGEMENT_TOKEN");
    if (ref && mgmtToken) {
      const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/lints`, {
        headers: { Authorization: `Bearer ${mgmtToken}` },
        signal: AbortSignal.timeout(10000),
      });
      if (r.ok) {
        const lints = (await r.json()) as Array<{
          name: string;
          level: string;
          description?: string;
          detail?: string;
          remediation?: string;
        }>;
        for (const lint of lints.slice(0, 30)) {
          findings.push({
            path: "supabase/database",
            rule: lint.name,
            severity: lint.level === "ERROR" ? "error" : lint.level === "WARN" ? "warn" : "info",
            problem: lint.description || lint.detail || lint.name,
            hint: lint.remediation,
          });
        }
      }
    }
  } catch (e) {
    console.warn("[security_audit] db lint failed", (e as any)?.message);
  }

  // (2) Static code scan
  const { data: rows } = await ctx.supabase
    .from("project_files")
    .select("path, content")
    .eq("project_id", ctx.projectId);

  let scanned = 0;
  for (const row of (rows ?? []) as { path: string; content: string }[]) {
    if (!/\.(tsx?|jsx?|html|json|env)$/.test(row.path)) continue;
    scanned++;
    const c = row.content;

    // Hard-coded secrets
    const patterns: Array<[RegExp, string, string]> = [
      [/sk_live_[A-Za-z0-9]{20,}/, "stripe-secret-key", "Stripe LIVE secret key in source"],
      [/sk_test_[A-Za-z0-9]{20,}/, "stripe-test-key", "Stripe TEST secret key in source"],
      [/AIza[0-9A-Za-z\-_]{35}/, "google-api-key", "Google API key in source"],
      [/AKIA[0-9A-Z]{16}/, "aws-access-key", "AWS access key in source"],
      [/-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/, "private-key", "Private key embedded in source"],
      [/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, "jwt-token", "JWT token in source"],
    ];
    for (const [re, rule, problem] of patterns) {
      if (re.test(c)) {
        findings.push({
          path: row.path,
          rule,
          severity: "error",
          problem,
          hint: "Move to a Supabase secret and read via `Deno.env.get()` in an edge function.",
        });
      }
    }

    // service_role on the client
    if (/service_role/i.test(c) && !row.path.startsWith("supabase/functions/")) {
      findings.push({
        path: row.path,
        rule: "no-service-role-on-client",
        severity: "error",
        problem: "`service_role` key referenced outside an edge function",
        hint: "service_role bypasses RLS and must NEVER reach the browser. Use the anon key on the client.",
      });
    }

    // dangerouslySetInnerHTML
    if (/dangerouslySetInnerHTML/.test(c)) {
      findings.push({
        path: row.path,
        rule: "no-danger-html",
        severity: "warn",
        problem: "`dangerouslySetInnerHTML` used",
        hint: "Sanitise the HTML (DOMPurify) or render as text — XSS risk.",
      });
    }

    // String-interpolated SQL
    if (/(supabase\.rpc\(\s*["']execute_sql["']|\.from\(\s*`)/.test(c)) {
      findings.push({
        path: row.path,
        rule: "no-raw-sql",
        severity: "error",
        problem: "Raw / interpolated SQL detected",
        hint: "Use the typed Supabase client (`.from('table').select()`) — never build SQL strings.",
      });
    }

    // window.location = userInput (open redirect)
    if (/window\.location\s*=\s*[^"'`]/.test(c)) {
      findings.push({
        path: row.path,
        rule: "no-open-redirect",
        severity: "warn",
        problem: "Dynamic `window.location` assignment — possible open redirect",
      });
    }
  }

  return {
    name: "security",
    ok: !findings.some((f) => f.severity === "error"),
    findings,
    checked: scanned,
  };
}

// ── Test runner: finds *.test.ts(x) files and parses describe/it counts.
//    We can't actually execute tests inside the edge function, but we can
//    report what tests exist and surface obviously broken ones (empty
//    describe blocks, missing imports). The agent's `bulk_write_files` /
//    `write_file` flow then triggers the harness which DOES run tests.
export async function runTestsGate(ctx: ToolContext): Promise<GateResult> {
  const findings: GateFinding[] = [];
  const { data: rows } = await ctx.supabase
    .from("project_files")
    .select("path, content")
    .eq("project_id", ctx.projectId);

  const tests = (rows ?? []).filter((r: any) =>
    /\.(test|spec)\.(ts|tsx|js|jsx)$/.test(r.path),
  ) as { path: string; content: string }[];

  if (tests.length === 0) {
    return {
      name: "tests",
      ok: true,
      findings: [],
      checked: 0,
      skipped: "No test files found. Add files matching `*.test.ts(x)` or `*.spec.ts(x)`.",
    };
  }

  let totalCases = 0;
  for (const t of tests) {
    const itCount = (t.content.match(/\b(?:it|test)\s*\(/g) ?? []).length;
    const describeCount = (t.content.match(/\bdescribe\s*\(/g) ?? []).length;
    totalCases += itCount;

    if (itCount === 0) {
      findings.push({
        path: t.path,
        rule: "empty-test-file",
        severity: "warn",
        problem: `Test file has ${describeCount} describe block(s) but 0 test cases`,
        hint: "Add `it('...', () => { … })` or `test('...', () => { … })` cases.",
      });
    }

    if (!/from ["']vitest["']/.test(t.content) && !/from ["']@testing-library\//.test(t.content)) {
      findings.push({
        path: t.path,
        rule: "missing-test-imports",
        severity: "warn",
        problem: "Test file doesn't import from vitest or @testing-library",
        hint: 'Add `import { describe, it, expect } from "vitest";`',
      });
    }
  }

  return {
    name: "tests",
    ok: !findings.some((f) => f.severity === "error"),
    findings,
    checked: tests.length,
    skipped: totalCases === 0 ? "Test files exist but contain no executable cases." : undefined,
  };
}

export async function runLintGate(ctx: ToolContext, filterPaths?: string[]): Promise<GateResult> {
  const { data } = await ctx.supabase
    .from("project_files")
    .select("path, content")
    .eq("project_id", ctx.projectId);
  const rows = (data ?? []) as { path: string; content: string }[];
  const filterSet = filterPaths
    ? new Set(filterPaths.map((p) => normalizePath(p)))
    : null;
  const findings: GateFinding[] = [];
  let checked = 0;
  for (const r of rows) {
    if (filterSet && !filterSet.has(normalizePath(r.path))) continue;
    if (!/\.(tsx?|jsx?)$/.test(r.path)) continue;
    checked++;
    findings.push(...lintFile(r.path, r.content));
  }
  return {
    name: "lint",
    ok: !findings.some((f) => f.severity === "error"),
    findings,
    checked,
  };
}

export async function runA11yGate(ctx: ToolContext, filterPaths?: string[]): Promise<GateResult> {
  const { data } = await ctx.supabase
    .from("project_files")
    .select("path, content")
    .eq("project_id", ctx.projectId);
  const rows = (data ?? []) as { path: string; content: string }[];
  const filterSet = filterPaths
    ? new Set(filterPaths.map((p) => normalizePath(p)))
    : null;
  const findings: GateFinding[] = [];
  let checked = 0;
  for (const r of rows) {
    if (filterSet && !filterSet.has(normalizePath(r.path))) continue;
    if (!/\.(tsx|jsx|html)$/.test(r.path)) continue;
    checked++;
    findings.push(...a11yScanFile(r.path, r.content));
  }
  return {
    name: "a11y",
    ok: !findings.some((f) => f.severity === "error"),
    findings,
    checked,
  };
}

export async function runAllQualityGates(
  ctx: ToolContext,
  opts: { gates?: string[]; filterPaths?: string[] } = {},
): Promise<{ ok: boolean; gates: GateResult[]; summary: Record<string, number> }> {
  const want = new Set(opts.gates ?? ["lint", "types", "a11y", "security", "tests"]);
  const gates: GateResult[] = [];

  if (want.has("types")) {
    const v = await validateProject(ctx, opts.filterPaths);
    gates.push({
      name: "types",
      ok: v.ok,
      checked: v.checked,
      findings: v.issues.map((i) => ({
        path: i.path,
        rule: "type-check",
        severity: (i.severity ?? "error") as "error" | "warn" | "info",
        problem: i.problem,
        hint: i.hint,
      })),
    });
  }
  if (want.has("lint")) gates.push(await runLintGate(ctx, opts.filterPaths));
  if (want.has("a11y")) gates.push(await runA11yGate(ctx, opts.filterPaths));
  if (want.has("security")) gates.push(await runSecurityAudit(ctx));
  if (want.has("tests")) gates.push(await runTestsGate(ctx));

  const summary: Record<string, number> = { errors: 0, warnings: 0, info: 0 };
  for (const g of gates) {
    for (const f of g.findings) {
      if (f.severity === "error") summary.errors++;
      else if (f.severity === "warn") summary.warnings++;
      else summary.info++;
    }
  }
  const ok = gates.every((g) => g.ok);
  return { ok, gates, summary };
}

// Translate raw runtime/typescript-style error messages into actionable
// hints for the agent. Catches the most common compile/runtime classes:
//   • "Cannot find name 'X'"           → suggest import
//   • "Cannot find module 'X'"         → check path or create file
//   • "X is not defined"               → likely missing import
//   • "Property 'X' does not exist"    → typo / missing field
export function classifyRuntimeError(message: string): string | null {
  const msg = String(message || "");
  let m = msg.match(/Cannot find name '([^']+)'/);
  if (m) {
    const name = m[1];
    if (LUCIDE_ICONS.has(name)) return `'${name}' is a lucide-react icon — add \`import { ${name} } from "lucide-react";\``;
    if (REACT_NAMED.has(name)) return `'${name}' is a React export — add \`import { ${name} } from "react";\``;
    return `'${name}' is undefined — add the missing import or declare it.`;
  }
  m = msg.match(/Cannot find module '([^']+)'/) || msg.match(/Module not found:.*'([^']+)'/);
  if (m) {
    const spec = m[1];
    if (spec.startsWith("@/")) return `Module "${spec}" uses the @/ alias which is NOT configured — convert to a relative path.`;
    if (spec.startsWith(".")) return `Relative import "${spec}" doesn't resolve — either create the file or fix the path.`;
    return `Bare module "${spec}" not allowed — only react, react-dom, lucide-react, framer-motion, @supabase/supabase-js, sonner, clsx, tailwind-merge are permitted.`;
  }
  m = msg.match(/(\w+) is not defined/);
  if (m) return `'${m[1]}' is not defined — likely a missing import or typo.`;
  m = msg.match(/Property '([^']+)' does not exist on type/);
  if (m) return `Property '${m[1]}' missing on the type — fix the data shape or correct the access.`;
  return null;
}

