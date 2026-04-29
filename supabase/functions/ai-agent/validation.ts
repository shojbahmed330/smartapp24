// ═══════════════════════════════════════════════════════════════════════════
// VALIDATION + AUTO-FIX + QUALITY GATES
// ───────────────────────────────────────────────────────────────────────────
// Heuristic checks for project files (we can't run a real TS compiler in
// Deno, so this is a curated set of high-signal patterns):
//   • forbidden / unresolved imports
//   • unbalanced brackets, JSX tag mismatch
//   • runtime safety (.map / .length on possibly-undefined)
//   • missing default export on component files
//
// Plus the deterministic auto-fix engine that patches missing lucide-react /
// React imports, rewrites @/ aliases, and appends missing default exports
// after every write batch.
//
// Plus quality-gate runners (lint, a11y, security audit, tests) used by
// the run_quality_gates / accessibility_scan / security_audit / etc. tools.
//
// NOTE: This file will be split further into validation/, autofix/, and
// quality-gates/ sub-modules in a later phase. For now it's one file to
// keep the Phase 3a refactor low-risk.
// ═══════════════════════════════════════════════════════════════════════════

import type { ToolContext, ValidationIssue, GateFinding, GateResult, AutoFix } from "./types.ts";

export const FORBIDDEN_IMPORT_PATTERNS: { pattern: RegExp; reason: string; hint: string }[] = [
  { pattern: /^next(\/|$)/, reason: "next/* not allowed (Vite project, not Next.js)", hint: "Replace with plain React + relative imports." },
  { pattern: /^react-router/, reason: "react-router* not allowed in this stack", hint: "Use local component state for navigation (single-screen / tab state)." },
  { pattern: /^react-native/, reason: "react-native not allowed (web project)", hint: "Use plain divs + Tailwind classes." },
  { pattern: /^axios$/, reason: "axios not allowed — use fetch()", hint: "Swap `axios.get(url)` for `fetch(url).then(r => r.json())`." },
  { pattern: /^@\//, reason: "@/ path alias not configured — use relative imports", hint: "Convert `@/components/X` to `./components/X` (or `../`)." },
  { pattern: /^node:/, reason: "node: built-ins not available in browser", hint: "Remove or replace with browser equivalents." },
  { pattern: /^(fs|path|child_process|crypto|http|https|os|stream)$/, reason: "Node built-in not available in the browser", hint: "Use a browser-native API instead." },
];

// Bare-module imports are only allowed if they match this whitelist. Anything
// else means the model invented a package name. Relative imports (./, ../)
// and node:* / fs / path bypass this and go through forbidden checks above.
export const ALLOWED_BARE_PACKAGES = new Set<string>([
  "react",
  "react-dom",
  "react/jsx-runtime",
  "react-dom/client",
  "lucide-react",
  "framer-motion",
  "@supabase/supabase-js",
  "qrcode.react",
  "sonner",
  "clsx",
  "tailwind-merge",
]);

export function extractImports(src: string): string[] {
  const out: string[] = [];
  const re = /(?:^|\n)\s*(?:import\s[^'"`]*from\s*|import\s*)['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) out.push(m[1]);
  return out;
}

export function normalizePath(p: string): string {
  return p.startsWith("/") ? p : "/" + p;
}

export function resolveRelativeImport(
  fromPath: string,
  spec: string,
  allPaths: Set<string>,
): { ok: boolean; resolved: string | null } {
  const fromDir = fromPath.replace(/\/[^/]*$/, "");
  const segs = (fromDir + "/" + spec).split("/");
  const stack: string[] = [];
  for (const s of segs) {
    if (s === "" || s === ".") continue;
    if (s === "..") stack.pop();
    else stack.push(s);
  }
  const base = "/" + stack.join("/");
  const candidates = [
    base,
    base + ".ts",
    base + ".tsx",
    base + ".js",
    base + ".jsx",
    base + "/index.ts",
    base + "/index.tsx",
    base + "/index.js",
    base + "/index.jsx",
  ];
  for (const c of candidates) if (allPaths.has(c)) return { ok: true, resolved: c };
  return { ok: false, resolved: null };
}

// (ValidationIssue moved to ./types.ts)

// Strip strings, template literals, regex, line comments and block comments
// so structural counts (brackets, JSX) aren't confused by content. This is a
// best-effort scrubber, not a real parser.
export function stripStringsAndComments(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    // line comment
    if (c === "/" && c2 === "/") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    // block comment
    if (c === "/" && c2 === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    // strings
    if (c === '"' || c === "'") {
      const quote = c;
      i++;
      while (i < n && src[i] !== quote) {
        if (src[i] === "\\") i += 2;
        else if (src[i] === "\n") break;
        else i++;
      }
      i++;
      out += " ";
      continue;
    }
    // template literal — keep ${...} brackets so we still count them
    if (c === "`") {
      i++;
      while (i < n && src[i] !== "`") {
        if (src[i] === "\\") { i += 2; continue; }
        if (src[i] === "$" && src[i + 1] === "{") {
          out += "${";
          i += 2;
          let depth = 1;
          while (i < n && depth > 0) {
            if (src[i] === "{") depth++;
            else if (src[i] === "}") depth--;
            if (depth > 0) out += src[i];
            i++;
          }
          out += "}";
        } else {
          i++;
        }
      }
      i++;
      out += " ";
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

// Count brackets on a string already scrubbed of comments/strings.
export function bracketDelta(scrubbed: string): { round: number; curly: number; square: number } {
  let round = 0, curly = 0, square = 0;
  for (let i = 0; i < scrubbed.length; i++) {
    const c = scrubbed[i];
    if (c === "(") round++;
    else if (c === ")") round--;
    else if (c === "{") curly++;
    else if (c === "}") curly--;
    else if (c === "[") square++;
    else if (c === "]") square--;
  }
  return { round, curly, square };
}

// Heuristic JSX tag balance check. Counts opening tags vs closing tags vs
// self-closing on a scrubbed source. Fragments (<> </>) are counted too.
//
// IMPORTANT: TypeScript generics in .tsx files look like `<Foo>` too
// (e.g. `useState<Show | null>(...)`, `Array<T>`, `Map<K, V>`). Those are
// NOT JSX and must not be counted. Heuristic: a real JSX opener is preceded
// by start-of-file, whitespace, `(`, `{`, `,`, `>`, `=`, `&&`, `||`, `?`,
// `:`, `;`, or `return` — i.e. an *expression* position. A TS generic is
// preceded by an identifier or `)` (function call / type ref position).
export function jsxTagDelta(scrubbed: string): number {
  // Match `<Tag` with the preceding character captured so we can filter
  // out TypeScript generics. We allow "no preceding char" (start of input).
  const openRe = /(^|[\s(){}\[\],;=+\-*/%!&|?:<>~])<([A-Za-z][\w.-]*)(?=[\s/>])/g;
  let opens = 0;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(scrubbed)) !== null) {
    // The lookahead doesn't consume, so manually advance to avoid infinite loop on zero-width.
    if (m.index === openRe.lastIndex) openRe.lastIndex++;
    opens++;
  }
  const closes = (scrubbed.match(/<\/[A-Za-z][\w.-]*\s*>/g) || []).length;
  // `/>` for self-closing JSX. Exclude `</` (closing tag) and regex literals
  // are already stripped by stripStringsAndComments.
  const selfClose = (scrubbed.match(/(?<!<)\/>/g) || []).length;
  const fragOpen = (scrubbed.match(/<>/g) || []).length;
  const fragClose = (scrubbed.match(/<\/>/g) || []).length;
  return (opens + fragOpen) - (closes + selfClose + fragClose);
}

// Files that MUST default-export their main component for the runtime loader
// to mount them. The auto-heal layer also enforces this.
export function requiresDefaultExport(path: string): boolean {
  const p = normalizePath(path);
  return (
    p === "/src/App.tsx" ||
    p === "/src/App.jsx" ||
    /^\/src\/screens\//.test(p) ||
    /^\/src\/pages\//.test(p)
  );
}

// Cheap "looks like a React component file" test for runtime-safety scans.
export function isComponentFile(path: string, content: string): boolean {
  const p = normalizePath(path);
  if (!/\.(tsx|jsx)$/.test(p)) return false;
  return /<[A-Za-z]/.test(content); // contains JSX
}

// Patterns the heal layer uses; mirroring them here so issues are caught
// BEFORE the file ever runs in the preview.
export const RUNTIME_SAFETY_PATTERNS: { re: RegExp; problem: string; hint: string }[] = [
  // bare `.map(` on something that isn't obviously safe-guarded
  {
    re: /(?<![?.\w])([a-zA-Z_$][\w$]*)\.map\(/g,
    problem: "Possible unsafe `.map()` on a value that may be undefined",
    hint: "Use `(value ?? []).map(...)` or default the variable in destructuring.",
  },
  {
    re: /(?<![?.\w])([a-zA-Z_$][\w$]*)\.length(?![\w])/g,
    problem: "Possible unsafe `.length` on a value that may be undefined",
    hint: "Use `value?.length ?? 0`.",
  },
  {
    re: /(?<![?.\w])([a-zA-Z_$][\w$]*)\.toFixed\(/g,
    problem: "Possible unsafe `.toFixed()` on a value that may be undefined",
    hint: "Use `(value ?? 0).toFixed(n)`.",
  },
];

// Names we know are always safe (won't be undefined at runtime) so we don't
// flag `Math.max`, `JSON.stringify`, etc. as unsafe.
export const SAFE_GLOBAL_NAMES = new Set([
  "Math", "JSON", "Object", "Array", "String", "Number", "Boolean", "Date",
  "console", "window", "document", "navigator", "localStorage", "sessionStorage",
  "Promise", "Map", "Set", "Symbol", "Error", "RegExp", "Intl", "URL",
  "React", "props", "this", "self",
]);

export function scanRuntimeSafety(src: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const seen = new Set<string>(); // dedupe by (problem|name)
  for (const { re, problem, hint } of RUNTIME_SAFETY_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const name = m[1];
      if (SAFE_GLOBAL_NAMES.has(name)) continue;
      // skip `const { x = [] } = ...` — destructured-with-default values
      const defaultedDestructure = new RegExp(
        `\\{[^}]*\\b${name}\\s*=\\s*(?:\\[\\]|\\{\\}|0|""|''|null|false)`,
      );
      if (defaultedDestructure.test(src)) continue;
      const key = `${problem}|${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      issues.push({
        path: "",
        problem: `${problem} (\`${name}\`)`,
        severity: "warn",
        hint,
      });
      if (seen.size >= 6) return issues; // cap noise
    }
  }
  return issues;
}

// Verify that a named import actually exists in the target file. We do a
// shallow scan — looks for `export const X`, `export function X`,
// `export class/interface/type/enum X`, `export { X }`, `export default ... X`.
// If we can't be sure, we stay silent (warn-only would be too noisy).
export function fileExports(src: string): { named: Set<string>; hasDefault: boolean } {
  const named = new Set<string>();
  let hasDefault = false;
  const namedRe = /export\s+(?:(?:declare\s+)?(?:const|let|var|function|class|interface|type|enum))\s+([A-Za-z_$][\w$]*)/g;
  let m: RegExpExecArray | null;
  while ((m = namedRe.exec(src)) !== null) named.add(m[1]);
  const reExportRe = /export\s*\{([^}]+)\}/g;
  while ((m = reExportRe.exec(src)) !== null) {
    for (const part of m[1].split(",")) {
      const trimmed = part.trim().split(/\s+as\s+/i).pop()?.trim();
      if (trimmed && /^[A-Za-z_$][\w$]*$/.test(trimmed)) named.add(trimmed);
    }
  }
  if (/export\s+default\s/.test(src)) hasDefault = true;
  return { named, hasDefault };
}

export function parseImportNames(stmt: string): { default?: string; named: string[] } {
  const out: { default?: string; named: string[] } = { named: [] };
  // import Foo from '...'
  const def = stmt.match(/^\s*([A-Za-z_$][\w$]*)\s*(?:,|from)/);
  if (def) out.default = def[1];
  // import { A, B as C } from '...'
  const named = stmt.match(/\{([^}]+)\}/);
  if (named) {
    for (const part of named[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/i)[0].trim();
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) out.named.push(name);
    }
  }
  return out;
}

