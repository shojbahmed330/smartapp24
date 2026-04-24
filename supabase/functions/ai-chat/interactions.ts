// Interaction validator — static checks for dead/missing UI handlers.
//
// Catches the "khelna app" class of bugs where buttons/tabs render but do
// nothing because:
//   - BottomTabBar / TopBar buttons have no onClick prop at all
//   - onClick is wired but to an empty arrow `() => {}` (dead handler)
//   - Tab item's onClick doesn't actually call the parent's setter (state-driven nav broken)
//
// We run this AFTER syntax validation but BEFORE shipping the file. Issues are
// surfaced to the AI as a single targeted prompt asking to add real handlers.
//
// This is intentionally regex-based — Babel AST would be heavier and we only
// need to catch the 90% case. False positives are tolerated as warnings.

export type InteractionIssue = {
  severity: "error" | "warn";
  message: string;
  line?: number;
};

const TAB_BAR_NAME_RE = /BottomTabBar|TabBar|BottomNav|NavBar|Tabs/i;
const NAV_PROP_RE = /\b(onTabChange|onChange|onSelect|onNavigate|setActiveTab|setTab|setCurrentTab|setScreen|setView)\b/;

// Find <button ...> or <Pressable ...> JSX opening tags and return their full attribute slice
function findButtonOpeningTags(content: string): { tag: string; line: number; attrs: string }[] {
  const out: { tag: string; line: number; attrs: string }[] = [];
  // Match <button ...> or <Button ...> or <Pressable ...> or <TouchableOpacity ...>
  // We need the FULL tag including multi-line attrs, up to the first `>` that isn't inside a string/brace.
  const tagRe = /<(button|Button|Pressable|TouchableOpacity)\b([\s\S]*?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(content))) {
    const line = content.slice(0, m.index).split("\n").length;
    out.push({ tag: m[1], line, attrs: m[2] });
  }
  return out;
}

// Detect if a tag's attributes contain a real onClick handler.
// Real = onClick={something non-trivial}. Dead = onClick={() => {}} or onClick={()=>{}}
function classifyClickHandler(attrs: string): "missing" | "dead" | "ok" {
  const m = attrs.match(/\bon(?:Click|Press)\s*=\s*\{([\s\S]*?)\}/);
  if (!m) return "missing";
  const body = m[1].trim();
  // Dead patterns: () => {}, ()=>{}, function(){}, () => null, () => undefined, () => void 0
  if (
    /^\(\s*\)\s*=>\s*\{\s*\}$/.test(body) ||
    /^\(\s*\)\s*=>\s*(?:null|undefined|void\s+0)$/.test(body) ||
    /^function\s*\(\s*\)\s*\{\s*\}$/.test(body)
  ) {
    return "dead";
  }
  return "ok";
}

// Look at how the file is wiring its tab buttons. Tab bar usually maps over an
// array of tabs and renders a button per item. We want each of those buttons to
// have an onClick that ultimately calls a setter prop.
function checkTabBar(content: string, fileName: string): InteractionIssue[] {
  const issues: InteractionIssue[] = [];
  if (!TAB_BAR_NAME_RE.test(fileName)) return issues;

  const buttons = findButtonOpeningTags(content);
  if (buttons.length === 0) {
    issues.push({
      severity: "warn",
      message: `${fileName} appears to be a tab bar but contains no <button>/<Pressable> elements — nothing to click.`,
    });
    return issues;
  }

  let missing = 0;
  let dead = 0;
  for (const b of buttons) {
    const k = classifyClickHandler(b.attrs);
    if (k === "missing") {
      missing++;
      issues.push({
        severity: "error",
        message: `Tab button at line ${b.line} has no onClick/onPress — clicking it will do nothing.`,
        line: b.line,
      });
    } else if (k === "dead") {
      dead++;
      issues.push({
        severity: "error",
        message: `Tab button at line ${b.line} has a dead handler (onClick={() => {}}) — wire it to the parent's setter prop.`,
        line: b.line,
      });
    }
  }

  // Tab bar should expose a setter-style prop OR receive one. Check that some
  // setter-shaped name appears anywhere in the file.
  if (!NAV_PROP_RE.test(content)) {
    issues.push({
      severity: "error",
      message: `${fileName} doesn't reference any navigation setter (onTabChange / setActiveTab / setScreen). Tab bar must call back into the parent to switch screens.`,
    });
  }

  return issues;
}

