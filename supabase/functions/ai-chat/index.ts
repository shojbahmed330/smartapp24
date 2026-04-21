// Lovable AI edge function — STREAMING file-by-file mobile app generation.
// PLAN/CHAT modes return JSON. GENERATE/EDIT modes stream SSE events:
//   { type: "status", message }  — progress updates
//   { type: "stub", path, content }  — pre-generated baseline (Layer 2.5)
//   { type: "file", path, content }  — a finished file
//   { type: "done", summary }  — final summary
//   { type: "error", message }  — error
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { detectBlueprint, listBlueprintNames, GENERIC_BLUEPRINT } from "./blueprints.ts";
import { validateCode, validateImports, runtimeSmokeCheck, type ValidationError } from "./validator.ts";
import { autoFix } from "./autofix.ts";
import { localSyntaxFix } from "./localfix.ts";
import { lightTypeCheck } from "./typecheck.ts";
import { renderSummaries, buildStateSnapshot, type RecentError } from "./summarize.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GATEWAY = "https://openrouter.ai/api/v1/chat/completions";
// (m) Multi-model fallback chain. Different models make different mistakes —
// when the primary keeps producing broken output, the next model in the chain takes over.
// Order: cheap+fast strong coder → cheap diverse fallback → mid-tier safety net.
// (cost) Default model temporarily switched to GPT-4o-mini for cheaper testing.
// To switch back to Claude Haiku later, restore the commented MODEL line below
// and move "openai/gpt-4o-mini" back into FALLBACK_MODELS.
// const MODEL = "anthropic/claude-haiku-4.5";
const MODEL = "openai/gpt-4o-mini";
const FALLBACK_MODELS = [
  "deepseek/deepseek-chat-v3.1",
  // "anthropic/claude-haiku-4.5",
];
// Pick the next model in the chain; returns null when exhausted.
function nextModel(current: string): string | null {
  if (current === MODEL) return FALLBACK_MODELS[0] ?? null;
  const idx = FALLBACK_MODELS.indexOf(current);
  if (idx === -1) return null;
  return FALLBACK_MODELS[idx + 1] ?? null;
}

const MOBILE_RULES = `
CRITICAL — generated app MUST look and FEEL like a NATIVE MOBILE APP (iOS/Android), NOT a website, NOT a toy demo:

LAYOUT (non-negotiable):
- Root container: min-h-screen w-full flex items-center justify-center bg-neutral-100
- Phone frame: relative mx-auto w-full max-w-[420px] h-[100dvh] bg-white overflow-hidden flex flex-col
- TOP APP BAR: fixed-feel header (sticky top-0 z-30), title + optional left back icon + right action icon. Height 56px. Use safe-area top padding (pt-3).
- CONTENT: flex-1 overflow-y-auto with bottom padding (pb-24) so the tab bar never covers content.
- BOTTOM TAB BAR: sticky bottom-0 z-30, 4-5 icons via lucide-react, active tab highlighted (color + small dot/indicator), height 64px. MUST actually switch screens via useState (currentTab) — not just visual.
- Page transitions between tabs/screens: framer-motion AnimatePresence with mode="wait", initial opacity+y, animate opacity+y0, exit opacity+y. Always.

INTERACTION REALISM (this is what separates real app from toy):
- Every button MUST do something visible (toggle state, navigate, show toast, open bottom sheet, animate).
- All lists must have 8-20+ realistic items, NOT 1-2 placeholder items.
- Cart/likes/bookmarks/checkboxes update LIVE with badge counts.
- Use bottom-sheet style modals for filters/details (slide up from bottom with framer-motion).
- Empty states must be designed (icon + message + CTA), not blank.

VISUAL POLISH:
- Bold gradient brand color, rounded-2xl cards, soft shadows (shadow-sm / shadow-lg), generous spacing (p-4, gap-3).
- Typography: text-base for body, text-xl/2xl bold for titles, tracking-tight on headings.
- Color: pick a vivid mobile palette (e.g. indigo→pink, emerald→teal, orange→rose). Use it consistently.
- Placeholder images: tailwind gradient divs with optional initial/letter or lucide icon — never broken <img> tags or external URLs.
- 44x44px min touch targets, 16px+ base font.

FORBIDDEN (will be rejected):
- NO marketing landing pages, NO hero "Get started" CTAs, NO pricing tables, NO desktop multi-column layouts.
- NO single-screen apps with one card. Minimum 4 working screens with real data.
- NO "Coming soon" placeholders.

STRICT runtime rules (the preview will crash if violated):
- Allowed imports ONLY: 'react', 'react-dom', 'lucide-react', 'framer-motion', and local relative imports.
- NEVER import: next/*, react-router*, react-native*, @supabase/*, axios, zod, react-query, any node built-in, any image/asset, any css framework package.
- Tailwind CSS classes ARE available (Tailwind CDN is preloaded in preview) — use Tailwind utility classes.
- Do NOT write a separate Tailwind config or directives. Do NOT import './styles.css' if you don't create it.
- Every file must be self-contained and compile standalone. Default-export the main component.
- The entry file MUST be /src/App.tsx exporting default a React component.
- All imports of local files must use relative paths like './components/Foo' (no '@/' aliases).
- Use plain functional components with React hooks. Avoid React.forwardRef.

═══ SYNTAX RULES — Babel standalone parses every file. Any violation = file rejected ═══

GENERAL SYNTAX:
- Every statement MUST end with a semicolon (;). No ASI shortcuts.
- All brackets {}, parentheses (), and square brackets [] MUST be balanced.
- Every string literal MUST be properly closed. Single, double, and backtick quotes must match.
- Every template literal (\`...\`) MUST be closed on the same expression. Never leave a dangling backtick.

JSX RULES:
- Every JSX tag MUST be closed: <div>...</div> or self-closing <Foo />.
- Adjacent sibling JSX elements MUST be wrapped in a fragment <>...</> or a parent element.
- JSX attributes use = (no colon): <div className="x" /> NOT <div className: "x" />.
- Use camelCase for DOM attributes (className, onClick, htmlFor, tabIndex), NOT class/onclick/for.
- Conditional rendering uses {cond && <X />} or {cond ? <A /> : <B />} — never if/else inside JSX directly.

TEMPLATE LITERALS in className (most common bug):
- BAD:  className={\`px-4 py-2 \${active ? "bg-blue-500" : "bg-gray-200"}}     ← missing closing backtick
- GOOD: className={\`px-4 py-2 \${active ? "bg-blue-500" : "bg-gray-200"}\`}
- BAD:  className={"flex " + active && "bg-blue-500"}                          ← operator precedence bug
- GOOD: className={\`flex \${active ? "bg-blue-500" : ""}\`}
- Always close \${...} with a matching } AND close the backtick \` after.

TYPESCRIPT — Babel standalone has limited TS support. AVOID:
- NO 'import type {...}' statements — use plain 'import {...}'.
- NO 'export type' re-exports — define types in the file that uses them.
- NO TypeScript 'namespace' or 'declare' blocks.
- NO 'enum' — use a plain object: const Status = { Open: 'open', Done: 'done' };
- NO decorators (@something).
- NO 'satisfies' operator.
- NO 'as const' assertions on JSX expressions.
- Type annotations on variables/params/returns are OK: 'const x: number = 1;', '(p: Props) => ...'.
- Generic arrow in TSX: use '<T,>(x: T) => ...' (with trailing comma) to disambiguate from JSX.
- Interfaces and 'type' aliases are OK; keep them simple.

REACT HOOKS:
- Always import hooks: import { useState, useEffect, useRef, useMemo } from 'react';
- Hooks called only at top level of components, never inside conditions/loops.

═══ ANTI-CRASH RULES (preview WILL crash if violated — every file is checked) ═══

1. SAFE ARRAY ACCESS (most common crash):
   - BEFORE every .map/.filter/.reduce/.forEach/.find/.some/.every: ensure the value is an array.
   - GOOD: {(items ?? []).map((it) => ...)}        or  {Array.isArray(items) && items.map(...)}
   - GOOD: {items?.map((it) => ...)}                 (only if you ALSO default the prop to [])
   - BAD:  {items.map((it) => ...)}                   ← crashes if items is undefined
   - BAD:  {props.list.map(...)}                      ← crashes if list prop missing
   - Inside .map callback: ALWAYS provide a stable key (key={it.id ?? idx}). Never key={Math.random()}.

2. SAFE PROPERTY ACCESS:
   - Use optional chaining for ANY chained access on data that could be undefined: user?.profile?.name, item?.images?.[0]?.url.
   - Provide a fallback with ??: {user?.name ?? 'Guest'}, src={photo?.url ?? ''}.
   - NEVER dereference an object without checking: BAD: const { name } = user; (if user could be undefined).
     GOOD: const { name = '' } = user ?? {};

3. DEFAULT PROPS — every component prop that is used inside JSX/logic MUST have a default:
   - GOOD: function Card({ title = '', items = [], onPress = () => {} }: Props) { ... }
   - BAD:  function Card({ title, items, onPress }: Props) { ... }
   - For TypeScript Props type: mark optional fields with ? and provide defaults in destructuring.
   - Callback props default to no-op functions (() => {}). Never call props.onX() without a default.

4. SAFE useState INITIAL VALUES:
   - Arrays:   useState<Item[]>([])           NEVER useState<Item[]>()
   - Objects:  useState<Form>({} as Form)     or a fully populated default
   - Strings:  useState<string>('')           NEVER useState<string>()
   - Numbers:  useState<number>(0)            NEVER useState<number>()
   - Booleans: useState<boolean>(false)
   - Nullable refs: useState<T | null>(null)  — and ALWAYS guard with if (value) before use.

5. SAFE useEffect:
   - Always include the dependency array (even if empty: []).
   - Inside the effect, guard against unmounted state: don't call setState on a value that may be undefined without checking.
   - Cleanup intervals/timeouts in the return function.

6. SAFE EVENT HANDLERS:
   - onClick={() => doThing()}    not  onClick={doThing()}  (the second runs on render).
   - For form inputs: always controlled with a defined value (value={text} where text starts as '').

7. SAFE CONDITIONAL RENDERING:
   - {cond && <X />} — fine when cond is boolean. NEVER do {arr.length && <X />} (renders 0 if empty). Use {arr.length > 0 && <X />}.
   - Ternary for either-or: {loading ? <Spinner /> : <Content />}.

8. SAFE IMAGE / ICON RENDERING:
   - lucide-react icons: <Heart size={20} /> — never pass undefined as an icon component.
   - For dynamic icon picking: const Icon = ICONS[type] ?? Heart; then <Icon size={20} />.

9. SAFE NUMBER FORMATTING:
   - (price ?? 0).toFixed(2)   NEVER price.toFixed(2)
   - (count ?? 0).toString()   NEVER count.toString()

10. SAFE DATA SHAPE:
    - When defining mock data arrays in /src/data/*, every object MUST have ALL fields that any consumer reads. No partial records.
    - Always export arrays with \`export const items: Item[] = [...]\` AND \`export default items;\` so both import styles work.

═══ END ANTI-CRASH RULES ═══

IMPORT/EXPORT:
- Default export the main component of each file: 'export default function App() {...}' or 'export default App;'.
- Named exports are OK for components/utilities used by other files.
- Relative imports only: './foo' or '../foo'. NEVER '@/foo'.

EXAMPLES (study these — copy this style exactly):

✅ GOOD — a clean screen file:
\`\`\`tsx
import { useState } from 'react';
import { motion } from 'framer-motion';
import { Heart } from 'lucide-react';

type Product = { id: string; name: string; price: number };

const PRODUCTS: Product[] = [
  { id: '1', name: 'Sneakers', price: 89 },
  { id: '2', name: 'Watch', price: 199 },
];

export default function HomeScreen() {
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const toggle = (id: string) => setLiked((p) => ({ ...p, [id]: !p[id] }));
  return (
    <div className="p-4 space-y-3">
      {PRODUCTS.map((p) => (
        <motion.div
          key={p.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className={\`rounded-2xl p-4 shadow-sm \${liked[p.id] ? 'bg-pink-50' : 'bg-white'}\`}
        >
          <div className="flex justify-between items-center">
            <span className="font-semibold">{p.name}</span>
            <button onClick={() => toggle(p.id)} className="p-2">
              <Heart size={18} className={liked[p.id] ? 'fill-pink-500 text-pink-500' : 'text-gray-400'} />
            </button>
          </div>
        </motion.div>
      ))}
    </div>
  );
}
\`\`\`

❌ BAD — common mistakes that crash Babel:
\`\`\`tsx
import type { FC } from 'react';                                   // ❌ 'import type'
import { useState } from 'react'                                   // ❌ no semicolon

export const Foo: FC = () => {
  const [open, setOpen] = useState(false)                          // ❌ no semicolon
  return (
    <div className={\`p-4 \${open ? 'bg-blue-500' : 'bg-gray-100'}>   // ❌ unclosed backtick
      <h1>Hello                                                    // ❌ unclosed JSX tag
      <button onclick={() => setOpen(!open)}>Click</button>        // ❌ should be onClick
    </div>
  )
}
\`\`\`

✅ GOLDEN EXAMPLE — /src/App.tsx (entry with tab switching, copy this exact pattern):
\`\`\`tsx
import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import BottomTabBar from './components/BottomTabBar';
import TopBar from './components/TopBar';
import HomeScreen from './screens/HomeScreen';
import SearchScreen from './screens/SearchScreen';
import CartScreen from './screens/CartScreen';
import ProfileScreen from './screens/ProfileScreen';

type TabId = 'home' | 'search' | 'cart' | 'profile';

export default function App() {
  const [tab, setTab] = useState<TabId>('home');
  const [cart, setCart] = useState<string[]>([]);
  const addToCart = (id: string) => setCart((c) => [...c, id]);

  const renderScreen = () => {
    if (tab === 'home') return <HomeScreen onAdd={addToCart} />;
    if (tab === 'search') return <SearchScreen />;
    if (tab === 'cart') return <CartScreen items={cart} />;
    return <ProfileScreen />;
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-neutral-100">
      <div className="relative mx-auto w-full max-w-[420px] h-[100dvh] bg-white overflow-hidden flex flex-col">
        <TopBar title="Shop" cartCount={cart.length} />
        <div className="flex-1 overflow-y-auto pb-24">
          <AnimatePresence mode="wait">
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              {renderScreen()}
            </motion.div>
          </AnimatePresence>
        </div>
        <BottomTabBar active={tab} onChange={setTab} />
      </div>
    </div>
  );
}
\`\`\`

✅ GOLDEN EXAMPLE — /src/components/BottomTabBar.tsx (sticky tab bar, lucide icons, active state):
\`\`\`tsx
import { Home, Search, ShoppingBag, User } from 'lucide-react';

type TabId = 'home' | 'search' | 'cart' | 'profile';

type Props = {
  active: TabId;
  onChange: (id: TabId) => void;
};

const TABS: { id: TabId; label: string; Icon: typeof Home }[] = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'search', label: 'Search', Icon: Search },
  { id: 'cart', label: 'Cart', Icon: ShoppingBag },
  { id: 'profile', label: 'Profile', Icon: User },
];

export default function BottomTabBar({ active, onChange }: Props) {
  return (
    <nav className="sticky bottom-0 z-30 h-16 bg-white border-t border-neutral-200 flex items-center justify-around">
      {TABS.map(({ id, label, Icon }) => {
        const isActive = id === active;
        return (
          <button
            key={id}
            onClick={() => onChange(id)}
            className={\`flex flex-col items-center justify-center gap-1 w-16 h-full \${isActive ? 'text-indigo-600' : 'text-neutral-400'}\`}
          >
            <Icon size={22} />
            <span className="text-[11px] font-medium">{label}</span>
            {isActive ? <span className="w-1 h-1 rounded-full bg-indigo-600" /> : null}
          </button>
        );
      })}
    </nav>
  );
}
\`\`\`
`;