export function validateFile(
  path: string,
  content: string,
  allPaths: Set<string>,
  contentByPath?: Map<string, string>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!/\.(tsx?|jsx?)$/.test(path)) return issues;

  const scrubbed = stripStringsAndComments(content);

  // ── Bracket balance (now string/comment-aware) ─────────────────────────
  const delta = bracketDelta(scrubbed);
  if (delta.round !== 0) {
    issues.push({
      path,
      problem: `Unbalanced parentheses (${delta.round > 0 ? `${delta.round} extra '('` : `${-delta.round} extra ')'`})`,
      severity: "error",
      hint: "Re-read the file and match every '(' with a ')'.",
    });
  }
  if (delta.curly !== 0) {
    issues.push({
      path,
      problem: `Unbalanced braces (${delta.curly > 0 ? `${delta.curly} extra '{'` : `${-delta.curly} extra '}'`})`,
      severity: "error",
      hint: "Re-read the file and match every '{' with a '}'.",
    });
  }
  if (delta.square !== 0) {
    issues.push({
      path,
      problem: `Unbalanced brackets (${delta.square > 0 ? `${delta.square} extra '['` : `${-delta.square} extra ']'`})`,
      severity: "error",
      hint: "Re-read the file and match every '[' with a ']'.",
    });
  }

  // ── JSX tag balance ────────────────────────────────────────────────────
  if (/\.(tsx|jsx)$/.test(path) && /<[A-Za-z]/.test(scrubbed)) {
    const jsxDelta = jsxTagDelta(scrubbed);
    if (jsxDelta !== 0) {
      issues.push({
        path,
        problem: `Possible unclosed JSX tag (open vs close mismatch by ${jsxDelta})`,
        severity: jsxDelta > 0 ? "error" : "warn",
        hint: jsxDelta > 0
          ? "Add the missing `</Tag>` or convert to a self-closing `<Tag />`."
          : "Remove the extra `</Tag>` closing.",
      });
    }
  }

  // ── Default export requirement ─────────────────────────────────────────
  if (requiresDefaultExport(path) && !/export\s+default\s/.test(scrubbed)) {
    issues.push({
      path,
      problem: `Missing \`export default\` (required for ${path})`,
      severity: "error",
      hint: "Add `export default ComponentName;` at the bottom of the file.",
    });
  }

  // ── Imports ────────────────────────────────────────────────────────────
  // Re-extract on the original src so we can see the full statement for
  // named-import parsing.
  const importStmts: { spec: string; stmt: string }[] = [];
  const importRe = /(?:^|\n)\s*import\s[^\n]*?from\s*['"]([^'"]+)['"];?|(?:^|\n)\s*import\s*['"]([^'"]+)['"];?/g;
  let im: RegExpExecArray | null;
  while ((im = importRe.exec(content)) !== null) {
    importStmts.push({ spec: im[1] || im[2], stmt: im[0] });
  }

  for (const { spec, stmt } of importStmts) {
    // Forbidden first
    let forbidden = false;
    for (const f of FORBIDDEN_IMPORT_PATTERNS) {
      if (f.pattern.test(spec)) {
        issues.push({
          path,
          problem: `Forbidden import "${spec}" — ${f.reason}`,
          severity: "error",
          hint: f.hint,
        });
        forbidden = true;
        break;
      }
    }
    if (forbidden) continue;

    if (spec.startsWith(".")) {
      const r = resolveRelativeImport(normalizePath(path), spec, allPaths);
      if (!r.ok) {
        issues.push({
          path,
          problem: `Unresolved import "${spec}" — no matching file in project`,
          severity: "error",
          hint: "Either create the missing file or fix the import path. Use list_files first if unsure.",
        });
        continue;
      }
      // Cross-file export validation when we have the target's content
      if (r.resolved && contentByPath?.has(r.resolved)) {
        const targetSrc = contentByPath.get(r.resolved)!;
        const exports = fileExports(targetSrc);
        const want = parseImportNames(stmt);
        if (want.default && !exports.hasDefault) {
          issues.push({
            path,
            problem: `Imports default from "${spec}" but that file has no \`export default\``,
            severity: "error",
            hint: `Add \`export default ${want.default};\` to ${r.resolved}, or switch to a named import.`,
          });
        }
        for (const n of want.named) {
          if (!exports.named.has(n)) {
            issues.push({
              path,
              problem: `Imports \`${n}\` from "${spec}" but it isn't exported there`,
              severity: "error",
              hint: `Add \`export const ${n} = …\` (or \`export function ${n}\`) in ${r.resolved}.`,
            });
          }
        }
      }
    } else {
      // Bare module — must be in the allowed set
      if (!ALLOWED_BARE_PACKAGES.has(spec)) {
        issues.push({
          path,
          problem: `Unknown package "${spec}" — not in the allowed import set`,
          severity: "error",
          hint: `Allowed packages: ${[...ALLOWED_BARE_PACKAGES].slice(0, 6).join(", ")}, … . Use a relative import or remove this dependency.`,
        });
      }
    }
  }

  // ── Runtime-safety scan (only for component files) ─────────────────────
  if (isComponentFile(path, content)) {
    for (const w of scanRuntimeSafety(scrubbed)) {
      issues.push({ ...w, path });
    }
  }

  return issues;
}

