// Post-generation smoke test — trace the app's main user flow ACROSS files.
//
// After every file is generated, we sweep the full project to verify the
// minimum viable UX path actually works:
//
//   1. App.tsx imports the BottomTabBar (or equivalent nav)
//   2. App.tsx holds screen/tab state and passes a setter to the tab bar
//   3. BottomTabBar's tab buttons call that setter
//   4. App.tsx conditionally renders the screen matching that state
//   5. Each screen imports the mock data using the contract path
//   6. Each screen actually USES at least one field from the mock data (no dead screens)
//
// We DO NOT execute code — we statically analyze the written files and return a
// list of broken links in the chain. The orchestrator can then ask the AI to
// fix App.tsx (or whichever file is the weak link) before declaring success.

export type FlowIssue = {
  severity: "error" | "warn";
  file?: string;
  message: string;
  hint?: string;
};

type WrittenFile = { path: string; content: string };

const TAB_BAR_RE = /(?:BottomTabBar|TabBar|BottomNav|NavBar|Tabs)/;
const NAV_SETTER_RE = /\b(onTabChange|onChange|onSelect|onNavigate|setActiveTab|setTab|setCurrentTab|setScreen|setView)\b/;

function findFile(files: WrittenFile[], pattern: RegExp): WrittenFile | null {
  return files.find((f) => pattern.test(f.path)) ?? null;
}

function findAllFiles(files: WrittenFile[], pattern: RegExp): WrittenFile[] {
  return files.filter((f) => pattern.test(f.path));
}

// Extract import sources from a file (relative + bare).
function extractImports(content: string): string[] {
  const out: string[] = [];
  const re = /^\s*import\s+[\s\S]*?from\s+['"]([^'"]+)['"]/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) out.push(m[1]);
  return out;
}

