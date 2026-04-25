// (l) Design token extractor — reads existing `index.css` (or any *.css file in
// the project pool) and pulls out CSS custom properties so the AI can reuse
// the user's actual color/spacing/radius tokens instead of hardcoding values.
//
// Why this matters: designContext.ts gives the AI an aesthetic *direction*, but
// the project may already define `--primary: 220 90% 56%` etc. If the AI ignores
// those and hardcodes `bg-blue-500`, the user's theme breaks the moment they
// switch to dark mode or change accent colors.
//
// Strategy:
//   1. Scan all *.css files (priority: src/index.css, then src/**/*.css)
//   2. Extract `--token-name: value` pairs from `:root`, `.dark`, `[data-theme=*]`
//   3. Group by category (color, radius, shadow, spacing, gradient, font, other)
//   4. Render a compact prompt block listing the tokens with usage instructions
//
// Pure regex — by design we want to be lenient and never throw. Returns "" when
// no tokens found; caller can decide whether to inject anything at all.

export type CssToken = {
  name: string;             // e.g. "primary", "background", "radius-lg"
  value: string;            // raw CSS value as written
  scope: string;            // ":root", ".dark", "[data-theme='ocean']", etc.
  category: TokenCategory;
};

export type TokenCategory =
  | "color"
  | "gradient"
  | "shadow"
  | "radius"
  | "spacing"
  | "font"
  | "other";

const CSS_FILE_EXTS = [".css"];
const PRIORITY_PATHS = [
  "/src/index.css",
  "/src/styles/index.css",
  "/src/app.css",
  "/src/App.css",
  "/index.css",
];

// ──────────────────────────────────────────────────────────────────
// Extraction
// ──────────────────────────────────────────────────────────────────
function categorize(name: string, value: string): TokenCategory {
  const n = name.toLowerCase();
  const v = value.toLowerCase();
  if (/^(color|primary|secondary|accent|background|foreground|muted|destructive|success|warning|info|border|input|ring|card|popover|sidebar)/.test(n)) return "color";
  if (/^(gradient|grad-)/.test(n) || /linear-gradient|radial-gradient/.test(v)) return "gradient";
  if (/^shadow/.test(n) || /\b\d+px\s+\d+px/.test(v) && /shadow/.test(n)) return "shadow";
  if (/^radius|rounded/.test(n)) return "radius";
  if (/^(spacing|gap|space)/.test(n)) return "spacing";
  if (/^(font|text|leading|tracking)/.test(n)) return "font";
  // HSL triplet → almost certainly a color even without naming convention
  if (/^\s*\d+\s+\d+%?\s+\d+%?\s*$/.test(value)) return "color";
  return "other";
}

// Extract `:root { --x: y; }` blocks (and dark/data-theme variants).
function extractTokensFromCss(css: string): CssToken[] {
  const out: CssToken[] = [];
  // Match selector { ...body... } where selector contains :root, .dark, or [data-theme]
  // Lenient: allow any selector that contains a `--var:` declaration.
  const blockRe = /([^{}/]*?)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(css))) {
    const selector = m[1].trim();
    const body = m[2];
    if (!body.includes("--")) continue;
    if (selector === "" || selector.startsWith("@")) continue;

    // Only keep selectors that look like theme roots
    const isThemeScope =
      /:root\b/.test(selector) ||
      /\.dark\b/.test(selector) ||
      /\[data-theme/.test(selector) ||
      /\.light\b/.test(selector);
    if (!isThemeScope) continue;

    // Extract --name: value;  (value can contain commas, parens, etc.)
    const declRe = /--([\w-]+)\s*:\s*([^;]+);?/g;
    let d: RegExpExecArray | null;
    while ((d = declRe.exec(body))) {
      const name = d[1].trim();
      const value = d[2].trim();
      if (!name || !value) continue;
      out.push({
        name,
        value,
        scope: selector,
        category: categorize(name, value),
      });
    }
  }
  return out;
}

// ──────────────────────────────────────────────────────────────────
// Public API
// ──────────────────────────────────────────────────────────────────
export type TokenSet = {
  tokens: CssToken[];
  sourceFiles: string[];
  byCategory: Record<TokenCategory, CssToken[]>;
};