export async function validateProject(
  ctx: ToolContext,
  filterPaths?: string[],
): Promise<{ ok: boolean; issues: ValidationIssue[]; checked: number }> {
  const { data, error } = await ctx.supabase
    .from("project_files")
    .select("path, content")
    .eq("project_id", ctx.projectId);
  if (error) return { ok: false, issues: [{ path: "*", problem: error.message, severity: "error" }], checked: 0 };

  const rows = (data ?? []) as { path: string; content: string }[];
  const allPaths = new Set(rows.map((r) => normalizePath(r.path)));
  // Index for cross-file export resolution.
  const contentByPath = new Map(rows.map((r) => [normalizePath(r.path), r.content]));
  const filterSet = filterPaths
    ? new Set(filterPaths.map((p) => normalizePath(p)))
    : null;

  const issues: ValidationIssue[] = [];
  let checked = 0;
  for (const row of rows) {
    const norm = normalizePath(row.path);
    if (filterSet && !filterSet.has(norm)) continue;
    checked++;
    issues.push(...validateFile(row.path, row.content, allPaths, contentByPath));
  }
  // Errors first, warns last — agent always sees the must-fix items at top.
  issues.sort((a, b) => {
    const sa = a.severity === "warn" ? 1 : 0;
    const sb = b.severity === "warn" ? 1 : 0;
    return sa - sb;
  });
  return { ok: issues.filter((i) => i.severity !== "warn").length === 0, issues, checked };
}