export function smokeTraceFlow(
  files: WrittenFile[],
  contractKeys: string[] = []
): FlowIssue[] {
  const issues: FlowIssue[] = [];
  if (!files || files.length === 0) return issues;

  const appFile = findFile(files, /\/(?:src\/)?App\.tsx$/i);
  if (!appFile) {
    issues.push({
      severity: "error",
      message: "No App.tsx found — app has no entry point.",
    });
    return issues;
  }

  const tabBarFile = findFile(files, /\/(?:components|nav)\/[^/]*(?:BottomTabBar|TabBar|BottomNav|Tabs)[^/]*\.tsx$/i);
  const screenFiles = findAllFiles(files, /\/(?:screens|pages)\/[^/]+\.tsx$/i);
  const mockFile = findFile(files, /\/data\/[^/]+\.tsx?$/i);

  // ── 1. App.tsx imports the tab bar ──
  if (tabBarFile) {
    const appImports = extractImports(appFile.content);
    const importsTabBar = appImports.some((src) => /BottomTabBar|TabBar|BottomNav|Tabs/i.test(src));
    if (!importsTabBar) {
      issues.push({
        severity: "error",
        file: appFile.path,
        message: "App.tsx does not import the tab bar component — bottom navigation will not render.",
        hint: `Add an import for ${tabBarFile.path} and render it inside the app shell.`,
      });
    }
  }

  // ── 2. App.tsx holds screen/tab state ──
  const hasNavState =
    /useState\s*(?:<[^>]+>)?\s*\(\s*['"`][a-zA-Z0-9_-]+['"`]\s*\)/.test(appFile.content);
  if (!hasNavState) {
    issues.push({
      severity: "error",
      file: appFile.path,
      message: "App.tsx has no useState('initialTab') for screen navigation — tab clicks cannot switch screens.",
      hint: "Add: const [activeTab, setActiveTab] = useState('home');",
    });
  }

  // ── 3. App.tsx passes a setter to the tab bar ──
  // Look for <BottomTabBar ... onTabChange={...} /> or similar
  if (tabBarFile) {
    const tagName = tabBarFile.path.split("/").pop()?.replace(/\.tsx?$/, "") ?? "BottomTabBar";
    const tagRe = new RegExp(`<${tagName}\\b([\\s\\S]*?)/?>`, "m");
    const tagMatch = appFile.content.match(tagRe);
    if (tagMatch) {
      if (!NAV_SETTER_RE.test(tagMatch[1])) {
        issues.push({
          severity: "error",
          file: appFile.path,
          message: `App.tsx renders <${tagName}/> but does not pass any setter prop (onTabChange / onSelect / setActiveTab) — clicks have nowhere to go.`,
          hint: `Pass: <${tagName} activeTab={activeTab} onTabChange={setActiveTab} ... />`,
        });
      }
    } else if (TAB_BAR_RE.test(appFile.content)) {
      // mentioned but not actually rendered
      issues.push({
        severity: "warn",
        file: appFile.path,
        message: `App.tsx mentions ${tagName} but does not render it as a JSX element.`,
      });
    }
  }

  // ── 4. App.tsx conditionally renders multiple screens ──
  if (screenFiles.length >= 2) {
    const renderedScreens = screenFiles.filter((s) => {
      const cmp = s.path.split("/").pop()?.replace(/\.tsx?$/, "") ?? "";
      if (!cmp) return false;
      return new RegExp(`<${cmp}\\b`).test(appFile.content);
    });
    if (renderedScreens.length < 2) {
      issues.push({
        severity: "error",
        file: appFile.path,
        message: `App.tsx only renders ${renderedScreens.length} screen(s) but ${screenFiles.length} were generated — most tabs will show nothing.`,
        hint: "Use a switch/ternary on activeTab to render each screen component.",
      });
    } else {
      // Check for conditional rendering tied to nav state.
      const condRe =
        /(?:===\s*['"`][a-zA-Z0-9_-]+['"`]\s*&&\s*<[A-Z])|(?:switch\s*\(\s*[a-zA-Z_$][\w$]*\s*\)\s*\{[\s\S]*?case\s+['"`])|(?:\?\s*<[A-Z][\w]*\s*\/?\s*>?[\s\S]*?:\s*<[A-Z])/;
      if (!condRe.test(appFile.content)) {
        issues.push({
          severity: "warn",
          file: appFile.path,
          message: "App.tsx renders multiple screens but doesn't appear to switch between them based on tab state.",
          hint: "Wrap each screen in a condition like `activeTab === 'home' && <Home />`.",
        });
      }
    }
  }

  // ── 5. Tab bar buttons must wire onClick to setter ──
  if (tabBarFile) {
    const buttonCount = (tabBarFile.content.match(/<(?:button|Button|Pressable|TouchableOpacity)\b/g) || []).length;
    const onClickCount = (tabBarFile.content.match(/\bon(?:Click|Press)\s*=\s*\{/g) || []).length;
    if (buttonCount > 0 && onClickCount === 0) {
      issues.push({
        severity: "error",
        file: tabBarFile.path,
        message: `Tab bar has ${buttonCount} button(s) but ZERO onClick handlers — entire bar is dead.`,
      });
    } else if (buttonCount > onClickCount) {
      issues.push({
        severity: "warn",
        file: tabBarFile.path,
        message: `Tab bar has ${buttonCount} buttons but only ${onClickCount} onClick handlers — some tabs may be inactive.`,
      });
    }
    if (!NAV_SETTER_RE.test(tabBarFile.content)) {
      issues.push({
        severity: "error",
        file: tabBarFile.path,
        message: "Tab bar component never references a setter prop (onTabChange / onSelect / setActiveTab) — clicks won't propagate to App.",
      });
    }
  }

  // ── 6. Each screen consumes the mock data ──
  if (mockFile && contractKeys.length > 0 && screenFiles.length > 0) {
    for (const screen of screenFiles) {
      const importsMock = /from\s+['"][^'"]*\/data\/[^'"]+['"]/.test(screen.content);
      if (!importsMock) {
        issues.push({
          severity: "warn",
          file: screen.path,
          message: `${screen.path.split("/").pop()} doesn't import the mock data file — it may render an empty/static screen.`,
        });
        continue;
      }
      const usesAnyKey = contractKeys.some((k) => new RegExp(`\\.${k}\\b`).test(screen.content));
      if (!usesAnyKey) {
        issues.push({
          severity: "warn",
          file: screen.path,
          message: `${screen.path.split("/").pop()} imports mock data but doesn't read any contract key (${contractKeys.join(", ")}). Likely a dead screen.`,
        });
      }
    }
  }

  return issues;
}

// Pick the SINGLE file most responsible for the broken flow so we can ask the
// AI for one targeted rewrite (cheaper than fixing every file).
export function pickPrimaryFixTarget(issues: FlowIssue[]): string | null {
  const errs = issues.filter((i) => i.severity === "error" && i.file);
  if (errs.length === 0) return null;
  // Prefer App.tsx (it's almost always the orchestration weak link)
  const appErr = errs.find((e) => /App\.tsx$/i.test(e.file ?? ""));
  if (appErr) return appErr.file ?? null;
  return errs[0].file ?? null;
}

export function renderFlowIssuesForPrompt(issues: FlowIssue[]): string {
  const errs = issues.filter((i) => i.severity === "error");
  const warns = issues.filter((i) => i.severity === "warn");
  const lines: string[] = [];
  if (errs.length > 0) {
    lines.push("FLOW ERRORS (must fix — app's main user path is broken):");
    for (const e of errs) {
      lines.push(`  - [${e.file ?? "?"}] ${e.message}${e.hint ? `\n      → ${e.hint}` : ""}`);
    }
  }
  if (warns.length > 0) {
    lines.push("FLOW WARNINGS:");
    for (const w of warns) {
      lines.push(`  - [${w.file ?? "?"}] ${w.message}${w.hint ? `\n      → ${w.hint}` : ""}`);
    }
  }
  return lines.join("\n");
}