// App.tsx (or anything that orchestrates screens) should drive screen rendering
// from STATE — usually `useState<string>('home')` plus a switch/object map.
// Static checks:
//   1. file has a useState that looks like screen/tab state
//   2. file conditionally renders multiple screen components
function checkAppNavigation(content: string, path: string): InteractionIssue[] {
  const issues: InteractionIssue[] = [];
  if (!/\/(?:src\/)?App\.tsx$/i.test(path)) return issues;

  const hasNavState =
    /useState\s*<[^>]*>?\s*\(\s*['"`][a-zA-Z0-9_-]+['"`]\s*\)/.test(content) ||
    /useState\s*\(\s*['"`][a-zA-Z0-9_-]+['"`]\s*\)/.test(content);
  if (!hasNavState) {
    issues.push({
      severity: "warn",
      message:
        "App.tsx doesn't seem to hold a screen/tab state via useState('initial'). Without it, BottomTabBar clicks can't switch screens.",
    });
  }

  // Look for at least one conditional/switch render of imported screen components.
  // Heuristic: count distinct screen-like JSX tags rendered via && or ternary.
  const condRender =
    /\{\s*[a-zA-Z]+\s*===\s*['"`][a-zA-Z0-9_-]+['"`]\s*&&\s*<[A-Z]/.test(content) ||
    /switch\s*\(\s*[a-zA-Z_$][\w$]*\s*\)\s*\{[\s\S]*?case\s+['"`]/.test(content) ||
    /\{\s*\(\s*[\s\S]*?\)\s*\?\s*<[A-Z][\w]*\s*\/?\s*>?[\s\S]*?:\s*<[A-Z]/.test(content) ||
    // object map: const screens = { home: <Home/>, ... }
    /\{\s*[a-zA-Z]+\s*:\s*<[A-Z][\w]*\s*\/?\s*>/.test(content);
  if (hasNavState && !condRender) {
    issues.push({
      severity: "warn",
      message:
        "App.tsx has navigation state but doesn't conditionally render multiple screens. Add a switch/ternary on the active tab to show the matching screen.",
    });
  }

  return issues;
}

// Generic dead-handler scan for any file (TopBar buttons, action buttons, etc.).
// Lower-severity than the tab-bar scan because some buttons might be decorative.
function checkGenericDeadHandlers(content: string): InteractionIssue[] {
  const issues: InteractionIssue[] = [];
  const buttons = findButtonOpeningTags(content);
  for (const b of buttons) {
    if (classifyClickHandler(b.attrs) === "dead") {
      issues.push({
        severity: "warn",
        message: `Dead onClick at line ${b.line} (onClick={() => {}}). Either wire a real handler or remove the prop.`,
        line: b.line,
      });
    }
  }
  return issues;
}

// ── Forms: <form> must have onSubmit handler ──────────────────────
function checkForms(content: string): InteractionIssue[] {
  const issues: InteractionIssue[] = [];
  const tagRe = /<form\b([\s\S]*?)>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(content))) {
    const line = content.slice(0, m.index).split("\n").length;
    const attrs = m[1];
    const submit = attrs.match(/\bonSubmit\s*=\s*\{([\s\S]*?)\}/);
    if (!submit) {
      issues.push({
        severity: "error",
        message: `<form> at line ${line} has no onSubmit handler — form will reload the page on submit and lose all state.`,
        line,
      });
      continue;
    }
    const body = submit[1].trim();
    if (
      /^\(\s*\)\s*=>\s*\{\s*\}$/.test(body) ||
      /^\(\s*e\s*\)\s*=>\s*\{\s*\}$/.test(body) ||
      /^function\s*\([^)]*\)\s*\{\s*\}$/.test(body)
    ) {
      issues.push({
        severity: "error",
        message: `<form> at line ${line} has a dead onSubmit ({}) — wire a real submit handler that calls e.preventDefault() and processes the data.`,
        line,
      });
    }
  }
  return issues;
}

// ── Inputs: controlled inputs must have onChange when value is set ─
function checkInputs(content: string): InteractionIssue[] {
  const issues: InteractionIssue[] = [];
  const tagRe = /<(input|textarea|select|Input|Textarea|Select)\b([\s\S]*?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(content))) {
    const tagName = m[1];
    const attrs = m[2];
    const line = content.slice(0, m.index).split("\n").length;

    const hasValue = /\bvalue\s*=\s*\{/.test(attrs);
    const hasDefaultValue = /\bdefaultValue\s*=\s*/.test(attrs);
    const hasChange =
      /\bonChange\s*=\s*\{/.test(attrs) ||
      /\bonValueChange\s*=\s*\{/.test(attrs) ||
      /\bonInput\s*=\s*\{/.test(attrs);

    const isReadOnly = /\breadOnly\b|\bdisabled\b/.test(attrs);
    const isHidden = /\btype\s*=\s*['"]hidden['"]/.test(attrs);
    const isSubmitBtn = /\btype\s*=\s*['"](submit|reset|button)['"]/.test(attrs);
    if (isReadOnly || isHidden || isSubmitBtn) continue;

    if (hasValue && !hasChange && !hasDefaultValue) {
      issues.push({
        severity: "error",
        message: `<${tagName}> at line ${line} has \`value={...}\` but no onChange — React will warn and the field will be frozen. Add onChange or switch to defaultValue.`,
        line,
      });
    }
  }
  return issues;
}

// ── Links: <a> must have href OR onClick ──────────────────────────
function checkLinks(content: string): InteractionIssue[] {
  const issues: InteractionIssue[] = [];
  const tagRe = /<a\b([\s\S]*?)>/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(content))) {
    const attrs = m[1];
    const line = content.slice(0, m.index).split("\n").length;

    const hasHref = /\bhref\s*=\s*/.test(attrs);
    const hasClick = /\bonClick\s*=\s*\{/.test(attrs);

    if (!hasHref && !hasClick) {
      issues.push({
        severity: "warn",
        message: `<a> at line ${line} has neither href nor onClick — clicking it does nothing. Either add a destination or convert to <button>.`,
        line,
      });
      continue;
    }
    if (hasHref && !hasClick) {
      const hrefMatch = attrs.match(/\bhref\s*=\s*['"]([^'"]*)['"]/);
      if (hrefMatch && (hrefMatch[1].trim() === "" || hrefMatch[1].trim() === "#")) {
        issues.push({
          severity: "warn",
          message: `<a> at line ${line} has placeholder href="${hrefMatch[1]}" and no onClick — clicking it does nothing.`,
          line,
        });
      }
    }
  }
  return issues;
}

export function validateInteractions(path: string, content: string): InteractionIssue[] {
  if (!/\.(tsx|jsx)$/i.test(path)) return [];
  if (!content || content.trim().length === 0) return [];

  const fileName = path.split("/").pop() ?? path;
  const issues: InteractionIssue[] = [];

  // Tab/nav file → strict checks
  issues.push(...checkTabBar(content, fileName));
  // App.tsx → state-driven nav check
  issues.push(...checkAppNavigation(content, path));
  // Forms / inputs / links — apply to every JSX file
  issues.push(...checkForms(content));
  issues.push(...checkInputs(content));
  issues.push(...checkLinks(content));
  // Everything else → soft dead-handler scan
  if (!TAB_BAR_NAME_RE.test(fileName) && !/App\.tsx$/.test(fileName)) {
    issues.push(...checkGenericDeadHandlers(content));
  }

  // Dedupe by message+line
  const seen = new Set<string>();
  return issues.filter((i) => {
    const k = `${i.severity}|${i.line ?? ""}|${i.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Render an issues block for inclusion in an AI fix prompt.
export function renderInteractionIssuesForPrompt(issues: InteractionIssue[]): string {
  const errs = issues.filter((i) => i.severity === "error");
  const warns = issues.filter((i) => i.severity === "warn");
  const lines: string[] = [];
  if (errs.length > 0) {
    lines.push("ERRORS (must fix):");
    for (const e of errs) lines.push(`  - ${e.message}`);
  }
  if (warns.length > 0) {
    lines.push("WARNINGS (fix if related):");
    for (const w of warns) lines.push(`  - ${w.message}`);
  }
  return lines.join("\n");
}