// ═══════════════════════════════════════════════════════════════════════════
// AUTO-FIX ENGINE (Phase 7 — Self-Healing / Self-Correction)
// ───────────────────────────────────────────────────────────────────────────
// Deterministic, side-effect-free transforms that resolve the most common
// classes of build/typecheck failures BEFORE asking the LLM to retry. Every
// fix is small, safe, and reversible. Each pass returns a list of human-
// readable fix descriptions so the agent can learn what was repaired.
//
// Categories handled:
//   1. Missing imports        — lucide-react icons + React hooks used in JSX/TSX
//   2. Forbidden imports      — @/ alias → relative path (when target resolvable)
//   3. Missing default export — auto-append for App/screens when a clear
//                               component identifier exists
//   4. Duplicate imports      — collapse two `import {x} from 'y'` lines
//   5. Stripped junk          — remove dangling `// ... rest of file` markers
// ═══════════════════════════════════════════════════════════════════════════

// All single-word PascalCase exports of `lucide-react` (subset — top ~250 most
// common icons). If the LLM uses an icon name not in this list, we leave it
// alone for the LLM to fix. Kept inline (no fetch) so this works offline.
export const LUCIDE_ICONS = new Set<string>([
  "Activity","AlertCircle","AlertTriangle","AlignCenter","AlignJustify","AlignLeft","AlignRight",
  "Anchor","Aperture","Archive","ArrowDown","ArrowDownCircle","ArrowDownLeft","ArrowDownRight",
  "ArrowLeft","ArrowLeftCircle","ArrowRight","ArrowRightCircle","ArrowUp","ArrowUpCircle",
  "ArrowUpLeft","ArrowUpRight","AtSign","Award","BarChart","BarChart2","BarChart3","Battery",
  "BatteryCharging","Bell","BellOff","BellRing","Bike","Bluetooth","Bold","Book","BookOpen",
  "Bookmark","Box","Briefcase","Brush","Bug","Building","Building2","Bus","Cake","Calculator",
  "Calendar","CalendarDays","Camera","CameraOff","Car","Cast","Check","CheckCheck","CheckCircle",
  "CheckCircle2","CheckSquare","ChefHat","ChevronDown","ChevronLeft","ChevronRight","ChevronUp",
  "ChevronsDown","ChevronsLeft","ChevronsRight","ChevronsUp","Chrome","Circle","Clipboard",
  "ClipboardCheck","ClipboardCopy","ClipboardList","Clock","Cloud","CloudDrizzle","CloudLightning",
  "CloudOff","CloudRain","CloudSnow","Code","Code2","Coffee","Coins","Columns","Command",
  "Compass","Contact","Copy","Copyright","CornerDownLeft","CornerDownRight","CornerUpLeft",
  "CornerUpRight","CreditCard","Crop","Cross","Crosshair","Crown","Cube","Database","Delete",
  "Diamond","Disc","DollarSign","Download","Droplet","Droplets","Dumbbell","Edit","Edit2","Edit3",
  "Egg","ExternalLink","Eye","EyeOff","Facebook","Factory","Fan","FastForward","Feather","File",
  "FileCheck","FileCode","FileImage","FilePlus","FileText","Files","Film","Filter","Fingerprint",
  "Flag","Flame","Flashlight","FlipHorizontal","FlipVertical","Folder","FolderOpen","FolderPlus",
  "Footprints","Forward","Frame","Frown","Gamepad","Gamepad2","Gauge","Gem","Gift","Github",
  "Globe","Globe2","GraduationCap","Grid","Grid3x3","Hammer","Hand","HardDrive","Hash","Headphones",
  "Heart","HeartOff","HelpCircle","Hexagon","History","Home","Hourglass","IceCream","Image",
  "ImageOff","ImagePlus","Inbox","Info","Instagram","Italic","Joystick","Key","Keyboard","Lamp",
  "Landmark","Languages","Laptop","Laugh","Layers","Layout","LayoutDashboard","LayoutGrid",
  "LayoutList","Leaf","LifeBuoy","Lightbulb","Link","Link2","Linkedin","List","ListChecks",
  "ListOrdered","Loader","Loader2","Lock","LogIn","LogOut","Mail","MailCheck","MailOpen","MailPlus",
  "Map","MapPin","Maximize","Maximize2","Medal","Megaphone","Menu","MessageCircle","MessageSquare",
  "Mic","MicOff","Minimize","Minimize2","Minus","MinusCircle","MinusSquare","Monitor","Moon",
  "MoreHorizontal","MoreVertical","Mountain","Mouse","Move","Music","Music2","Navigation","Network",
  "Newspaper","Notebook","Octagon","Package","Package2","PackageCheck","PackageOpen","Palette",
  "Paperclip","Pause","PauseCircle","PenLine","PenTool","Pencil","Percent","Phone","PhoneCall",
  "PhoneOff","PieChart","Pin","PinOff","Plane","Play","PlayCircle","Plug","Plus","PlusCircle",
  "PlusSquare","Pocket","Podcast","Power","Printer","Puzzle","QrCode","Quote","Radio","Receipt",
  "Recycle","RefreshCcw","RefreshCw","Repeat","Reply","Rewind","Rocket","Rss","Ruler","Save",
  "Scale","Scan","ScanLine","School","Scissors","Screen","ScreenShare","Search","Send","Server",
  "Settings","Settings2","Share","Share2","Shield","ShieldAlert","ShieldCheck","ShieldOff",
  "Ship","Shirt","ShoppingBag","ShoppingCart","Shovel","Shuffle","Sidebar","Sigma","Signal",
  "Siren","SkipBack","SkipForward","Slack","Slash","Sliders","SlidersHorizontal","Smartphone",
  "Smile","Snowflake","Sofa","Soup","Speaker","Sparkles","Speech","Spline","Split","Square",
  "Star","StarHalf","StarOff","StepBack","StepForward","Stethoscope","Sticker","StickyNote",
  "StopCircle","Store","Sun","Sunrise","Sunset","Table","Tablet","Tag","Tags","Target","Tent",
  "Terminal","ThermometerSun","ThumbsDown","ThumbsUp","Ticket","Timer","ToggleLeft","ToggleRight",
  "Tool","ToyBrick","Train","Trash","Trash2","TreePine","TrendingDown","TrendingUp","Triangle",
  "Trophy","Truck","Tv","Twitch","Twitter","Type","Umbrella","Underline","Undo","Undo2","Unlock",
  "Upload","UploadCloud","User","UserCheck","UserCircle","UserMinus","UserPlus","UserX","Users",
  "Utensils","Variable","Verified","Vibrate","Video","VideoOff","View","Voicemail","Volume",
  "Volume1","Volume2","VolumeX","Wallet","Wand","Wand2","Watch","Waves","Webcam","Wifi","WifiOff",
  "Wind","Wine","Workflow","Wrench","X","XCircle","XOctagon","XSquare","Youtube","Zap","ZapOff",
  "ZoomIn","ZoomOut",
]);