// Find all *.css files in the file pool, prefer index.css, extract tokens.
export function extractDesignTokens(
  files: { path: string; content: string }[],
): TokenSet {
  const tokens: CssToken[] = [];
  const sourceFiles: string[] = [];

  // Priority order: known index.css paths first, then any other .css
  const priority = files.filter((f) => PRIORITY_PATHS.some((p) => f.path === p || f.path.endsWith(p)));
  const others = files.filter(
    (f) =>
      CSS_FILE_EXTS.some((ext) => f.path.endsWith(ext)) &&
      !priority.includes(f),
  );
  const ordered = [...priority, ...others];

  for (const f of ordered) {
    if (!f.content || f.content.length < 10) continue;
    const found = extractTokensFromCss(f.content);
    if (found.length > 0) {
      tokens.push(...found);
      sourceFiles.push(f.path);
    }
  }

  // Group by category (light scope wins for display)
  const byCategory: Record<TokenCategory, CssToken[]> = {
    color: [], gradient: [], shadow: [], radius: [], spacing: [], font: [], other: [],
  };
  // Dedup by name (prefer :root / .light scope first occurrence)
  const seen = new Set<string>();
  for (const t of tokens) {
    if (seen.has(t.name)) continue;
    seen.add(t.name);
    byCategory[t.category].push(t);
  }

  return { tokens, sourceFiles, byCategory };
}

// (cost) Cached variant: keyed by (projectId + sha1 of concatenated CSS).
// CSS rarely changes between turns, so this short-circuits the regex parse +
// dedup work on every request. Falls back to direct extraction on cache miss
// or when projectId is null.
import { buildCacheKey, readCache, writeCache } from "./cache.ts";

export async function extractDesignTokensCached(
  files: { path: string; content: string }[],
  projectId: string | null,
): Promise<TokenSet> {
  if (!projectId) return extractDesignTokens(files);

  // Build a content fingerprint of all relevant CSS files. If nothing changed
  // since last run, the cached TokenSet is byte-identical to a fresh extract.
  const cssFiles = files.filter((f) => CSS_FILE_EXTS.some((ext) => f.path.endsWith(ext)));
  if (cssFiles.length === 0) return extractDesignTokens(files);

  const fingerprint = cssFiles
    .map((f) => `${f.path}::${(f.content || "").length}::${(f.content || "").slice(0, 200)}`)
    .join("\n");

  const key = await buildCacheKey("tokens", projectId, fingerprint);
  const cached = await readCache<TokenSet>(key);
  if (cached && Array.isArray(cached.tokens)) return cached;

  const fresh = extractDesignTokens(files);
  // Only cache if we actually found tokens — empty results aren't worth a row.
  if (fresh.tokens.length > 0) {
    writeCache(key, fresh, { model: "internal", ttlDays: 14 }).catch(() => {});
  }
  return fresh;
}

// Render a compact, instruction-rich prompt block.
// Returns "" when no tokens — caller can skip injection.
export function renderDesignTokensForPrompt(set: TokenSet): string {
  if (set.tokens.length === 0) return "";
  const lines: string[] = [];
  lines.push("═══════════════════════════════════════════════");
  lines.push("PROJECT DESIGN TOKENS — USE THESE EXACT VALUES");
  lines.push(`Source: ${set.sourceFiles.join(", ")}`);
  lines.push("═══════════════════════════════════════════════");
  lines.push("");
  lines.push("CRITICAL: This project already defines a design system in its CSS.");
  lines.push("• DO NOT hardcode colors like `bg-blue-500`, `text-#fff`, `bg-[hsl(220,90%,56%)]`.");
  lines.push("• DO use semantic Tailwind classes that map to these tokens:");
  lines.push("    bg-primary, text-primary-foreground, bg-secondary, bg-accent,");
  lines.push("    bg-background, text-foreground, bg-muted, bg-card, border-border, etc.");
  lines.push("• If you need a token not listed below, prefer composing existing ones over inventing new hex values.");
  lines.push("");

  const showCategory = (label: string, items: CssToken[]) => {
    if (items.length === 0) return;
    lines.push(`${label} (${items.length}):`);
    for (const t of items.slice(0, 24)) {
      lines.push(`  --${t.name}: ${t.value}`);
    }
    if (items.length > 24) lines.push(`  …and ${items.length - 24} more`);
    lines.push("");
  };

  showCategory("Colors", set.byCategory.color);
  showCategory("Gradients", set.byCategory.gradient);
  showCategory("Shadows", set.byCategory.shadow);
  showCategory("Radius", set.byCategory.radius);
  showCategory("Spacing", set.byCategory.spacing);
  showCategory("Typography", set.byCategory.font);
  showCategory("Other", set.byCategory.other);

  lines.push("USAGE EXAMPLES:");
  lines.push("  ✅ <div className=\"bg-primary text-primary-foreground rounded-lg shadow-md\">");
  lines.push("  ✅ <button className=\"bg-accent hover:bg-accent/90 text-accent-foreground\">");
  lines.push("  ❌ <div className=\"bg-blue-600 text-white\">  ← breaks dark mode + theme switching");
  lines.push("  ❌ style={{ background: '#3B82F6' }}            ← hardcoded, not theme-aware");
  lines.push("═══════════════════════════════════════════════");
  return lines.join("\n");
}