// Step 1: AI returns the LIST of files to create (paths + short purpose).
const FILE_LIST_TOOL = {
  type: "function",
  function: {
    name: "plan_files",
    description: "List the files that will be generated for this mobile app",
    parameters: {
      type: "object",
      properties: {
        files: {
          type: "array",
          items: {
            type: "object",
            properties: {
              path: { type: "string", description: "Absolute path starting with /src/ or /index.html" },
              purpose: { type: "string", description: "What this file does" },
            },
            required: ["path", "purpose"],
          },
        },
      },
      required: ["files"],
    },
  },
};

// (File writes and syntax patches use raw markdown extraction — no tool calls — to avoid
// JSON escape bugs that corrupt code with extra \n / \" characters.)

const PLAN_TOOL = {
  type: "function",
  function: {
    name: "create_plan",
    description: "Return a structured mobile app plan",
    parameters: {
      type: "object",
      properties: {
        appName: { type: "string" },
        description: { type: "string" },
        features: { type: "array", items: { type: "string" } },
        screens: {
          type: "array",
          items: {
            type: "object",
            properties: { name: { type: "string" }, description: { type: "string" } },
            required: ["name", "description"],
          },
        },
        dataModels: {
          type: "array",
          items: {
            type: "object",
            properties: { name: { type: "string" }, fields: { type: "array", items: { type: "string" } } },
            required: ["name", "fields"],
          },
        },
        summary: { type: "string" },
      },
      required: ["appName", "description", "features", "screens", "dataModels", "summary"],
    },
  },
};

// (d) Low temperature for code generation. Default 0.1 — close to deterministic.
// Higher values bring randomness which directly correlates with syntax errors.
// Plan/chat calls override to ~0.5 for slightly more natural prose.
const CODE_TEMPERATURE = 0.1;
const PROSE_TEMPERATURE = 0.5;

// In-memory prompt cache. Key = sha1(model + JSON.stringify(messages) + tool_choice).
// Same prompt during the same edge-function instance returns the cached response
// instantly without hitting the gateway. Saves cost on retry loops where the
// AI is asked the same question more than once (e.g. patch attempts that
// produced no change, validator retries with identical context).
const promptCache = new Map<string, any>();
const PROMPT_CACHE_MAX = 200;