// React hooks/named exports we can auto-import. Order matters for de-dup.
export const REACT_NAMED = new Set<string>([
  "useState","useEffect","useRef","useMemo","useCallback","useReducer","useContext","useId",
  "useLayoutEffect","useTransition","useDeferredValue","useSyncExternalStore",
  "Fragment","createContext","forwardRef","memo","lazy","Suspense","Children","cloneElement",
]);

// Match identifiers used in JSX as components <Foo …> or <Foo/> or <Foo>
export function findUsedComponentIdents(src: string): Set<string> {
  const out = new Set<string>();
  const re = /<([A-Z][A-Za-z0-9_]*)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) out.add(m[1]);
  return out;
}

// Match identifiers referenced as bare calls/values: `useState(`, `Fragment`,
// destructured uses, etc. We only need a coarse scan — false positives are
// harmless because we only auto-import names from a closed whitelist.
export function findUsedBareIdents(src: string): Set<string> {
  const out = new Set<string>();
  const re = /\b([A-Za-z_][A-Za-z0-9_]*)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) out.add(m[1]);
  return out;
}

// Parse an entire file's import map: module spec → { default?, named:Set }
export function parseImportMap(src: string): Map<string, { default?: string; named: Set<string>; raw: string }> {
  const map = new Map<string, { default?: string; named: Set<string>; raw: string }>();
  const re = /(?:^|\n)\s*import\s+([^'"`\n]+?)\s+from\s*['"]([^'"]+)['"];?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const clause = m[1].trim();
    const spec = m[2];
    const entry = map.get(spec) ?? { named: new Set<string>(), raw: m[0] };
    // default import: `Foo` or `Foo, { a, b }`
    const defMatch = clause.match(/^([A-Za-z_$][\w$]*)\s*(?:,|$)/);
    if (defMatch && !clause.startsWith("{")) entry.default = defMatch[1];
    // named imports
    const namedBlock = clause.match(/\{([^}]+)\}/);
    if (namedBlock) {
      for (const part of namedBlock[1].split(",")) {
        const name = part.trim().split(/\s+as\s+/)[0].trim();
        if (name) entry.named.add(name);
      }
    }
    map.set(spec, entry);
  }
  return map;
}

