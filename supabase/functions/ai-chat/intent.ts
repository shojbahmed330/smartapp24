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

// Extract the "noun" the user is talking about ("settings page", "profile screen",
// "checkout flow"). Returns lowercase keywords like "settings", "profile", etc.
// Used to check whether the surface they're asking about already exists.
function extractSurfaceKeywords(userMessage: string): string[] {
  const out = new Set<string>();
  const re = /\b([a-z][\w-]{2,})\s+(?:page|screen|view|section|tab|feature|component|module|dialog|modal|sheet|drawer)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(userMessage))) out.add(m[1].toLowerCase());
  return Array.from(out);
}

// Check whether a "surface keyword" (e.g. "settings", "profile") already has a
// matching file in the project. Matches by filename or directory segment.
function surfaceExists(keyword: string, existingPaths: string[]): boolean {
  const k = keyword.toLowerCase();
  return existingPaths.some((p) => {
    const lower = p.toLowerCase();
    const base = lower.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "";
    return base === k
      || base.startsWith(k)
      || base.endsWith(k)
      || lower.includes(`/${k}.`)
      || lower.includes(`/${k}/`)
      || lower.includes(`/${k}page`)
      || lower.includes(`/${k}screen`);
  });
}

export function looksLikeTargetedFix(userMessage: string, existingPaths: string[] = []): boolean {
  // Targeted-fix mode = surgical edits on EXISTING files only.
  //
  // Decision tree:
  //   1. Full rebuild keywords ("from scratch", "notun kore banao") → false
  //   2. Explicit "new"/"another"/"notun" surface → false (always create new)
  //   3. "add/create/implement X page" where X ALREADY exists → true (patch)
  //   4. "add/create/implement X page" where X does NOT exist → false (create)
  //   5. Otherwise (fix/change/update/style tweak/bug) → true (surgical patch)

  const fullRebuild = /\b(rebuild|recreate|start over|from scratch|scrap|redo everything|new app|brand new|wipe|delete everything|reset (?:the )?app|abar (?:notun|new) (?:kore|theke)|notun kore (?:banao|baniye|build|toiri)|scratch theke|sob mucche|sob delete)\b/i.test(userMessage);
  if (fullRebuild) return false;

  // Strong "new" signals: user explicitly wants a brand new surface
  const explicitlyNew = /\b(?:new|another|extra|additional|notun|aro\s+ekta|r\s+ekta|second|2nd)\s+(?:ekta\s+)?[\w-]+\s*(?:page|screen|view|section|tab|feature|component)\b/i.test(userMessage);
  if (explicitlyNew) return false;

  // Detect "add/create/implement/build X page/screen/..." phrasing
  const addsSurface = /\b(add|create|implement|build|introduce|include|make)\s+(?:a |an |the |new |another |full |complete )*[\w-]+\s*(?:page|screen|view|section|tab|feature|component|module|dialog|modal|sheet|drawer)\b/i.test(userMessage)
    || /\b(?:page|screen|view|section|tab|feature|component|module)\s+(?:full(?:y)?\s+)?(?:add|implement|create|build|banao|toiri|koro)\b/i.test(userMessage)
    || /\b(?:full(?:y)?\s+)?implement\s+(?:koro|kor|hobe)\b/i.test(userMessage)
    || /\b[\w-]+\s+(?:page|screen|section|tab|feature|component)\s+(?:add|banao|toiri|implement|full)/i.test(userMessage);

  if (addsSurface) {
    // If the surface mentioned already exists in the project, treat it as a
    // targeted patch on that existing file. Otherwise let the planner create
    // a new one.
    const keywords = extractSurfaceKeywords(userMessage);
    if (keywords.length === 0) return false; // ambiguous → safer to plan new
    const allExist = keywords.every((k) => surfaceExists(k, existingPaths));
    return allExist;
  }

  return true;
}

// ────────────────────────────────────────────────────────────────────
// TRIVIAL EDIT detection
// ────────────────────────────────────────────────────────────────────
// A "trivial edit" = surface-only tweak that can NEVER break app architecture:
//   • color / background / text-color change
//   • font-size / padding / margin / spacing tweak
//   • rename a label / change button text
//   • toggle a single boolean / icon swap
//
// Trivial edits skip:
//   • Discovery (no need to read multiple files)
//   • Domain blueprint + design-token extraction
//   • Smoke test, API contract, prop contract, interaction validator
//   • Claude semantic-fix escalation
//   • Background memory extraction
//
// Kept: autoFix → localSyntaxFix → validateCode (syntax) → validateImports.
// That's the minimum needed to avoid shipping a broken file.
//
// Heuristics are conservative — anything ambiguous returns false so the
// full pipeline runs.
export function looksLikeTrivialEdit(userMessage: string): boolean {
  const msg = userMessage.trim();
  // Long messages are almost never trivial.
  if (msg.length > 240) return false;
  // Multi-sentence / multi-clause requests usually touch >1 concern.
  const sentenceCount = (msg.match(/[.!?।]\s|[\n\r]+/g) || []).length;
  if (sentenceCount > 2) return false;
  // Reject anything that smells like new feature / behavior change.
  const heavySignals = /\b(add|create|implement|build|introduce|new|remove|delete|refactor|rewrite|integrate|connect|api|database|supabase|auth|login|signup|route|navigation|state|hook|context|store|fetch|query|mutation|migration|table|schema|backend|edge\s*function|notun|toiri|banao|baniye|integrate\s*kor)\b/i;
  if (heavySignals.test(msg)) return false;

  // Positive signals: pure styling / wording / tiny tweaks.
  const trivialSignals = /\b(color|colour|background|bg|text\s*color|font(?:-?size)?|size|padding|margin|spacing|gap|border|radius|shadow|opacity|hover|rename|label|title|heading|placeholder|caption|wording|spelling|typo|copy|icon|emoji|capitali[sz]e|uppercase|lowercase|bold|italic|underline|align|center|centre|left|right|smaller|bigger|larger|wider|thinner|darker|lighter|rong|ronge|font\s*ta|color\s*ta|text\s*ta|label\s*ta|name\s*ta|chhoto|boro|halka|gaaro)\b/i;
  return trivialSignals.test(msg);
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