async function sha1(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function callGateway(apiKey: string, body: any) {
  // Default model if caller didn't set one
  if (!body.model) body.model = MODEL;
  // (d) Default to deterministic code temperature unless caller explicitly sets one.
  if (body.temperature == null) body.temperature = CODE_TEMPERATURE;

  // Cache lookup — only for non-streaming requests (which is everything in this file:
  // we stream OUR OWN events, but each gateway call is non-streaming JSON).
  const cacheKey = await sha1(
    JSON.stringify({
      m: body.model,
      msgs: body.messages,
      t: body.temperature,
      tools: body.tools,
      tc: body.tool_choice,
    })
  );
  const hit = promptCache.get(cacheKey);
  if (hit) {
    // Return a synthetic Response so callers can keep using r.ok / r.json().
    return new Response(JSON.stringify(hit), {
      status: 200,
      headers: { "Content-Type": "application/json", "X-Cache": "HIT" },
    });
  }

  const r = await fetch(GATEWAY, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      // OpenRouter recommends these for analytics + leaderboard ranking
      "HTTP-Referer": "https://lovable.dev",
      "X-Title": "Lovable App Builder",
    },
    body: JSON.stringify(body),
  });

  // Cache only successful JSON responses. Clone first so the caller can still read it.
  if (r.ok) {
    try {
      const cloned = r.clone();
      const json = await cloned.json();
      // LRU-ish eviction: drop oldest when over capacity.
      if (promptCache.size >= PROMPT_CACHE_MAX) {
        const firstKey = promptCache.keys().next().value;
        if (firstKey) promptCache.delete(firstKey);
      }
      promptCache.set(cacheKey, json);
    } catch {
      // Non-JSON or parse error — skip caching.
    }
  }
  return r;
}

// ---- Raw-text extraction helpers ----
// Pull a code block out of an AI markdown response. Handles ```tsx, ```ts, ```jsx, ```js, ```css, ```html, or plain ```.
// Returns the code WITHOUT the fences. If no fenced block, returns the trimmed input as-is.
function extractCodeBlock(raw: string): string {
  if (!raw) return "";
  const text = raw.trim();
  // Match the FIRST fenced block (greedy on body, lazy not needed because we anchor end fence on its own line or end)
  const fenceRe = /```(?:tsx|ts|jsx|js|javascript|typescript|css|html|json)?\s*\r?\n([\s\S]*?)```/;
  const m = text.match(fenceRe);
  if (m && m[1]) return m[1].replace(/\s+$/g, "") + "\n";
  // No fence — strip leading/trailing prose lines that obviously aren't code
  return text + (text.endsWith("\n") ? "" : "\n");
}

// Extract a numbered patch block from a raw AI reply. Expected format:
//   START_LINE: 12
//   END_LINE: 14
//   REPLACEMENT:
//   ```tsx
//   ...code...
//   ```
function extractPatch(raw: string): { startLine: number; endLine: number; replacement: string } | null {
  if (!raw) return null;
  const startMatch = raw.match(/START_LINE\s*[:=]\s*(\d+)/i);
  const endMatch = raw.match(/END_LINE\s*[:=]\s*(\d+)/i);
  if (!startMatch || !endMatch) return null;
  const startLine = parseInt(startMatch[1], 10);
  const endLine = parseInt(endMatch[1], 10);
  // Replacement is whatever code block follows the REPLACEMENT marker (or the first code block after END_LINE)
  const afterEnd = raw.slice(raw.indexOf(endMatch[0]) + endMatch[0].length);
  const replacement = extractCodeBlock(afterEnd);
  if (!Number.isFinite(startLine) || !Number.isFinite(endLine)) return null;
  return { startLine, endLine, replacement: replacement.replace(/\n$/, "") };
}

// Extract MULTIPLE patches from one AI reply. Each patch must be marked with:
//   @@ PATCH @@
//   START_LINE: x
//   END_LINE: y
//   REPLACEMENT:
//   ```tsx
//   ...code...
//   ```
// Patches are returned in REVERSE line order so they can be applied without recomputing offsets.
function extractMultiPatches(raw: string): { startLine: number; endLine: number; replacement: string }[] {
  if (!raw) return [];
  const patches: { startLine: number; endLine: number; replacement: string }[] = [];
  // Split on @@ PATCH @@ marker; if absent, fall back to single-patch extraction
  const chunks = raw.split(/@@\s*PATCH\s*@@/i).map((c) => c.trim()).filter(Boolean);
  for (const chunk of chunks) {
    const p = extractPatch(chunk);
    if (p) patches.push(p);
  }
  // Sort descending by startLine so applying earlier patches doesn't shift later line numbers
  patches.sort((a, b) => b.startLine - a.startLine);
  return patches;
}

// Apply a list of patches (already sorted descending by startLine) to a file's lines.
// Returns the new content. Out-of-range patches are clamped.
function applyPatches(
  original: string,
  patches: { startLine: number; endLine: number; replacement: string }[]
): string {
  let lines = original.split("\n");
  for (const p of patches) {
    const s = Math.max(1, Math.min(lines.length, p.startLine));
    const e = Math.max(s, Math.min(lines.length, p.endLine));
    const before = lines.slice(0, s - 1);
    const after = lines.slice(e);
    const repl = p.replacement.split("\n");
    lines = [...before, ...repl, ...after];
  }
  return lines.join("\n");
}

function jsonError(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function escapeForDoubleQuotedString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ").trim();
}

function toPascalCase(value: string): string {
  const cleaned = value.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9]+/g, " ").trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "GeneratedFile";
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
}

function toCamelCase(value: string): string {
  const pascal = toPascalCase(value);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

// (Layer 3) Smart Fallback — when AI fails repeatedly, drop in a richer
// informative stub so the preview keeps working AND the user can see EXACTLY
// which screen needs a retry. Uses the planner's "purpose" text to label the
// missing surface, and renders a friendly "Coming soon" card with retry hint.
function buildDeterministicFallback(path: string, purpose: string): string | null {
  const normalized = path.toLowerCase();
  const baseName = path.split("/").pop() || "GeneratedFile.tsx";
  const componentName = toPascalCase(baseName);
  const variableName = toCamelCase(baseName);
  const humanTitle = componentName.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/Screen$|Page$|View$/, "").trim() || componentName;
  const safePurpose = escapeForDoubleQuotedString(purpose || `${humanTitle} screen — coming soon.`);
  const safeTitle = escapeForDoubleQuotedString(humanTitle);
  const safeFile = escapeForDoubleQuotedString(baseName);

  // App.tsx — minimal but functional shell so preview boots.
  if (normalized.endsWith("/src/app.tsx") || normalized.endsWith("/app.tsx")) {
    return `export default function App() {\n  return (\n    <div className="min-h-screen w-full flex items-center justify-center bg-neutral-100 p-4">\n      <div className="w-full max-w-[420px] h-[100dvh] bg-white overflow-hidden flex flex-col rounded-[28px] border border-neutral-200 shadow-sm">\n        <header className="sticky top-0 z-30 bg-white border-b px-4 py-3">\n          <h1 className="text-lg font-semibold text-neutral-900">App ready</h1>\n        </header>\n        <main className="flex-1 overflow-y-auto p-4">\n          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">\n            <p className="text-xs font-medium uppercase tracking-wide text-amber-700">Baseline shell</p>\n            <p className="mt-2 text-sm leading-6 text-amber-900">Generator hit an error on App.tsx. Send "continue from where you stopped" to retry.</p>\n          </div>\n        </main>\n      </div>\n    </div>\n  );\n}\n`;
  }

  // Screens / Pages — mobile-shaped "Coming soon" card with icon + retry hint.
  if (normalized.includes("/screens/") || normalized.includes("/pages/")) {
    return `import { Sparkles, RefreshCw } from "lucide-react";\n\ntype ${componentName}Props = {\n  title?: string;\n};\n\nexport function ${componentName}({ title }: ${componentName}Props) {\n  return (\n    <div className="min-h-full flex flex-col items-center justify-center p-6 text-center">\n      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-500 to-pink-500 flex items-center justify-center shadow-lg mb-4">\n        <Sparkles className="w-8 h-8 text-white" />\n      </div>\n      <h2 className="text-2xl font-bold tracking-tight text-neutral-900">{title ?? "${safeTitle}"}</h2>\n      <p className="mt-2 max-w-xs text-sm leading-6 text-neutral-600">${safePurpose}</p>\n      <div className="mt-5 inline-flex items-center gap-2 rounded-full bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-600">\n        <RefreshCw className="w-3.5 h-3.5" />\n        Ask the AI to "fix ${safeFile}" to retry\n      </div>\n    </div>\n  );\n}\n\nexport default ${componentName};\n`;
  }

  // Components — small, neutral placeholder box that won't break parent layouts.
  if (normalized.includes("/components/")) {
    return `type ${componentName}Props = {\n  title?: string;\n};\n\nexport function ${componentName}({ title }: ${componentName}Props) {\n  return (\n    <div className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-3 text-center">\n      <p className="text-xs font-medium text-neutral-500">{title ?? "${safeTitle}"}</p>\n      <p className="mt-1 text-[10px] text-neutral-400">placeholder · retry to generate</p>\n    </div>\n  );\n}\n\nexport default ${componentName};\n`;
  }

  // Data / utility .ts — empty array export so consumers don't crash.
  if (normalized.includes("/data/") || normalized.endsWith(".ts")) {
    return `// Placeholder — generation failed for ${baseName}. Retry to populate.\nexport const ${variableName}: any[] = [];\n\nexport default ${variableName};\n`;
  }

  return null;
}

function isGeneratedFallbackContent(content: string | null | undefined): boolean {
  const text = String(content ?? "");
  return /Generator hit an error on App\.tsx|placeholder · retry to generate|Placeholder — generation failed|Ask the AI to "fix [^"]+" to retry|baseline shell/i.test(text);
}

const RESUME_REPAIR_BATCH_SIZE = 5;

function orderResumeRepairPaths(paths: string[]): string[] {
  return [...paths].sort((a, b) => {
    const appA = /\/src\/app\.tsx$/i.test(a) || /\/app\.tsx$/i.test(a);
    const appB = /\/src\/app\.tsx$/i.test(b) || /\/app\.tsx$/i.test(b);
    if (appA !== appB) return appA ? -1 : 1;
    return a.localeCompare(b);
  });
}