// Insert/upsert imports at the top of the file (after any existing imports).
export function upsertImport(src: string, spec: string, names: string[], asDefault: string | null = null): string {
  const importMap = parseImportMap(src);
  const existing = importMap.get(spec);
  const wantNamed = new Set(names);
  if (existing) {
    // Merge — only rewrite if there's something new
    const newNamed = [...existing.named, ...wantNamed].filter((v, i, a) => a.indexOf(v) === i).sort();
    const sameNamed = newNamed.length === existing.named.size;
    const sameDefault = (asDefault ?? existing.default) === existing.default;
    if (sameNamed && sameDefault) return src;
    const def = asDefault ?? existing.default;
    const namedPart = newNamed.length ? `{ ${newNamed.join(", ")} }` : "";
    const clause = [def, namedPart].filter(Boolean).join(", ");
    const newLine = `import ${clause} from "${spec}";`;
    return src.replace(existing.raw, "\n" + newLine);
  }
  // Insert a fresh import after the last existing import line, or at the top.
  const lastImportRe = /(^|\n)\s*import\s[^\n]*\n/g;
  let lastEnd = 0;
  let m: RegExpExecArray | null;
  while ((m = lastImportRe.exec(src)) !== null) lastEnd = m.index + m[0].length;
  const namedPart = names.length ? `{ ${names.sort().join(", ")} }` : "";
  const clause = [asDefault, namedPart].filter(Boolean).join(", ");
  const line = `import ${clause} from "${spec}";\n`;
  if (lastEnd > 0) return src.slice(0, lastEnd) + line + src.slice(lastEnd);
  return line + src;
}

