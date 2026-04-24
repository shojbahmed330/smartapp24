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
  return /live preview crashed|runtime crash|runtime error|\bbug\b|\bfix\b|not working|doesn'?t work|click\w*\s*(?:e\s*)?(?:hoi|hoy|kaj)|click.*(?:na|not)|button|nav|tab|somossa|problem|issue|crash|optional chaining|default values/i.test(userMessage);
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