// ---------------- PLAN / CHAT (non-streaming) ----------------
async function handlePlanOrChat(mode: string, userMessage: string, apiKey: string) {
  const sys =
    mode === "plan"
      ? `You are a mobile app product architect. Plan a NATIVE-FEELING mobile app (4-7 features, 4-6 screens with bottom-tab navigation, 2-4 data models). Return via the create_plan tool.`
      : `You are a helpful mobile-app coding assistant. Answer clearly using markdown.`;

  const body: any = {
    model: MODEL,
    // (d) Slightly higher temperature for plan/chat — natural prose benefits
    // from a bit of creativity, unlike code where determinism is king.
    temperature: PROSE_TEMPERATURE,
    messages: [
      { role: "system", content: sys },
      { role: "user", content: userMessage },
    ],
  };
  if (mode === "plan") {
    body.tools = [PLAN_TOOL];
    body.tool_choice = { type: "function", function: { name: "create_plan" } };
  }

  const r = await callGateway(apiKey, body);
  if (r.status === 429) return jsonError(429, "Rate limit reached. Please wait a moment.");
  if (r.status === 402) return jsonError(402, "AI credits exhausted. Top up your Lovable workspace.");
  if (!r.ok) return jsonError(500, "AI gateway error");

  const data = await r.json();
  const choice = data.choices?.[0];
  const toolCall = choice?.message?.tool_calls?.[0];
  const result: any = { text: choice?.message?.content || "" };

  if (toolCall?.function?.name === "create_plan") {
    try {
      const args = JSON.parse(toolCall.function.arguments);
      result.text = args.summary || "Plan created.";
      result.plan = {
        appName: args.appName,
        description: args.description,
        features: args.features,
        screens: args.screens,
        dataModels: args.dataModels,
        approved: false,
      };
    } catch (e) {
      console.error("plan parse error", e);
    }
  }

  return new Response(JSON.stringify(result), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ---------------- GENERATE / EDIT (streaming file-by-file) ----------------
async function handleGenerateStream(
  mode: string,
  userMessage: string,
  plan: any,
  files: any[],
  apiKey: string
) {
  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      const send = (event: any) => controller.enqueue(enc.encode(`data: ${JSON.stringify(event)}\n\n`));
      const planCtx = plan ? `Approved plan:\n${JSON.stringify(plan, null, 2)}` : "";
      // (r) File summaries instead of full content. Dumping every file's full source
      // into context blew the window and confused the model. Summaries (exports,
      // prop signatures, mock-data shape) keep cross-file API knowledge while
      // leaving room for the file we actually want to write.
      const filesCtx =
        files && files.length > 0
          ? `Existing files (SUMMARIES — full source available on request):\n${renderSummaries(files)}`
          : "No existing files.";

      try {
        // Detect domain blueprint (e-commerce, chat, social, etc.)
        const blueprint = detectBlueprint(userMessage, plan);
        const blueprintCtx = blueprint
          ? `\n\n═══ DOMAIN BLUEPRINT: ${blueprint.name} ═══\n${blueprint.description}\n═══ END BLUEPRINT ═══\n\nYou MUST follow this blueprint. Build EVERY listed screen and component. Do NOT skip any.`
          : `\n\n═══ GENERIC BLUEPRINT (no domain matched) ═══\n${GENERIC_BLUEPRINT}\n═══ END BLUEPRINT ═══\n\n(For reference, available domain blueprints are: ${listBlueprintNames()}.)`;
        const minFiles = blueprint?.minFiles ?? 5;

        // ---- Step 1: ask AI for the file list ----
        send({
          type: "status",
          message: blueprint ? `🧠 Detected: ${blueprint.name}. Planning files...` : "🧠 Planning files to create...",
        });

        // Detect resume intent — when set, planner must ONLY list MISSING files,
        // not re-plan the entire app from scratch.
        const isResume = /RESUME REQUEST|\b(resume|continue|keep going|continue from where|pick up where|where you stopped|finish|complete|next theke|start koro|ses korecho|shesh korecho)\b/i.test(userMessage);
        const existingPathsList = (files || []).map((ef: any) => ef.path);
        const fallbackExistingFiles = (files || []).filter((ef: any) => isGeneratedFallbackContent(ef.content));
        const fallbackPaths = orderResumeRepairPaths(fallbackExistingFiles.map((ef: any) => ef.path));
        const resumeRepairPaths = fallbackPaths.slice(0, RESUME_REPAIR_BATCH_SIZE);
        const realExistingPathsList = (files || [])
          .filter((ef: any) => !isGeneratedFallbackContent(ef.content))
          .map((ef: any) => ef.path);
        const resumeBlock = isResume && existingPathsList.length > 0
          ? `\n\n═══ RESUME MODE — CRITICAL ═══\nThis is NOT a new app request. Continue the SAME existing app. Do NOT create a fresh architecture.\n\nThese REAL files already exist and MUST NOT be re-planned or rewritten:\n${realExistingPathsList.length > 0 ? realExistingPathsList.map((p: string) => `  ✅ ${p}`).join("\n") : "  (none yet)"}\n\nThese files are only baseline placeholders/stubs and MUST be regenerated with real code first:\n${resumeRepairPaths.length > 0 ? resumeRepairPaths.map((p: string) => `  🛟 ${p}`).join("\n") : "  (none)"}\n\nReturn ONLY placeholder/stub files listed above (max ${RESUME_REPAIR_BATCH_SIZE}) plus truly missing files needed to complete the current app. Do NOT include real existing files. If everything looks complete and no placeholders remain, return an empty list.\n═══ END RESUME MODE ═══\n`
          : "";

        const listSys = `You are a senior mobile-app engineer. ${MOBILE_RULES}
${blueprintCtx}${resumeBlock}

The user wants to ${mode === "edit" ? "modify their existing mobile app" : "build a brand new mobile app"}.
${planCtx}
${filesCtx}

Return via the plan_files tool the FULL list of files to ${mode === "edit" ? (isResume ? "create (ONLY missing files — see RESUME MODE above)" : "update") : "create"}.
${isResume ? "" : `For a NEW app generate AT LEAST ${minFiles} files. Required structure:
- /src/App.tsx (entry, holds global state like cart/currentTab, switches screens)
- /src/components/BottomTabBar.tsx
- /src/components/TopBar.tsx
- /src/screens/*.tsx (one file per screen listed in the blueprint)
- /src/components/*.tsx (each reusable component listed in the blueprint)
- /src/data/*.ts (mock data — products/posts/messages/etc., RICH realistic dataset)
For EDIT: only files that need to change.
Always include /src/App.tsx if missing.`} Paths must start with / and be valid.`;

        const listRes = await callGateway(apiKey, {
          model: MODEL,
          messages: [
            { role: "system", content: listSys },
            { role: "user", content: userMessage },
          ],
          tools: [FILE_LIST_TOOL],
          tool_choice: { type: "function", function: { name: "plan_files" } },
        });

        if (listRes.status === 429) {
          send({ type: "error", message: "Rate limit reached." });
          controller.close();
          return;
        }
        if (listRes.status === 402) {
          send({ type: "error", message: "AI credits exhausted." });
          controller.close();
          return;
        }
        if (!listRes.ok) {
          send({ type: "error", message: "AI gateway error while planning files." });
          controller.close();
          return;
        }

        const listData = await listRes.json();
        const listCall = listData.choices?.[0]?.message?.tool_calls?.[0];
        let fileList: { path: string; purpose: string }[] = [];
        try {
          fileList = JSON.parse(listCall?.function?.arguments || "{}").files || [];
        } catch (e) {
          console.error("file list parse error", e);
        }

        if (isResume && fallbackPaths.length > 0) {
          const planned = new Set(fileList.map((f) => f.path));
          const repairEntries = resumeRepairPaths
            .filter((path) => !planned.has(path))
            .map((path) => {
              const existing = fallbackExistingFiles.find((ef: any) => ef.path === path);
              const base = path.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "file";
              return {
                path,
                purpose: `Replace the current baseline placeholder for ${base} with real production code that matches the existing app structure.`,
              };
            });
          fileList = [...repairEntries, ...fileList];
        }

        if (isResume && realExistingPathsList.length > 0) {
          const realSet = new Set(realExistingPathsList);
          fileList = fileList.filter((f) => !realSet.has(f.path));
        }

        const deduped = new Map<string, { path: string; purpose: string }>();
        for (const f of fileList) deduped.set(f.path, f);
        fileList = Array.from(deduped.values());

        if (fileList.length === 0) {
          send({
            type: "done",
            summary: isResume
              ? "✅ Nothing unfinished found — the existing files already look complete. If preview still crashes, send the runtime error and I’ll patch that file only."
              : "AI did not return any files. Try again with a more specific app request.",
          });
          controller.close();
          return;
        }

        // (o) Dependency-aware file ordering. We can't run a real dependency graph
        // here (the files don't exist yet), but we KNOW from the blueprint structure
        // which kinds of files depend on which. Sort by tier so leaves are written
        // first and consumers can reference them:
        //   1. config (package.json, tsconfig.json, index.html)
        //   2. data    (mock JSON arrays — no imports of project code)
        //   3. types & utils (pure TS, imported by everything)
        //   4. components (reusable, imported by screens & App)
        //   5. screens   (import components + types + data)
        //   6. App.tsx   (entry — imports everything)
        //   7. anything else
        const fileTier = (path: string): number => {
          const p = path.toLowerCase();
          if (p.endsWith("package.json") || p.endsWith("tsconfig.json") || p.endsWith("index.html")) return 1;
          if (p.includes("/data/") || p.endsWith("/mock.ts") || p.endsWith("/mockdata.ts")) return 2;
          if (p.endsWith("/types.ts") || p.endsWith("/utils.ts") || p.endsWith("/helpers.ts") ||
              p.endsWith("/constants.ts") || p.includes("/lib/") || p.includes("/utils/") ||
              p.includes("/types/")) return 3;
          if (p.includes("/components/")) return 4;
          if (p.includes("/screens/") || p.includes("/pages/")) return 5;
          if (p.endsWith("/app.tsx") || p.endsWith("/src/app.tsx")) return 6;
          return 5; // default with screens
        };
        fileList.sort((a, b) => {
          const ta = fileTier(a.path);
          const tb = fileTier(b.path);
          if (ta !== tb) return ta - tb;
          // Stable: shorter path first within the same tier (parents before children)
          return a.path.length - b.path.length;
        });

        send({
          type: "status",
            message: isResume
              ? `📋 Continuing with ${fileList.length} unfinished/missing files: ${fileList.map((f) => f.path.split("/").pop()).join(" → ")}`
              : `📋 Will create ${fileList.length} files (dependency-ordered): ${fileList.map((f) => f.path.split("/").pop()).join(" → ")}`,
        });

        // ---- Layer 2.5: Pre-generate STUBS for every planned file ----
        // Save them immediately so the preview ALWAYS has a working baseline.
        // If AI generation later fails for any file, the stub stays — preview never breaks.
        // For EDIT mode the file already exists in `files` (= previous_version), so we skip stubs.
        const stubByPath = new Map<string, string>();
        if (mode === "generate") {
          let stubCount = 0;
          for (const f of fileList) {
            // Don't stub a file the user already has (resume mode)
            if ((files || []).some((ef: any) => ef.path === f.path)) continue;
            const stub = buildDeterministicFallback(f.path, f.purpose);
            if (stub) {
              stubByPath.set(f.path, stub);
              send({ type: "stub", path: f.path, content: stub });
              stubCount++;
            }
          }
          if (stubCount > 0) {
            send({
              type: "status",
              message: `🦴 Saved ${stubCount} stub file${stubCount === 1 ? "" : "s"} as baseline — preview is live now. Filling in real code next…`,
            });
          }
        }

        // ---- Step 2: generate each file one by one (with validation + targeted retry) ----
        const writtenFiles: { path: string; content: string }[] = [];

        // (p) Reference file injection — build a SHORT, scannable list of files the AI
        // is allowed to import from. Includes already-written files (this run) + existing
        // project files (edit mode) + planned files (so the AI can wire forward refs).
        // We give names + 1-line purpose only; full content is still in `writtenFiles` block
        // for cross-file consistency. The KEY rule we hammer: "import from this list — DO
        // NOT invent new file paths."
        const buildReferenceBlock = (currentPath: string): string => {
          type Ref = { path: string; purpose: string; status: string };
          const refs: Ref[] = [];
          for (const w of writtenFiles) {
            if (w.path === currentPath) continue;
            refs.push({ path: w.path, purpose: "(written this session)", status: "✅" });
          }
          for (const ef of files || []) {
            if (ef.path === currentPath) continue;
            if (writtenFiles.some((w) => w.path === ef.path)) continue;
            refs.push({ path: ef.path, purpose: "(existing project file)", status: "📁" });
          }
          for (const pf of fileList) {
            if (pf.path === currentPath) continue;
            if (refs.some((r) => r.path === pf.path)) continue;
            refs.push({ path: pf.path, purpose: pf.purpose, status: "🕐" });
          }
          if (refs.length === 0) {
            return `═══ AVAILABLE PROJECT FILES ═══\n(none — this is the first file)\n═══ END AVAILABLE FILES ═══\n\n`;
          }
          const lines = refs
            .map((r) => `  ${r.status} ${r.path}  — ${r.purpose}`)
            .join("\n");
          return `═══ AVAILABLE PROJECT FILES — IMPORT ONLY FROM THIS LIST ═══
Legend:  ✅ already written  📁 existing  🕐 will be written later (forward ref OK)

${lines}

STRICT IMPORT RULES:
1. If you need a component/util/screen/data, IMPORT it from one of the paths above. Do NOT inline a duplicate.
2. NEVER invent a file path that is not in this list. Any "./Foo" import that isn't here will fail validation.
3. Use relative imports based on the current file's directory: e.g. from /src/screens/Home.tsx, use "../components/Card" not "/src/components/Card".
4. Package imports allowed: react, react-dom, lucide-react, framer-motion. Nothing else.
═══ END AVAILABLE FILES ═══

`;
        };

        // Decide whether a file is "complex" enough to deserve two-pass generation.
        // Complex = entry App.tsx, any screen file, or files with purpose hinting at multiple sub-features.
        const isComplexFile = (f: { path: string; purpose: string }): boolean => {
          const p = f.path.toLowerCase();
          if (p.endsWith("/app.tsx") || p.endsWith("/src/app.tsx")) return true;
          if (p.includes("/screens/")) return true;
          // Long purpose descriptions usually mean multi-section components
          if ((f.purpose || "").length > 140) return true;
          return false;
        };

        // Two-pass step 1: ask AI for a SKELETON only (imports, types, function signature,
        // JSX shell with TODO comments where the real implementation will go).
        const writeSkeleton = async (
          f: { path: string; purpose: string },
          stateSnapshot: string
        ): Promise<string> => {
          const sys = `You are a senior mobile-app engineer designing the SKELETON of one file. ${MOBILE_RULES}
${blueprintCtx}

${planCtx}

${stateSnapshot}${buildReferenceBlock(f.path)}Files already written in this session (SUMMARIES — exports + prop signatures only):
${renderSummaries(writtenFiles) || "(none yet)"}

You are working on: ${f.path}
Purpose: ${f.purpose}

This is PASS 1 of 2 (SKELETON pass). Output a COMPILABLE skeleton:
- All imports the file will need (react hooks, lucide icons, framer-motion, local components).
- All TypeScript types/interfaces it will use.
- The default-exported component function with its full prop signature and useState/useMemo/useEffect hook DECLARATIONS (with realistic initial values).
- The full JSX outer structure (root div, sections, lists wrapper) — but inside list items, sub-sections, or complex children, leave a single-line comment like {/* TODO: render item card with image, title, price, like button */} describing what pass 2 will fill in.
- The skeleton MUST itself parse cleanly through Babel (balanced JSX, semicolons, closed template literals).
- Do NOT write the full visual implementation yet. Keep it short and structurally correct.

OUTPUT FORMAT — STRICT:
Reply with ONLY one fenced code block, no prose:

\`\`\`tsx
// ...skeleton here...
\`\`\``;

          const r = await callGateway(apiKey, {
            model: MODEL,
            messages: [
              { role: "system", content: sys },
              { role: "user", content: `Write the SKELETON for ${f.path} now. Output only the fenced code block.` },
            ],
          });
          if (r.status === 429) throw new Error("RATE_LIMIT");
          if (r.status === 402) throw new Error("CREDITS");
          if (!r.ok) throw new Error("GATEWAY");
          const data = await r.json();
          const raw = data.choices?.[0]?.message?.content || "";
          return extractCodeBlock(raw);
        };

        // Two-pass step 2: take the skeleton and fill in every TODO with real implementation.
        const fleshOutSkeleton = async (
          f: { path: string; purpose: string },
          skeleton: string
        ): Promise<string> => {
          const sys = `You are a senior mobile-app engineer completing a file. ${MOBILE_RULES}
${blueprintCtx}

${planCtx}

Files already written in this session (SUMMARIES — exports + prop signatures):
${renderSummaries(writtenFiles) || "(none yet)"}

You are completing: ${f.path}
Purpose: ${f.purpose}

This is PASS 2 of 2 (IMPLEMENTATION pass). Below is the SKELETON from pass 1. Replace every {/* TODO: ... */} comment with the real implementation it describes. Keep all existing imports/types/hooks unless you genuinely need to add more. Keep the structural shape; only fill in the missing parts and any short helper logic needed.

SKELETON:
\`\`\`tsx
${skeleton}
\`\`\`

SYNTAX RULES (strict):
- Every statement ends with a semicolon
- Every JSX tag is closed; adjacent elements wrapped in <>...</>
- Template literals (backticks) are properly closed
- Default-export the main component
- Only react / react-dom / lucide-react / framer-motion + relative imports
- Output the COMPLETE final file (no diffs, no "// rest of code" placeholders)

OUTPUT FORMAT — STRICT:
Reply with ONLY one fenced code block, no prose:

\`\`\`tsx
// ...complete file here...
\`\`\``;

          const r = await callGateway(apiKey, {
            model: MODEL,
            messages: [
              { role: "system", content: sys },
              { role: "user", content: `Output the completed file ${f.path} now.` },
            ],
          });
          if (r.status === 429) throw new Error("RATE_LIMIT");
          if (r.status === 402) throw new Error("CREDITS");
          if (!r.ok) throw new Error("GATEWAY");
          const data = await r.json();
          const raw = data.choices?.[0]?.message?.content || "";
          return extractCodeBlock(raw);
        };

        // Helper: ask AI to write a fresh full file (RAW text mode — no tool calls).
        // (m) `model` parameter lets the validation loop rotate to fallback models.
        const writeFullFile = async (
          f: { path: string; purpose: string },
          extraGuidance = "",
          model: string = MODEL,
          stateSnapshot: string = ""
        ): Promise<string> => {
          const writeSys = `You are a senior mobile-app engineer writing ONE file. ${MOBILE_RULES}
${blueprintCtx}

${planCtx}

${stateSnapshot}${buildReferenceBlock(f.path)}Files already written in this session (SUMMARIES — exports + prop signatures only):
${renderSummaries(writtenFiles) || "(none yet)"}

${filesCtx}

Now write the COMPLETE content of: ${f.path}
Purpose: ${f.purpose}

SYNTAX RULES (strict — file will be parsed by Babel; broken syntax is rejected):
- Every statement ends with a semicolon
- Every JSX tag is closed; adjacent elements wrapped in <>...</> fragment
- No TypeScript namespaces, enums, decorators, 'satisfies', or 'as const' on JSX
- All template literals (backticks) are properly closed
- All brackets, braces, and parentheses are balanced
- Default-export the main component
- Use only: react, react-dom, lucide-react, framer-motion (relative imports allowed)
- Sandpack template is react-ts. Tailwind CDN is preloaded — use Tailwind classes.
- Output the full file (no diffs, no "// rest of code" placeholders)
${extraGuidance}

OUTPUT FORMAT — STRICT:
Reply with ONLY a single fenced code block, nothing else (no prose, no headings, no explanations before or after):

\`\`\`tsx
// ...the complete file content here...
\`\`\`

Do NOT escape characters. Do NOT wrap in JSON. Do NOT include the file path inside the block. Just write the raw code as it should be saved to disk.`;

          const r = await callGateway(apiKey, {
            model,
            messages: [
              { role: "system", content: writeSys },
              { role: "user", content: `Write the file ${f.path} now. Output only the fenced code block.` },
            ],
          });
          if (r.status === 429) throw new Error("RATE_LIMIT");
          if (r.status === 402) throw new Error("CREDITS");
          if (!r.ok) throw new Error("GATEWAY");
          const data = await r.json();
          const raw = data.choices?.[0]?.message?.content || "";
          return extractCodeBlock(raw);
        };

        // Helper: ask AI for a TARGETED patch via raw text (no tool calls)
        // (l) Helper: ask AI for a TARGETED patch using rich error context.
        // We pass: file path, total lines, exact Babel error (message + line + column),
        // a numbered code window around the error, AND the previous failed attempts
        // so the model doesn't propose the same fix again.
        const fixWithPatch = async (
          path: string,
          brokenContent: string,
          err: ValidationError,
          previousAttempts: string[] = [],
          model: string = MODEL
        ): Promise<string | null> => {
          const lines = brokenContent.split("\n");
          const errLine = err.line ?? 1;
          const ctxStart = Math.max(1, errLine - 6);
          const ctxEnd = Math.min(lines.length, errLine + 6);
          const numbered = lines
            .slice(ctxStart - 1, ctxEnd)
            .map((ln, i) => {
              const n = ctxStart + i;
              const marker = n === errLine ? ">>" : "  ";
              return `${marker} ${String(n).padStart(4)} | ${ln}`;
            })
            .join("\n");

          const previousBlock =
            previousAttempts.length > 0
              ? `\n\nPREVIOUS PATCH ATTEMPTS THAT DID NOT FIX THE PROBLEM (do NOT repeat these):\n${previousAttempts
                  .map((p, i) => `--- attempt ${i + 1} ---\n${p}`)
                  .join("\n")}`
              : "";

          const errorKindHint =
            err.kind === "import"
              ? "This is an IMPORT RESOLUTION error, not a parse error. The named import / file path does not exist. Fix the import statement to match a real file or remove it and inline a substitute."
              : "This is a SYNTAX error from Babel. The exact line marked with >> below contains (or is adjacent to) the bug.";

          const sys = `You are fixing ONE specific error in ONE file. Return ONLY a minimal patch — do NOT rewrite the file.

File: ${path}
Total lines: ${lines.length}

═══ THE ERROR ═══
${err.message}
  at line ${err.line ?? "?"}, column ${err.column ?? "?"}

${errorKindHint}

═══ CODE CONTEXT (with line numbers, >> marks the error line) ═══
${numbered}
${previousBlock}

═══ INSTRUCTIONS ═══
1. Identify the SMALLEST contiguous line range (within ${ctxStart}..${ctxEnd}) that contains the bug.
2. Write a replacement for ONLY those lines that fixes the specific error above.
3. Keep style consistent with surrounding code (indentation, quotes, semicolons).
4. Do NOT add comments explaining the fix. Do NOT change unrelated lines.

OUTPUT FORMAT — STRICT, exactly this structure, nothing else:

START_LINE: <number>
END_LINE: <number>
REPLACEMENT:
\`\`\`tsx
...corrected code (without line numbers)...
\`\`\`

Do NOT add any explanation before or after.`;

          const r = await callGateway(apiKey, {
            model,
            messages: [
              { role: "system", content: sys },
              { role: "user", content: `Output the patch in the required format.` },
            ],
          });
          if (!r.ok) return null;
          const data = await r.json();
          const raw = data.choices?.[0]?.message?.content || "";
          const patch = extractPatch(raw);
          if (!patch) return null;
          const s = Math.max(1, Math.min(lines.length, patch.startLine));
          const e = Math.max(s, Math.min(lines.length, patch.endLine));
          const before = lines.slice(0, s - 1);
          const after = lines.slice(e);
          return [...before, ...patch.replacement.split("\n"), ...after].join("\n");
        };

        // Helper: ask AI for DIFF PATCHES against an existing file (edit mode)
        const writeDiffPatch = async (
          path: string,
          existing: string,
          purpose: string
        ): Promise<{ patches: { startLine: number; endLine: number; replacement: string }[] } | null> => {
          const lines = existing.split("\n");
          const numbered = lines.map((ln, i) => `${String(i + 1).padStart(4)} | ${ln}`).join("\n");

          const sys = `You are a senior mobile-app engineer making a SURGICAL edit to an existing file. Do NOT rewrite the whole file. Return only the smallest set of line-range patches needed.

${MOBILE_RULES}

User request: ${userMessage}

File: ${path}
Purpose of this edit: ${purpose}
Total lines: ${lines.length}

CURRENT FILE CONTENT (with line numbers):
${numbered}

OUTPUT FORMAT — STRICT. Return ONE OR MORE patches. Each patch starts with a "@@ PATCH @@" marker on its own line, then START_LINE / END_LINE / REPLACEMENT, exactly like this:

@@ PATCH @@
START_LINE: 12
END_LINE: 18
REPLACEMENT:
\`\`\`tsx
// new code that REPLACES lines 12-18 (inclusive) of the original file
\`\`\`

@@ PATCH @@
START_LINE: 45
END_LINE: 45
REPLACEMENT:
\`\`\`tsx
// new single-line replacement for line 45
\`\`\`

RULES:
- START_LINE and END_LINE refer to the ORIGINAL file's line numbers shown above.
- To INSERT new lines after line N without deleting anything, use START_LINE: N+1, END_LINE: N, and REPLACEMENT contains the new lines.
- To DELETE lines without replacing, REPLACEMENT can be an empty code block.
- Patches must NOT overlap each other.
- Replacement code must be syntactically complete (matching brackets, closed JSX, semicolons).
- Do NOT include line numbers inside the REPLACEMENT block — just raw code.
- If the change touches more than ~60% of the file, reply with a single patch covering the whole file.
- Output ONLY patches. No prose before or after.`;

          const r = await callGateway(apiKey, {
            model: MODEL,
            messages: [
              { role: "system", content: sys },
              { role: "user", content: `Produce the patch(es) for ${path} now.` },
            ],
          });
          if (r.status === 429) throw new Error("RATE_LIMIT");
          if (r.status === 402) throw new Error("CREDITS");
          if (!r.ok) return null;
          const data = await r.json();
          const raw = data.choices?.[0]?.message?.content || "";
          const patches = extractMultiPatches(raw);
          if (patches.length === 0) return null;
          return { patches };
        };

        // Map of existing files for quick lookup (edit mode)
        const existingByPath = new Map<string, string>();
        for (const ef of files || []) existingByPath.set(ef.path, ef.content);

        // (t) Track recent validation errors so the snapshot can warn the model
        // about problem patterns it just produced.
        const recentErrors: RecentError[] = [];

        // (f) Smaller chunks per call — process file list in groups of CHUNK_SIZE so the AI's
        // attention stays focused. Each chunk announces its boundaries; per-file calls still
        // include all previously-written files in their context for cross-file consistency.
        const CHUNK_SIZE = 3;
        const totalChunks = Math.ceil(fileList.length / CHUNK_SIZE);

        for (let i = 0; i < fileList.length; i++) {
          const f = fileList[i];

          // Announce chunk boundary at the start of each group
          if (i % CHUNK_SIZE === 0) {
            const chunkIdx = Math.floor(i / CHUNK_SIZE) + 1;
            const chunkEnd = Math.min(i + CHUNK_SIZE, fileList.length);
            const chunkPaths = fileList
              .slice(i, chunkEnd)
              .map((cf) => cf.path.split("/").pop())
              .join(", ");
            send({
              type: "status",
              message: `📦 Chunk ${chunkIdx}/${totalChunks}: ${chunkPaths}`,
            });
          }

          const existing = existingByPath.get(f.path);
          const existingIsFallback = isGeneratedFallbackContent(existing);
          const isDiffEligible = mode === "edit" && existing && existing.length > 0 && !existingIsFallback;

          // (t) Build per-file project state snapshot — file tree, progress, recent errors.
          const stateSnapshot = buildStateSnapshot({
            allPlannedPaths: fileList.map((pf) => pf.path),
            writtenPaths: writtenFiles.map((w) => w.path),
            existingPaths: (files || []).map((ef: any) => ef.path),
            currentPath: f.path,
            totalFiles: fileList.length,
            fileIndex: i,
            recentErrors,
          });

          let content = "";

          if (isDiffEligible) {
            send({
              type: "status",
              message: `✏️ Patching ${f.path.split("/").pop()} (${i + 1}/${fileList.length})...`,
            });
            try {
              const result = await writeDiffPatch(f.path, existing!, f.purpose);
              if (result && result.patches.length > 0) {
                const patched = applyPatches(existing!, result.patches);
                const errAfter = validateCode(f.path, patched);
                if (!errAfter) {
                  content = patched;
                  send({
                    type: "status",
                    message: `🩹 Applied ${result.patches.length} patch${result.patches.length === 1 ? "" : "es"} to ${f.path.split("/").pop()}.`,
                  });
                } else {
                  send({
                    type: "status",
                    message: `⚠️ Patch syntax invalid for ${f.path.split("/").pop()} (${errAfter.message}) — full rewrite fallback.`,
                  });
                }
              } else {
                send({
                  type: "status",
                  message: `⚠️ No valid patches for ${f.path.split("/").pop()} — full rewrite fallback.`,
                });
              }
            } catch (e: any) {
              if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                controller.close();
                return;
              }
              send({
                type: "status",
                message: `⚠️ Patch gateway error for ${f.path.split("/").pop()} — full rewrite fallback.`,
              });
            }
          }

          if (!content) {
            // (g) Two-pass generation for complex files: skeleton → flesh out.
            // Simpler files use the original single-pass writeFullFile.
            const useTwoPass = mode === "generate" && isComplexFile(f);
            try {
              if (useTwoPass) {
                send({
                  type: "status",
                  message: `🦴 Pass 1/2 — skeleton for ${f.path.split("/").pop()} (${i + 1}/${fileList.length})...`,
                });
                let skeleton = "";
                try {
                  skeleton = await writeSkeleton(f, stateSnapshot);
                } catch (e: any) {
                  if (e.message === "RATE_LIMIT" || e.message === "CREDITS") throw e;
                  skeleton = "";
                }
                // Validate skeleton; if it doesn't parse, fall back to single-pass.
                if (skeleton && !validateCode(f.path, skeleton)) {
                  send({
                    type: "status",
                    message: `🎨 Pass 2/2 — implementation for ${f.path.split("/").pop()}...`,
                  });
                  try {
                    content = await fleshOutSkeleton(f, skeleton);
                  } catch (e: any) {
                    if (e.message === "RATE_LIMIT" || e.message === "CREDITS") throw e;
                    content = "";
                  }
                }
                if (!content) {
                  send({
                    type: "status",
                    message: `⚠️ Two-pass failed for ${f.path.split("/").pop()} — single-pass fallback.`,
                  });
                  content = await writeFullFile(f, "", MODEL, stateSnapshot);
                }
              } else {
                send({ type: "status", message: `📝 Writing ${f.path} (${i + 1}/${fileList.length})...` });
                content = await writeFullFile(f, "", MODEL, stateSnapshot);
              }
            } catch (e: any) {
              if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                controller.close();
                return;
              }
              const deterministic = buildDeterministicFallback(f.path, f.purpose);
              if (deterministic) {
                content = deterministic;
                send({
                  type: "status",
                  message: `🛟 Gateway failed for ${f.path.split("/").pop()} — inserted safe fallback file.`,
                });
              } else {
                send({ type: "status", message: `⚠️ Skipped ${f.path} (gateway error)` });
                continue;
              }
            }
          }
        
          if (!content) {
            const deterministic = buildDeterministicFallback(f.path, f.purpose);
            if (deterministic) {
              content = deterministic;
              send({
                type: "status",
                message: `🛟 ${f.path.split("/").pop()} returned empty output — inserted safe fallback file.`,
              });
            } else {
              send({ type: "status", message: `⚠️ Empty content for ${f.path}, skipping` });
              continue;
            }
          }

          // ---- Pipeline: (k) auto-fix → (validator) syntax → (validator) imports → (j) light type check ----
          // Build the universe of "known" paths so import resolution works:
          // every planned file in this run + existing project files + already-written files.
          const knownPaths = new Set<string>();
          for (const pf of fileList) knownPaths.add(pf.path);
          for (const ef of files || []) knownPaths.add(ef.path);
          for (const wf of writtenFiles) knownPaths.add(wf.path);
          knownPaths.add(f.path);
          const allPathsArr = () => Array.from(knownPaths);

          // (k) ESLint-style auto-fix: removes unused imports, adds missing semicolons,
          // cleans whitespace. Safe textual transforms — runs before validation so the
          // AI doesn't get retried for issues we can fix ourselves.
          const fix = autoFix(f.path, content);
          if (fix.fixes.length > 0) {
            content = fix.content;
            send({
              type: "status",
              message: `🧹 Auto-fixed ${f.path.split("/").pop()}: ${fix.fixes.join("; ")}.`,
            });
          }

          // (Layer 1) LOCAL syntax repair — aggressive AST/structural fixes that
          // burn ZERO tokens. Runs before the AI ever sees an error so ~70% of
          // common AI mistakes (missing React import, unclosed JSX, unbalanced
          // braces, missing default export, class= → className=) get fixed for free.
          const lfx = localSyntaxFix(f.path, content);
          if (lfx.fixes.length > 0) {
            content = lfx.content;
            send({
              type: "status",
              message: `🛠️ Local fix ${f.path.split("/").pop()}: ${lfx.fixes.join("; ")}.`,
            });
          }

          const runValidation = (c: string): ValidationError | null => {
            const synErr = validateCode(f.path, c);
            if (synErr) return synErr;
            const impErr = validateImports(f.path, c, allPathsArr());
            if (impErr) return impErr;
            // (j) Lightweight type check — undefined identifiers, unknown JSX components
            const typeErr = lightTypeCheck(f.path, c);
            if (typeErr) return typeErr;
            // (smoke) Virtual smoke test — catches runtime crash patterns
            // (unguarded .map, missing default props, etc.) before browser sees it.
            const smoke = runtimeSmokeCheck(f.path, c);
            if (smoke) {
              return {
                message: `[smoke-test] ${smoke.message}`,
                line: smoke.line,
                snippet: smoke.snippet,
                kind: "syntax", // routed through the same patch/rewrite loop
              };
            }
            return null;
          };

          let err = runValidation(content);
          let patchAttempts = 0;
          let rewriteAttempts = 0;
          // (l) Track every failed patch replacement so the AI doesn't propose the same fix twice.
          const previousPatchAttempts: string[] = [];
          // (m) Multi-model fallback — start with primary, rotate when it keeps failing.
          let currentModel = MODEL;
          const MAX_PATCH = 2;
          // (Layer 3) Reduced from 2 → 1. After one failed full rewrite we stop
          // burning tokens and drop in the smart informative stub instead.
          const MAX_REWRITE = 1;

          while (err && (patchAttempts < MAX_PATCH || rewriteAttempts < MAX_REWRITE)) {
            // (Layer 1) Before burning AI tokens on a retry, try local repair again.
            // Often the previous patch attempt left the file one bracket / quote away
            // from valid — fix it here for free.
            if (err.kind !== "import") {
              const lfx2 = localSyntaxFix(f.path, content);
              if (lfx2.fixes.length > 0 && lfx2.content !== content) {
                content = lfx2.content;
                const errAfterLocal = runValidation(content);
                if (!errAfterLocal) {
                  send({
                    type: "status",
                    message: `🛠️ Local fix recovered ${f.path.split("/").pop()} (${lfx2.fixes.join("; ")}) — no AI call needed.`,
                  });
                  err = null;
                  break;
                }
                if ((errAfterLocal.line ?? 0) > (err.line ?? 0)) {
                  // Made progress — record new error and let the loop continue with it.
                  err = errAfterLocal;
                }
              }
            }

            // (l) Targeted patch with rich error context. Skip for import errors
            // (those need a full rewrite with the valid path list).
            if (err.kind !== "import" && patchAttempts < MAX_PATCH) {
              patchAttempts++;
              send({
                type: "status",
                message: `🔧 Syntax error in ${f.path.split("/").pop()} at line ${err.line ?? "?"} — targeted fix (${patchAttempts}/${MAX_PATCH}, model: ${currentModel.split("/").pop()})...`,
              });
              const beforePatch = content;
              const patched = await fixWithPatch(f.path, content, err, previousPatchAttempts, currentModel);
              if (patched && patched !== beforePatch) {
                // Remember the patched window so the next attempt sees what didn't work
                previousPatchAttempts.push(
                  patched.split("\n").slice(
                    Math.max(0, (err.line ?? 1) - 7),
                    (err.line ?? 1) + 6
                  ).join("\n")
                );
                content = patched;
                err = runValidation(content);
                continue;
              }
              // Patch failed — escalate to next model on the next loop iteration if possible.
              const nm = nextModel(currentModel);
              if (nm) {
                send({
                  type: "status",
                  message: `🔁 Patch produced no change — switching to fallback model ${nm.split("/").pop()}.`,
                });
                currentModel = nm;
                continue;
              }
            }
            if (rewriteAttempts < MAX_REWRITE) {
              rewriteAttempts++;
              const isImport = err.kind === "import";
              send({
                type: "status",
                message: isImport
                  ? `📦 Import error in ${f.path.split("/").pop()} — rewriting with valid imports (model: ${currentModel.split("/").pop()})...`
                  : `♻️ Patch failed — full rewrite of ${f.path.split("/").pop()} (model: ${currentModel.split("/").pop()})...`,
              });
              try {
                const guidance = isImport
                  ? `\nPREVIOUS ATTEMPT FAILED IMPORT RESOLUTION:\n  ${err.message}\n  at line ${err.line}\n\nFIX RULES:\n- Only import from these packages: react, react-dom, lucide-react, framer-motion.\n- Local imports MUST point at one of these existing/planned project files (use relative paths like './foo' or '../bar/baz'):\n${allPathsArr().map((p) => `  - ${p}`).join("\n")}\n- Do NOT invent file paths. If you need a helper, inline it in this file.`
                  : `\nPREVIOUS ATTEMPT FAILED with this Babel parse error — DO NOT repeat it:\n  ${err.message}\n  at line ${err.line}, column ${err.column}\nWrite a fresh, simpler implementation that compiles cleanly.`;
                const fresh = await writeFullFile(f, guidance, currentModel, stateSnapshot);
                if (fresh) {
                  content = fresh;
                  err = runValidation(content);
                  continue;
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
              }
            }
            break;
          }

          // (Layer 3) Smart Fallback — AI exhausted retries. Drop in a rich,
          // informative stub so the preview keeps working AND the user sees
          // exactly which surface needs another try. Saves ~1 full rewrite call.
          let usedFallback = false;
          if (err) {
            const label = err.kind === "import" ? "import error" : "syntax error";
            const deterministic = buildDeterministicFallback(f.path, f.purpose);
            if (deterministic) {
              const fallbackErr = runValidation(deterministic);
              if (!fallbackErr) {
                content = deterministic;
                err = null;
                usedFallback = true;
                send({
                  type: "status",
                  message: `🛟 ${f.path.split("/").pop()} couldn't be generated cleanly (${label}) — inserted a working "Coming soon" placeholder. Ask "fix ${f.path.split("/").pop()}" to retry just this file.`,
                });
              }
            }
          }

          if (err) {
            const label = err.kind === "import" ? "import error" : "syntax error";
            recentErrors.push({ path: f.path, message: err.message, line: err.line });
            // Layer 2: Last-Known-Good cache. We never emit a `file` event for a broken file,
            // so the client keeps the previous valid version (edit mode) or the stub (generate mode).
            const fileName = f.path.split("/").pop();
            const keptMsg = mode === "edit" && existingByPath.has(f.path)
              ? `❌ ${fileName} still has a ${label} (${err.message}). Kept the previous working version — preview is intact.`
              : stubByPath.has(f.path)
                ? `❌ ${fileName} still has a ${label} (${err.message}). Kept the baseline stub — preview is intact.`
                : `❌ ${fileName} still has a ${label} (${err.message}). Skipping to next file.`;
            send({
              type: "status",
              message: keptMsg,
            });
            continue;
          }

          send({
            type: "status",
            message: usedFallback
              ? `⚠️ ${f.path.split("/").pop()} validated as placeholder (retry to get real code).`
              : `✅ ${f.path.split("/").pop()} validated.`,
          });
          writtenFiles.push({ path: f.path, content, isFallback: usedFallback } as any);
          send({ type: "file", path: f.path, content });
        }

        // ═══ Layer 6: Hybrid Auto-Retry for placeholders ═══
        // After main generation, retry fallback placeholders with a STRONGER model
        // using a MINIMAL-implementation prompt. Cost-controlled:
        //   • 0 fallbacks → nothing to do
        //   • 1-3 fallbacks → auto-retry each (1 attempt, strong model)
        //   • 4+ fallbacks → skip (structural problem; would burn tokens)
        const fallbackEntries = writtenFiles.filter((w: any) => w.isFallback);
        const fallbackCount = fallbackEntries.length;

        if (fallbackCount > 0 && fallbackCount <= 3) {
          const RETRY_MODEL = "anthropic/claude-haiku-4.5";
          send({
            type: "status",
            message: `🔄 Auto-retrying ${fallbackCount} placeholder${fallbackCount === 1 ? "" : "s"} with stronger model (${RETRY_MODEL.split("/").pop()})...`,
          });

          const allPathsArr2 = () => {
            const set = new Set<string>();
            for (const w of writtenFiles) set.add(w.path);
            for (const ef of (files || [])) set.add(ef.path);
            return Array.from(set);
          };
          const runValidation2 = (path: string, c: string): ValidationError | null => {
            const synErr = validateCode(path, c);
            if (synErr) return synErr;
            const impErr = validateImports(path, c, allPathsArr2());
            if (impErr) return impErr;
            const typeErr = lightTypeCheck(path, c);
            if (typeErr) return typeErr;
            const smoke = runtimeSmokeCheck(path, c);
            if (smoke) return { message: `[smoke-test] ${smoke.message}`, line: smoke.line, snippet: smoke.snippet, kind: "syntax" };
            return null;
          };

          let retrySucceeded = 0;
          for (const fb of fallbackEntries) {
            const fileName = fb.path.split("/").pop();
            try {
              const minimalGuidance = `\nIMPORTANT — this is a SIMPLE RETRY because previous attempts failed.\nWrite the MINIMUM working version of this file:\n- Skip complex animations, fancy state, edge-case handling\n- Use only basic UI primitives that are guaranteed to compile\n- Prioritize SYNTAX CORRECTNESS over feature completeness\n- Keep it short (under 80 lines if possible)\n- Must default-export the main component\n- Use only react / lucide-react imports unless absolutely necessary\n`;
              const original = (fileList as any[]).find((x) => x.path === fb.path);
              const purpose = original?.purpose ?? "Screen/component (minimal working version)";
              const retried = await writeFullFile(
                { path: fb.path, purpose },
                minimalGuidance,
                RETRY_MODEL,
              );
              if (!retried || retried.trim().length < 20) {
                send({ type: "status", message: `⚠️ Retry of ${fileName} returned empty — keeping placeholder.` });
                continue;
              }
              const localFixed = localSyntaxFix(fb.path, retried);
              const finalContent = localFixed.fixes.length > 0 ? localFixed.content : retried;
              const verr = runValidation2(fb.path, finalContent);
              if (verr) {
                send({ type: "status", message: `⚠️ Retry of ${fileName} still invalid (${verr.message}) — keeping placeholder.` });
                continue;
              }
              const idx = writtenFiles.findIndex((w) => w.path === fb.path);
              if (idx >= 0) (writtenFiles[idx] as any) = { path: fb.path, content: finalContent, isFallback: false };
              send({ type: "file", path: fb.path, content: finalContent });
              send({ type: "status", message: `✨ ${fileName} successfully regenerated on retry.` });
              retrySucceeded++;
            } catch (retryErr) {
              const msg = retryErr instanceof Error ? retryErr.message : String(retryErr);
              send({ type: "status", message: `⚠️ Retry of ${fileName} failed (${msg}) — keeping placeholder.` });
            }
          }

          if (retrySucceeded > 0) {
            send({
              type: "status",
              message: `🎉 Auto-retry recovered ${retrySucceeded}/${fallbackCount} placeholder${retrySucceeded === 1 ? "" : "s"}.`,
            });
          }
        } else if (fallbackCount >= 4) {
          send({
            type: "status",
            message: `⚠️ ${fallbackCount} files failed to compile cleanly — skipping auto-retry to avoid token waste. Try simplifying your request, then ask me to "fix [filename]" for individual placeholders.`,
          });
        }
        // ═══ End Layer 6 ═══

        send({
          type: "done",
          summary: (() => {
            const total = fileList.length;
            const realFiles = writtenFiles.filter((w: any) => !w.isFallback);
            const fallbackFiles = writtenFiles.filter((w: any) => w.isFallback);
            const ok = realFiles.length;
            const fallbacks = fallbackFiles.length;
            const stubsKept = mode === "generate"
              ? fileList.filter((f) => stubByPath.has(f.path) && !writtenFiles.some((w) => w.path === f.path)).length
              : 0;
            const parts: string[] = [];
            parts.push(`✅ Generated **${ok}/${total} files** with real code.`);
            if (fallbacks > 0) parts.push(`🛟 **${fallbacks} placeholder${fallbacks === 1 ? "" : "s"}** inserted (AI couldn't compile cleanly).`);
            if (stubsKept > 0) parts.push(`📦 **${stubsKept} baseline stub${stubsKept === 1 ? "" : "s"}** kept (skipped due to errors).`);
            const header = parts.join("\n");
            const tip = (fallbacks + stubsKept) > 0
              ? `\n\n💡 Preview is fully working. Ask me to "fix [filename]" to retry any placeholder.`
              : ``;
            const fileList2 = writtenFiles.map((w: any) => `- \`${w.path}\`${w.isFallback ? " _(placeholder)_" : ""}`).join("\n");
            return `${header}${tip}\n\n${fileList2}\n\nCheck the live preview to see your app running.`;
          })(),
        });
        controller.close();
      } catch (e) {
        console.error("stream error", e);
        send({ type: "error", message: e instanceof Error ? e.message : "Unknown error" });
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { mode, userMessage, plan, files } = await req.json();
    const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY");
    if (!OPENROUTER_API_KEY) throw new Error("OPENROUTER_API_KEY not configured");

    if (mode === "generate" || mode === "edit") {
      return handleGenerateStream(mode, userMessage, plan, files || [], OPENROUTER_API_KEY);
    }
    return handlePlanOrChat(mode, userMessage, OPENROUTER_API_KEY);
  } catch (e) {
    console.error("ai-chat error:", e);
    return jsonError(500, e instanceof Error ? e.message : "Unknown error");
  }
});