// Resolve `@/foo/bar` to relative path from `fromPath`, given allPaths.
export function resolveAliasToRelative(fromPath: string, alias: string, allPaths: Set<string>): string | null {
  // alias like "@/components/Foo" → try "/src/components/Foo(.tsx|.ts|...)"
  const sub = alias.replace(/^@\//, "");
  const bases = ["/src/" + sub, "/" + sub];
  for (const b of bases) {
    const candidates = [b, b + ".ts", b + ".tsx", b + ".js", b + ".jsx", b + "/index.ts", b + "/index.tsx"];
    for (const c of candidates) {
      if (allPaths.has(c)) {
        const fromDir = fromPath.replace(/\/[^/]*$/, "");
        let rel = relativizePath(fromDir, b);
        if (!rel.startsWith(".")) rel = "./" + rel;
        return rel;
      }
    }
  }
  return null;
}

export function relativizePath(fromDir: string, toAbs: string): string {
  const f = fromDir.replace(/^\//, "").split("/").filter(Boolean);
  const t = toAbs.replace(/^\//, "").split("/").filter(Boolean);
  let i = 0;
  while (i < f.length && i < t.length && f[i] === t[i]) i++;
  const ups = f.slice(i).map(() => "..");
  const downs = t.slice(i);
  return [...ups, ...downs].join("/") || ".";
}

// Best-effort default-export inference. Looks for `function Name() {…}` or
// `const Name = …` whose name matches the file basename (PascalCase).
export function inferDefaultExportIdent(path: string, src: string): string | null {
  const base = (path.split("/").pop() || "").replace(/\.(tsx?|jsx?)$/, "");
  if (!/^[A-Z][A-Za-z0-9_]*$/.test(base)) return null;
  const re = new RegExp(`(?:function|const|class)\\s+${base}\\b`);
  if (re.test(src)) return base;
  return null;
}

// (AutoFix moved to ./types.ts)

export function autoFixFile(
  path: string,
  content: string,
  allPaths: Set<string>,
): { content: string; fixes: AutoFix[] } {
  const fixes: AutoFix[] = [];
  if (!/\.(tsx?|jsx?)$/.test(path)) return { content, fixes };

  let src = content;

  // 1. Remove obvious truncation markers ("// ... rest of file" etc.).
  const junkRe = /^\s*\/\/\s*\.\.\.\s*(rest of file|keep existing|unchanged).*$/gim;
  if (junkRe.test(src)) {
    src = src.replace(junkRe, "");
    fixes.push({ path, fix: "Removed truncation placeholder comment" });
  }

  // 2. Rewrite @/ alias imports to relative paths when resolvable.
  const aliasRe = /(\bfrom\s*['"])@\/([^'"]+)(['"])/g;
  src = src.replace(aliasRe, (_full, lead, sub, tail) => {
    const rel = resolveAliasToRelative(normalizePath(path), "@/" + sub, allPaths);
    if (rel) {
      fixes.push({ path, fix: `Rewrote alias import "@/${sub}" → "${rel}"` });
      return `${lead}${rel}${tail}`;
    }
    return _full;
  });

  // 3. Strip forbidden react-router imports (leave a comment so the LLM can
  //    re-implement nav using local state).
  const rrRe = /(?:^|\n)\s*import\s[^\n]*from\s*['"]react-router(?:-dom)?['"];?/g;
  if (rrRe.test(src)) {
    src = src.replace(rrRe, "\n// [auto-fix] removed react-router import — use local state for navigation");
    fixes.push({ path, fix: "Stripped forbidden react-router import" });
  }

  // 4. Auto-add missing imports (lucide-react icons + React named exports).
  const importMap = parseImportMap(src);
  const lucideExisting = importMap.get("lucide-react")?.named ?? new Set<string>();
  const reactExisting = importMap.get("react")?.named ?? new Set<string>();

  const usedComponents = findUsedComponentIdents(src);
  const usedBare = findUsedBareIdents(src);

  // Lucide icons used in JSX but not imported.
  const missingLucide: string[] = [];
  for (const ident of usedComponents) {
    if (LUCIDE_ICONS.has(ident) && !lucideExisting.has(ident)) {
      // Make sure it's not coming from another import line.
      let importedElsewhere = false;
      for (const [spec, entry] of importMap) {
        if (spec === "lucide-react") continue;
        if (entry.named.has(ident) || entry.default === ident) { importedElsewhere = true; break; }
      }
      if (!importedElsewhere) missingLucide.push(ident);
    }
  }
  if (missingLucide.length > 0) {
    src = upsertImport(src, "lucide-react", missingLucide);
    fixes.push({ path, fix: `Auto-imported lucide-react: ${missingLucide.join(", ")}` });
  }

  // React hooks/named exports used but not imported.
  const missingReact: string[] = [];
  for (const ident of usedBare) {
    if (REACT_NAMED.has(ident) && !reactExisting.has(ident)) {
      let importedElsewhere = false;
      for (const [spec, entry] of importMap) {
        if (spec === "react") continue;
        if (entry.named.has(ident)) { importedElsewhere = true; break; }
      }
      if (!importedElsewhere) missingReact.push(ident);
    }
  }
  if (missingReact.length > 0) {
    src = upsertImport(src, "react", missingReact);
    fixes.push({ path, fix: `Auto-imported react: ${missingReact.join(", ")}` });
  }

  // 5. Add missing default export if the file requires one and we can infer
  //    a clear identifier.
  if (requiresDefaultExport(path) && !/export\s+default\s/.test(stripStringsAndComments(src))) {
    const ident = inferDefaultExportIdent(path, src);
    if (ident) {
      src = src.trimEnd() + `\n\nexport default ${ident};\n`;
      fixes.push({ path, fix: `Appended \`export default ${ident};\`` });
    }
  }

  return { content: src, fixes };
}

// Run auto-fix across a batch of files, persisting any changes back to
// project_files. Returns the list of human-readable fixes applied.
export async function autoFixBatch(
  ctx: ToolContext,
  paths: string[],
): Promise<{ fixes: AutoFix[]; changedPaths: string[] }> {
  if (paths.length === 0) return { fixes: [], changedPaths: [] };
  const { data, error } = await ctx.supabase
    .from("project_files")
    .select("path, content")
    .eq("project_id", ctx.projectId);
  if (error || !data) return { fixes: [], changedPaths: [] };

  const rows = data as { path: string; content: string }[];
  const allPaths = new Set(rows.map((r) => normalizePath(r.path)));
  const targetSet = new Set(paths.map((p) => normalizePath(p)));

  const allFixes: AutoFix[] = [];
  const changedPaths: string[] = [];
  const updates: { project_id: string; user_id: string; path: string; content: string; updated_at: string }[] = [];
  const now = new Date().toISOString();

  for (const row of rows) {
    if (!targetSet.has(normalizePath(row.path))) continue;
    const { content: fixed, fixes } = autoFixFile(row.path, row.content, allPaths);
    if (fixed !== row.content && fixes.length > 0) {
      updates.push({
        project_id: ctx.projectId,
        user_id: ctx.userId,
        path: row.path,
        content: fixed,
        updated_at: now,
      });
      changedPaths.push(row.path);
      allFixes.push(...fixes);
      ctx.readCache.set(normalizePath(row.path), { result: { path: row.path, content: fixed }, reads: 0 });
    }
  }

  if (updates.length > 0) {
    await ctx.supabase.from("project_files").upsert(updates, { onConflict: "project_id,path" });
    for (const u of updates) {
      ctx.filesChanged.push({ path: u.path, action: "updated" });
    }
  }
  return { fixes: allFixes, changedPaths };
}

// ═══════════════════════════════════════════════════════════════════════════
// QUALITY GATES ENGINE (Phase 10)
// ───────────────────────────────────────────────────────────────────────────
// Deterministic, in-engine quality checks that mirror what `eslint`, `tsc`,
// `vitest`, `axe-core`, and a security audit would flag — but executed inside
// the Deno edge function (no shell, no Node, no install). The agent calls
// `run_quality_gates` to get a single PASS/FAIL verdict across all gates,
// or individual `code_quality_lint` / `accessibility_scan` / `security_audit`
// / `run_tests` tools to drill into one gate.
// ═══════════════════════════════════════════════════════════════════════════

// (GateFinding moved to ./types.ts)

// (GateResult moved to ./types.ts)

// ── Lint rules (ESLint-style heuristics, regex-based, AST-free) ───────────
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
