// User-message intent detection: targeted-fix vs resume vs file mentions.
// Pure functions — no I/O, no AI calls. Used by the orchestrator to decide
// which generation pipeline to run.

export function extractMentionedPaths(userMessage: string, existingPaths: string[] = []): string[] {
  const found = new Set<string>();
  const exact = /@?(\/src\/[\w./-]+\.(?:tsx?|jsx?|css|html))/gi;
  let match: RegExpExecArray | null;
  while ((match = exact.exec(userMessage))) found.add(match[1]);

  for (const path of existingPaths) {
    const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const withoutSlash = escaped.replace(/^\\\//, "");
    if (new RegExp(`(^|[^\\w/.-])@?(?:${escaped}|${withoutSlash})(?=$|[^\\w/.-])`, "i").test(userMessage)) {
      found.add(path);
    }
  }

  return Array.from(found);
}

export function looksLikeTargetedFix(userMessage: string): boolean {
  // Targeted-fix mode is restricted to surgical edits on EXISTING files only.
  // It must NEVER trigger when the user is asking to add a new page, screen,
  // feature, or section — those need normal planning so new files can be created.
  //
  // Rule of thumb:
  //   • Full rebuild keywords  → false (let normal planner run a full rebuild)
  //   • Add/implement/new keywords → false (let planner add new files)
  //   • Otherwise (fix/change/update/style tweak/bug) → true (surgical patch)

  const fullRebuild = /\b(rebuild|recreate|start over|from scratch|scrap|redo everything|new app|brand new|wipe|delete everything|reset (?:the )?app|abar (?:notun|new) (?:kore|theke)|notun kore (?:banao|baniye|build|toiri)|scratch theke|sob mucche|sob delete)\b/i.test(userMessage);
  if (fullRebuild) return false;

  // English: "add X", "create X", "implement X", "build X", "new X page/screen/feature/section/component"
  // Bangla/Banglish: "X add koro", "X banao", "X toiri koro", "X implement koro", "notun X", "ekta X"
  const addsNewSurface = /\b(add|create|implement|build|introduce|include|make)\s+(?:a |an |the |new |another |full |complete )*[\w-]+\s*(?:page|screen|view|section|tab|feature|component|module|dialog|modal|sheet|drawer)\b/i.test(userMessage)
    || /\b(?:new|another|extra|additional)\s+[\w-]+\s*(?:page|screen|view|section|tab|feature|component)\b/i.test(userMessage)
    || /\b(?:page|screen|view|section|tab|feature|component|module)\s+(?:full(?:y)?\s+)?(?:add|implement|create|build|banao|toiri|koro)\b/i.test(userMessage)
    || /\b(?:full(?:y)?\s+)?implement\s+(?:koro|kor|hobe)\b/i.test(userMessage)
    || /\b(notun|new)\s+(?:ekta\s+)?[\w-]+\s*(?:page|screen|feature|section|tab|component|add|banao|toiri|implement)/i.test(userMessage)
    || /\b[\w-]+\s+(?:page|screen|section|tab|feature|component)\s+(?:add|banao|toiri|implement|full)/i.test(userMessage);
  if (addsNewSurface) return false;

  return true;
}

export function looksLikeResume(userMessage: string): boolean {
  return /\b(resume|continue|keep going|pick up where|where you stopped|finish|complete)\b|RESUME REQUEST|continue from where|next theke|start koro|suru koro|shuru koro|theke\s+(?:suru|shuru)\s+koro|(?:jei|je|jey|jekhane|jeikhane).*?(?:ses|shesh).*?(?:korcho|korecho|hoise|hoyeche)/i.test(userMessage);
}

export function inferPathFromResumeName(name: string, existingPaths: string[]): string | null {
  const clean = name.trim().replace(/^`|`$/g, "").replace(/[.。]+$/g, "");
  if (!/\.(tsx?|jsx?|css|html)$/i.test(clean)) return null;
  if (clean.startsWith("/")) return clean;

  const exact = existingPaths.find((path) => path.split("/").pop()?.toLowerCase() === clean.toLowerCase());
  if (exact) return exact;

  if (/^app\.tsx$/i.test(clean)) return "/src/App.tsx";
  if (/^index\.html$/i.test(clean)) return "/index.html";
  if (/\.css$/i.test(clean)) return `/src/${clean}`;
  if (/mock|data|seed|fixture|categor|product|item|order|task|habit|todo/i.test(clean) && /\.ts$/i.test(clean)) {
    return `/src/data/${clean}`;
  }

  const base = clean.replace(/\.[^.]+$/, "");
  const screenNames = /^(Home|Today|Stats|Profile|AllItems|Add|Orders|Cart|Browser|Browse|Category|ProductDetails|Details|Settings|Search|Explore|Favorites|Checkout|Login|Signup|Dashboard|Calendar|Reports)$/i;
  if (/Screen|Page|View/i.test(base) || screenNames.test(base)) return `/src/screens/${clean}`;
  if (/^[A-Z]/.test(clean)) return `/src/components/${clean}`;
  return `/src/data/${clean}`;
}

export function extractResumePlannedPaths(userMessage: string, existingPaths: string[]): string[] {
  const plans: string[][] = [];
  const planRe = /Will\s+(?:create|patch)\s+\d+\s+files?(?:\s*\([^)]+\))?:\s*([^\n]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = planRe.exec(userMessage))) {
    const entries = match[1]
      .split(/\s*(?:→|,|->)\s*/)
      .map((part) => inferPathFromResumeName(part, existingPaths))
      .filter((path): path is string => Boolean(path));
    if (entries.length > 0) plans.push(entries);
  }

  const writePaths: string[] = [];
  const writeRe = /(?:Writing|Patching)\s+(\/src\/[\w./-]+\.(?:tsx?|jsx?|css|html)|[A-Za-z0-9_.-]+\.(?:tsx?|jsx?|css|html))/gi;
  while ((match = writeRe.exec(userMessage))) {
    const path = inferPathFromResumeName(match[1], existingPaths);
    if (path) writePaths.push(path);
  }

  const chosenPlan = plans.sort((a, b) => b.length - a.length)[0] ?? [];
  const merged = [...chosenPlan];
  for (const path of writePaths) if (!merged.includes(path)) merged.push(path);
  return merged;
}

export function orderResumeRepairPaths(paths: string[]): string[] {
  return [...paths].sort((a, b) => {
    const appA = /\/src\/app\.tsx$/i.test(a) || /\/app\.tsx$/i.test(a);
    const appB = /\/src\/app\.tsx$/i.test(b) || /\/app\.tsx$/i.test(b);
    if (appA !== appB) return appA ? -1 : 1;
    return a.localeCompare(b);
  });
}
