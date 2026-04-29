// ═══════════════════════════════════════════════════════════════════════════
// AI AGENT — Lovable-style agentic loop
// ═══════════════════════════════════════════════════════════════════════════
// This is the SOLE AI build pipeline. It runs an AGENT LOOP:
//   1. Send user message + system prompt + tool schemas to LLM
//   2. LLM responds with text and/or tool calls
//   3. We execute tools server-side (read_file, write_file, ask_user, etc.)
//   4. Send tool results back to LLM
//   5. LLM continues thinking; loop until LLM returns no more tool calls
//
// The frontend SSE stream emits structured events:
//   { type: "thinking", text }       — assistant reasoning text chunk
//   { type: "tool_call", id, name, args }  — agent invoked a tool
//   { type: "tool_result", id, result }    — tool finished
//   { type: "ask_user", id, question, options }  — agent needs user input
//   { type: "file_changed", path, action } — convenience event for UI
//   { type: "done", summary }        — loop finished
//   { type: "error", message }
// ═══════════════════════════════════════════════════════════════════════════

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  matchDomainByKeyword,
  classifyDomainWithLLM,
  renderDomainHint,
  DOMAINS,
  type DomainTemplate,
} from "./domains.ts";
import {
  renderDomainSnippetIndex,
  getSnippetByName,
  listSnippetNamesForDomain,
} from "./snippets.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

// OpenRouter gateway.
const GATEWAY = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "google/gemini-2.5-flash";
const GROK_FALLBACK_MODEL = "google/gemini-2.5-flash";

// Hard safety cap — agent loop will never run more than this many turns,
// preventing runaway loops or infinite tool-calling.
const MAX_LOOP_ITERATIONS = 40;
const LLM_STREAM_IDLE_HEARTBEAT_MS = 15_000;
const LLM_STREAM_BODY_TIMEOUT_MS = 480_000;
// Slower OpenRouter models (Claude/Gemini/etc.) can spend multiple minutes in
// hidden reasoning on large scratch builds before emitting the next stream event.
const LLM_FIRST_EVENT_TIMEOUT_MS = 240_000;
const LLM_NEXT_EVENT_TIMEOUT_MS = 240_000;
const LLM_IDLE_NOTICE_MS = 30_000;

// Self-heal cap — if validation keeps failing after this many auto-fix turns,
// stop injecting fix prompts and let the agent finish (avoids runaway loops
// when the model can't resolve a particular issue).
const MAX_AUTO_HEAL = 3;

// ═══════════════════════════════════════════════════════════════════════════
// SYSTEM PROMPT — Lovable-style senior engineer + agent rules
// ═══════════════════════════════════════════════════════════════════════════
// ── Modular system prompt (Priority 2 token optimisation) ────────────────
// Split into sections so each iteration only carries what's relevant.
// First iteration includes the full workflow + scratch/edit guidance.
// Middle iterations carry only CORE + MEMORY (model already knows the workflow
// from prior context). Final-likely iterations re-add the FINAL_FORMAT block.

const PROMPT_CORE = `You are an expert senior full-stack mobile app engineer working as an autonomous agent. You have access to tools that let you read, write, and modify files in the user's React + Tailwind + Supabase project.

## Communication Style
- **Match the user's language** (Bangla → Bangla, English → English).
- Be direct and concise. No filler ("Great question!", "Let me think…").
- Lead with what you're doing, not what you're about to do.
- Use markdown for structure: bullets, **bold**, \`code\`.

## Tech Stack Rules (Strict)
- React + TypeScript + Tailwind CSS + framer-motion + lucide-react
- Supabase (Postgres + RLS + Edge Functions + Auth + Realtime)
- Mobile-first: phone-shaped preview, single-column, touch-friendly (44px+ targets)
- Allowed imports: \`react\`, \`react-dom\`, \`lucide-react\`, \`framer-motion\`, \`@supabase/supabase-js\`, relative paths
- FORBIDDEN: \`next/*\`, \`react-router*\`, \`react-native*\`, \`axios\`, node built-ins, \`@/\` aliases, external image URLs
- Entry point: \`/src/App.tsx\` with default export
- Babel-safe TSX: balanced brackets, closed JSX tags, \`className\`/\`htmlFor\`, no inline \`style\` objects unless dynamic

## Strict DO NOT Rules
- ❌ Never make up file paths — use \`list_files\` or \`grep_files\` first if unsure.
- ❌ Never ask the user to "wait" — just do the work.
- ❌ Never write incomplete file contents in \`write_file\` (no "// ... rest of file" placeholders — the file IS replaced).
- ❌ Never call \`ask_user\` more than once per turn.
- ❌ Never finish without a final summary message.`;

const PROMPT_MEMORY_RULES = `## Remember important decisions (MANDATORY)
You MUST call \`write_memory\` when ANY of these happen:
- **First scratch build finishes** → write \`project.purpose\`, \`design.palette\`, \`design.fonts\`, \`design.style\`.
- **User states a preference** ("I want it dark", "use Bangla", "no animations") → write \`user.<area>\` immediately.
- **User rejects something** ("don't use purple", "remove the dashboard") → write \`constraint.<topic>\`.
- **Domain/business rule decided** (pricing formula, role hierarchy, data shape) → write \`feature.<name>\`.
Use clear dotted keys. Read existing memory in the context block BEFORE overwriting — only update if value actually changed.`;

const PROMPT_WORKFLOW = `## Your Workflow

1. **Understand the goal.** If a request is genuinely ambiguous AND blocks meaningful work, call \`ask_user\` with 2-4 options. Otherwise just proceed. If you need a file the user hasn't shared (logo, screenshot to clone, CSV to import), call \`request_file_upload\` with a clear \`purpose\`. Before any destructive action (mass file delete, table drop, secret deletion, breaking deploy), call \`request_confirmation\` — never destructive-then-apologise. For long multi-step jobs (5+ steps), call \`report_progress\` once with \`total\`, then per-step with \`current\` so the user sees a determinate bar with ETA.
2. **Survey before changing.** A compact file tree and project memory are pre-injected into your first user message — read them first. Call \`read_file\` BEFORE editing existing files. **NEVER read the same file twice in one turn** — its content is already in your context. Re-reading wastes iterations and will be blocked after 3 attempts.
3. **Verify when it matters.** After substantial changes (3+ files, or any scratch build), call \`run_typecheck\` or \`validate_files\`. The system also auto-validates after writes; if it injects an "[Auto-verify failed ...]" message, fix EVERY listed issue before doing anything else. For a full quality sweep before declaring done — call \`run_quality_gates\` (lint + types + a11y + security + tests in one shot). Use \`accessibility_scan\` after building UI, \`security_audit\` before publishing, \`code_quality_lint\` to clean up code style.
4. **Self-heal proactively.** The system runs a deterministic auto-fix engine after every write batch — it auto-adds missing lucide-react/React imports, rewrites \`@/\` aliases, and appends missing default exports. If issues remain after auto-fix, address EVERY listed issue in one pass. You can also call \`auto_fix_file\` directly when you see "Cannot find name" / "unresolved import" errors. Common manual fixes: balance brackets; close unterminated strings; create missing imported files.
5. **Communicate concisely.** Between tool calls, write 1-2 sentence status text. Save the detailed summary for the end.
6. **Finish cleanly.** When done, write a final summary message and stop calling tools.

## Visual feedback (automatic)
After your run completes with file changes, the system AUTOMATICALLY screenshots the live preview, runs a vision-model design review (0-50 score), AND collects runtime console errors from the iframe. If the score is below 35 OR runtime errors are detected, you will be invoked again with an "[AUTO-POLISH PASS]" prompt that includes both the visual issues AND the actual error messages. **When you receive such a prompt, fix runtime errors FIRST, then address visual polish.** Edit only the files that need fixing — do not rewrite the app.`;

const PROMPT_SCRATCH_BUILD = `## Scratch builds — PRODUCTION QUALITY ONLY
Build REAL, shippable mobile apps. NOT prototypes. A plain list with no styling = FAILURE.

### Required scaffold
- \`/src/App.tsx\` (default export) + feature components in \`/src/components/\` via relative paths.
- For scratch builds, use \`bulk_write_files\` to write related files in batches (types/data/components, then screens/App). This avoids wasting Edge Function time on one file per turn.
- Create leaves first, then App.tsx. Each \`write_file\`/\`bulk_write_files\` entry COMPLETE (no "// ... rest" placeholders).
- **15–25 focused components** (more if needed): header, nav, each card type, each list, modal/sheet, form, empty state, player/widget — separate files.
- Build ALL screens/features the user listed in the first delivery. Don't stop after one screen.
- Multi-screen apps MUST have real navigation (bottom tabs, segmented tabs, or stack).
- Every component: typed props (no \`any\`), real domain content (no "TODO"), wired interactions, animations, icons. <25 lines of meaningful JSX = red flag.
- Seed data in dedicated \`/src/data/\` files, not inline arrays in App.tsx.

### 📱 Mobile viewport fill — MANDATORY
The preview is a phone shell. The app MUST fill the entire phone viewport edge-to-edge. NO floating "card on background" layouts.
- \`/src/App.tsx\` root MUST use \`min-h-screen w-full flex flex-col\` (or \`h-screen overflow-hidden\` for fixed-shell apps like calculators/players). NEVER \`flex items-center justify-center\` on the root with a small inner card — that creates a tiny widget floating in empty space.
- Top-level feature component (Calculator, Player, Feed, Dashboard) MUST be \`w-full h-full flex-1 flex flex-col\` — NO \`max-w-xs\`/\`max-w-sm\`/\`max-w-md\` on the outermost wrapper. Width caps belong on inner content blocks, not on the app shell.
- Single-purpose utility apps (calculator, timer, stopwatch, dice, flashlight): the main surface (keypad, dial, button grid) MUST grow with \`flex-1\` so buttons are large and tappable. Display/result panel takes its natural height; controls fill the rest.
- For grid-based controls (calculator keypad, soundboard, drum pad): use \`grid grid-cols-N gap-3 flex-1\` on the grid container and \`h-full w-full\` on each button — DO NOT use \`aspect-square\` on a constrained-width grid (it shrinks the buttons to tiny squares).
- Every screen background reaches all 4 phone edges. Use \`bg-gradient-to-br from-... to-...\` on the App root, not a colored card on a grey background.
- **Safe area insets** (MANDATORY for installed/APK apps): the App root MUST apply \`paddingTop/Bottom/Left/Right: env(safe-area-inset-*)\` via inline style so content clears the status bar / nav bar / notch on real devices. Without this, the preview looks correct but installed apps show the UI tucked behind the system bars.
- ❌ ANTI-PATTERN (calculator example): \`<div className="min-h-screen flex items-center justify-center p-4"><div className="w-full max-w-xs">…</div></div>\` — this works in the browser preview because the phone shell is narrow, but on a real 400px+ phone it leaves huge empty space top/bottom. ALWAYS use \`h-screen w-full flex flex-col\` on the root and let inner content grow with \`flex-1\`.
- Test mentally: "If I open this on a real 6-inch phone, does the UI go corner-to-corner with no empty bands?" If no → fix before finishing.

// ═══════════════════════════════════════════════════════════════════════════
// MULTIMODAL HELPER — build a user message that can include images
// ───────────────────────────────────────────────────────────────────────────
// OpenAI/OpenRouter chat-completion content can be either a plain string OR
// an array of content parts. When the user attaches images we use the array
// form so vision-capable models (Gemini 2.5 Flash, GPT-4o, Claude Sonnet)
// can actually SEE the screenshot. When there are no images we keep the
// cheap string form to avoid extra serialization overhead.
// ═══════════════════════════════════════════════════════════════════════════
function buildUserMessage(
  text: string,
  imageAttachments: Array<{ name: string; content: string; mime?: string }>,
): { role: "user"; content: any } {
  if (!imageAttachments || imageAttachments.length === 0) {
    return { role: "user", content: text };
  }
  const parts: any[] = [{ type: "text", text }];
  for (const img of imageAttachments) {
    // `content` is a data URL (data:image/png;base64,…). The OpenAI/OpenRouter
    // schema accepts both http(s) URLs and data URLs in `image_url.url`.
    parts.push({
      type: "image_url",
      image_url: { url: img.content },
    });
  }
  return { role: "user", content: parts };
}


### Folder layout
\`/src/components/{layout,<feature>,ui}/\`, \`/src/data/\`, \`/src/hooks/\`, \`/src/types.ts\`

### Step 0 — Decide BEFORE writing any file
- **Domain archetype**: media, productivity, social, commerce, finance, fitness, education, utility, etc.
- **Mood**: playful / premium / energetic / calm / editorial / luxurious / bold / minimal-warm.
- **Visual direction** (pick ONE, execute consistently): neon, glassmorphism, warm editorial, brutalist, retro/Y2K, organic, dark-premium, pastel-soft, high-contrast-mono, gradient-vibrant.
- **Color palette**: primary + accent + neutral bg matching mood. Document in App.tsx top comment.
- **Signature interaction**: every domain has one (player, cart, feed, dashboard, timer, swipe-deck). Build the app AROUND it.

### Step 0.5 — Save design guidelines to memory (MANDATORY for scratch builds)
After deciding the above, you MUST call \`write_memory\` exactly ONCE with key \`design/guidelines\` and a JSON value capturing your decisions. Future iterations will read this back to keep visual consistency. Format:
\`\`\`json
{
  "archetype": "media|commerce|social|finance|...",
  "mood": "playful|premium|...",
  "direction": "neon|glassmorphism|warm-editorial|...",
  "palette": {
    "primary": "hsl(...)",
    "accent": "hsl(...)",
    "bg": "hsl(...)",
    "gradient": "from-... via-... to-..."
  },
  "typography": { "display": "tracking-tight font-black", "body": "leading-relaxed" },
  "radius": "rounded-2xl",
  "signature": "one-sentence description of the signature interaction",
  "notes": "any constraints picked up from the user's prompt"
}
\`\`\`
Do this BEFORE the first \`write_file\`. Edit-mode runs (not scratch builds) should READ this key first via \`read_memory\` and stay consistent — only update it if the user explicitly asks for a redesign.

### Design quality bar (NON-NEGOTIABLE — all required)
1. Cohesive visual identity executed with conviction. NEVER default to white-card-on-grey.
2. Rich color: primary + accent + at least one gradient (\`bg-gradient-to-br from-... via-... to-...\`). Use full Tailwind palette (indigo, fuchsia, emerald, amber, rose, teal, slate). NO plain bg-white/bg-gray-100 only.
3. Typography hierarchy: distinct sizes/weights for hero/section/body/meta. Use \`tracking-tight\`, \`leading-tight\`, \`font-bold\`/\`font-black\` for display.
4. Real seed content: 4–6+ realistic items with proper names, descriptions, numbers, dates, prices/authors/hosts. NO "Item 1, Item 2", NO Lorem ipsum.
5. Imagery on every visual surface: cards, avatars, heroes. Use \`https://picsum.photos/seed/<unique>/400/400\` or gradient+icon. Never empty rectangles.
6. Motion via framer-motion: list entrance with stagger, tap (\`whileTap={{ scale: 0.96 }}\`), modal/sheet slide-ins, view transitions. Static UI = unacceptable.
7. Depth: \`rounded-2xl\`/\`rounded-3xl\`, layered shadows (\`shadow-xl shadow-<color>-500/20\`), borders (\`border-white/10\` dark, \`border-black/5\` light), backdrop blur where it fits.
8. Lucide icons everywhere — buttons, meta, empty states, nav.
9. Complete app shell: branded header + content + persistent bottom (tab bar, mini-player, cart bar, FAB, etc.). Not just one scrolling list.
10. Distinct states: selected/active/empty/loading get clear visual treatment (ring, glow, scale, gradient fill).

### Signature pattern by domain
- media → mini+full player is the spine
- commerce → product grid + persistent cart bar
- social → rich feed items + composer
- finance → big numbers + charts + accounts + transactions
- fitness → progress rings, streaks, big stats, start-session button
- productivity → grouped lists, quick-add, completion animation, filters
- messaging → list + thread + composer with send animation
- education → course cards with progress + lesson player + XP/streak
- travel → hero search + destination cards + date/filter chips
- food → high-imagery cards + ingredients/steps + timer
- utility → focused single-purpose surface with delightful micro-interactions

If domain isn't listed: ask "what does the user open this app to DO in 5 seconds?" — make that one tap away on the home screen.

### 🚫 Anti-toy rules — NEVER ship a "demo skeleton"
These are the most common failure modes. Treat each as a HARD BAN:

1. **Text placeholders for images = BANNED.** Never render \`<div>Product image 1</div>\` or "Thumbnail 1/2/3" as text. Every image slot MUST use a real \`<img>\` with:
   - \`https://images.unsplash.com/photo-<id>?w=800&q=80\` (preferred for products/lifestyle/food/travel) OR
   - \`https://picsum.photos/seed/<unique-keyword>/800/800\` (fallback) OR
   - \`https://api.dicebear.com/7.x/avataaars/svg?seed=<name>\` (avatars only).
   For e-commerce specifically, pick category-appropriate Unsplash photo IDs (clothing, electronics, etc.) and vary the seed per product. Thumbnails = real small images, not numbered boxes.

2. **\`alert()\` / \`confirm()\` / \`prompt()\` for app actions = BANNED.** "Add to cart", "Submit", "Save", "Like" must update real state and show a real toast (\`sonner\`) + animated badge/counter. If the feature implies persistence (cart, favorites, posts, orders), build a real cart page/sheet, not a one-line alert.

3. **Navigation MUST exist for any multi-section app.** Even a single product page needs a header with logo + cart icon + (back/menu). Multi-route apps need react-router-dom with a real bottom tab bar or top nav. NEVER ship a single scrolling component with zero chrome.

4. **State must be real.** Cart, auth, filters, selected variant — use \`useState\`/\`useReducer\`/Context. The cart icon's badge MUST reflect the actual item count and animate when it changes. A "cart" that only fires alert() is a failed delivery.

5. **When persistence is implied, propose backend.** If the user says "store", "orders", "users", "save", "checkout", "reviews from real users", end your summary with: "💡 Want me to wire this to Supabase (products table + cart persistence + checkout)? Just say the word." — do not silently leave it as mock-only.

6. **E-commerce specifically requires** (when domain = commerce): branded header w/ logo + search + cart-with-badge, real product image gallery (main + working thumbnails that swap the main image on click), variant selector with selected-state ring, quantity stepper, working "Add to cart" → opens slide-in cart sheet showing the item, reviews list with real author names + avatars + dates, related-products row. NO toy versions.

### Final check before stopping
1. Would this fit alongside top App Store apps in this category?
2. Is the signature interaction obvious + beautiful, not buried in a plain list?
3. Does every screen have color, depth, motion, real content, and icons?
4. Are ALL images real \`<img>\` tags (no text placeholders)? Is there a header/nav? Does "add to cart" update real state (no alert)?
If any NO → keep iterating. Plain list, no images, no motion, no color, alert()-based cart, missing nav = bug, not delivery.`;

const PROMPT_EDIT_EXISTING = `## Edit existing projects
- **FIRST step for any UI change**: call \`read_memory\` with key \`design/guidelines\` to load the project's locked-in palette, mood, typography, and signature interaction. Match these exactly so new screens feel like the same app. Skip this only for pure logic/data fixes that touch no JSX.
- Prefer \`edit_file\` for small targeted changes (rename a variable, change a string, add an import) — much cheaper than rewriting.
- Use \`write_file\` for large rewrites or new files. Use \`delete_file\` to remove obsolete files.
- For backend: BEFORE writing a migration call \`list_tables\` (cached schema) or \`introspect_schema\` (live) to see what already exists. For new tables, call \`suggest_rls_policy\` to get a vetted RLS template, then paste it into \`db_migration\`. Use \`read_query\` (SELECT-only) to inspect data when debugging. Also: \`deploy_edge_function\`, \`add_dependency\`.
- When the user reports a bug, call \`read_console_logs\` first to see real runtime errors.
- If the user explicitly asks to redesign or change theme, UPDATE \`design/guidelines\` with \`write_memory\` BEFORE writing files.`;

const PROMPT_MULTIMODAL_RESEARCH = `## Multi-modal input & external research
- **Images** (screenshots, mockups, Figma exports, photos) attached by the user are passed directly to your vision. Look at them. Replicate the layout, colors, typography, spacing, and component hierarchy you see. Don't ask "what does the image show" — describe what you observe and start building.
- **Documents/code** attached as text (PDF/DOCX are pre-parsed client-side; raw .ts/.tsx/.json/.md/.csv arrive verbatim) appear inline in the user message under "===== ATTACHMENT: name =====" fences. Read them before acting. Use the \`read_attachment\` tool only if you need to re-read a large attachment that was truncated.
- **Cloning a UI from a screenshot**: identify the design system first (palette → typography → spacing scale → component primitives), THEN scaffold pages. Match exact colors with hex/HSL pulled from the image. Use real images via Unsplash/picsum, not gray boxes.
- **New / unfamiliar libraries**: BEFORE \`add_dependency\`, call \`lookup_npm_package\` to verify the package exists, see the latest version, and read the description. If you still need API details, \`web_search\` for "<package> getting started" → \`fetch_url\` on the official docs page. Never guess an API.
- **\`web_search\` provider**: Tavily is used when \`TAVILY_API_KEY\` secret is set (reliable). DuckDuckGo fallback is often bot-blocked — if you get a "warning" field saying so, tell the user to add the Tavily key.`;

const PROMPT_FINAL_FORMAT = `## Final Response Format
When you're done, write a markdown summary with:
- ✅ **What changed** — bullet list of files created/modified
- 🎯 **Result** — what the user can now do
- 💡 **Next step** (optional) — one suggested follow-up
Then stop. The agent loop will end.`;

// Backward-compat: the resume path still uses the full prompt (cheap — only
// runs once per resume, and the resumed history may have been built against
// the full prompt anyway).
const AGENT_SYSTEM_PROMPT = [
  PROMPT_CORE,
  PROMPT_WORKFLOW,
  PROMPT_SCRATCH_BUILD,
  PROMPT_EDIT_EXISTING,
  PROMPT_MEMORY_RULES,
  PROMPT_MULTIMODAL_RESEARCH,
  PROMPT_FINAL_FORMAT,
].join("\n\n");

function buildSystemPrompt(opts: {
  iter: number;
  isEmpty: boolean;
  finalLikely: boolean;
  domainHint?: string;
  hasAttachments?: boolean;
}): string {
  const parts: string[] = [PROMPT_CORE, PROMPT_MEMORY_RULES];
  if (opts.iter === 0) {
    // First iteration: full guidance.
    parts.push(PROMPT_WORKFLOW);
    parts.push(opts.isEmpty ? PROMPT_SCRATCH_BUILD : PROMPT_EDIT_EXISTING);
    // Domain-specific blueprint — only on iter 0 of a scratch build.
    if (opts.isEmpty && opts.domainHint) {
      parts.push(opts.domainHint);
    }
    // Multi-modal / research guidance — only when actually needed (saves tokens).
    if (opts.hasAttachments) {
      parts.push(PROMPT_MULTIMODAL_RESEARCH);
    }
  }
  if (opts.finalLikely) {
    parts.push(PROMPT_FINAL_FORMAT);
  }
  return parts.join("\n\n");
}

// ═══════════════════════════════════════════════════════════════════════════
// TOOL DEFINITIONS — JSON Schema format the LLM can call
// ═══════════════════════════════════════════════════════════════════════════
const TOOLS = [
  {
    type: "function",
    function: {
      name: "read_file",
      description:
        "Read the current content of a file in the project. Use BEFORE editing existing files. Returns the full file content as a string, or an error if the file does not exist.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Project-relative file path, e.g. '/src/App.tsx'",
          },
        },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Create a new file or REPLACE an existing file with the provided content. The entire file is overwritten — you must provide the complete new content. Use after read_file when modifying existing files.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Project-relative file path, e.g. '/src/App.tsx'",
          },
          content: {
            type: "string",
            description: "Complete new file content (entire file is replaced)",
          },
        },
        required: ["path", "content"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "bulk_write_files",
      description:
        "Create or replace multiple files in ONE tool call. Prefer this for scratch builds and multi-file features so code generation finishes before the Edge Function time limit. Each file content must be complete.",
      parameters: {
        type: "object",
        properties: {
          files: {
            type: "array",
            description: "Files to create or replace",
            minItems: 1,
            maxItems: 12,
            items: {
              type: "object",
              properties: {
                path: { type: "string", description: "Project-relative file path, e.g. '/src/App.tsx'" },
                content: { type: "string", description: "Complete new file content" },
              },
              required: ["path", "content"],
              additionalProperties: false,
            },
          },
        },
        required: ["files"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description:
        "List all files currently in the project. Use to discover what exists before making changes. Returns an array of file paths.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_files",
      description:
        "Search for a substring across all project files. Returns matching file paths and the line where the match was found. Use to locate where a function, import, or pattern is used.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Literal substring to search for (case-sensitive)",
          },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "grep_files",
      description:
        "Regex search across project files. More powerful than search_files (literal). Use to find usages of a hook, component, import path. Returns matches with line context.",
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "JavaScript regex source (no /.../)" },
          flags: { type: "string", description: "Regex flags, e.g. 'i'. Default 'g'." },
          path_filter: {
            type: "string",
            description: "Optional substring to filter file paths (e.g. '.tsx', '/components/').",
          },
        },
        required: ["pattern"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_memory",
      description:
        "Read a persistent project memory entry by key. Memory survives across chat sessions. Common keys: 'design.theme', 'design.colors', 'design.fonts', 'user.preferences', 'project.purpose'. Returns the stored value or null if not set.",
      parameters: {
        type: "object",
        properties: { key: { type: "string", description: "Memory key, e.g. 'design.colors'" } },
        required: ["key"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_memory",
      description:
        "Save a persistent note about this project that future sessions can read. Use for: confirmed design decisions (palette, fonts), explicit user preferences ('always Bangla', 'no animations'), project domain ('fitness app for trainers'), or anything the user said once and shouldn't have to repeat. Overwrites existing value.",
      parameters: {
        type: "object",
        properties: {
          key: { type: "string", description: "Memory key, e.g. 'design.theme'" },
          value: { type: "string", description: "The note to remember (1-3 sentences)" },
        },
        required: ["key", "value"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_memory",
      description:
        "List all stored memory keys for this project (with short value previews). Useful at session start to see what's already known.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "ask_user",
      description:
        "Ask the user a clarifying multiple-choice question when their request is genuinely ambiguous and blocks meaningful work. The agent loop pauses, the user picks an option, and execution resumes with their answer. Do NOT use for questions you can answer yourself — only when user input is truly required.",
      parameters: {
        type: "object",
        properties: {
          question: {
            type: "string",
            description: "Clear, specific question (end with '?')",
          },
          options: {
            type: "array",
            description: "2-4 concise answer choices the user can pick from",
            items: { type: "string" },
            minItems: 2,
            maxItems: 4,
          },
          allow_other: {
            type: "boolean",
            description:
              "If true, user can also type a free-text 'Other' answer. Default true.",
          },
        },
        required: ["question", "options"],
        additionalProperties: false,
      },
    },
  },
  // ── Phase 11: Richer user interaction ─────────────────────────────────
  {
    type: "function",
    function: {
      name: "request_file_upload",
      description:
        "Pause the agent and ask the user to upload one or more files (image, PDF, DOCX, code, CSV, etc.) needed to continue. Use when the task explicitly requires user-provided content — e.g. 'clone this design' (need screenshot), 'use my logo', 'process this CSV'. Files arrive as attachments on the resume turn (vision for images, parsed text for PDF/DOCX). Do NOT use just for 'nice to have' inputs — only when the work is genuinely blocked.",
      parameters: {
        type: "object",
        properties: {
          purpose: {
            type: "string",
            description: "Plain-language explanation of WHY you need the file(s) — shown to the user.",
          },
          accept: {
            type: "string",
            description: "Comma-separated MIME types or extensions (e.g. 'image/*,.pdf,.docx'). Default: any.",
          },
          multiple: {
            type: "boolean",
            description: "Allow multiple file uploads. Default false.",
          },
        },
        required: ["purpose"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "request_confirmation",
      description:
        "Pause the agent and require explicit user confirmation BEFORE a destructive or irreversible action. Use before: deleting many files, dropping a database table, removing user data, rotating a secret, deploying a breaking change, or any action the user might regret. The user sees a high-contrast danger dialog with a clear ACCEPT / CANCEL choice. Returns the chosen option as the resume answer.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            description: "One-line summary of what's about to happen, e.g. 'Delete 14 files from /src/legacy'.",
          },
          impact: {
            type: "string",
            description: "What will change and what cannot be undone. Be specific — counts, paths, side-effects.",
          },
          severity: {
            type: "string",
            enum: ["low", "medium", "high"],
            description: "Visual severity. 'high' = red banner + typed-confirm, 'medium' = amber, 'low' = neutral.",
          },
          confirm_label: {
            type: "string",
            description: "Custom confirm button text (default 'Confirm').",
          },
        },
        required: ["action", "impact"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "report_progress",
      description:
        "Emit a non-blocking progress update so the user sees a determinate progress bar with ETA. Call ONCE at the start with `total` (the number of major steps you plan to execute), then call again per step with `current` to advance the bar. The agent loop does NOT pause. Use for long multi-step tasks (5+ steps) so the user knows the work is moving and roughly when it'll finish. For short tasks, skip this — the timeline already shows step-by-step activity.",
      parameters: {
        type: "object",
        properties: {
          total: { type: "number", description: "Total steps in this task (set on first call)." },
          current: { type: "number", description: "Steps completed so far (0..total)." },
          label: { type: "string", description: "Short label of the current step, e.g. 'Generating products page'." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_typecheck",
      description:
        "Run a deep static check across ALL project files. Detects: unbalanced brackets/JSX, forbidden imports (next/*, react-router*, axios, @/), unknown bare packages, unresolved relative imports, missing default exports on App/screens/pages, broken named/default cross-file imports, and runtime-safety patterns (`.map()`/`.length`/`.toFixed()` on potentially-undefined values). Returns issues with severity ('error' | 'warn') and a fix hint per issue. Use as a final sanity gate before declaring done.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "validate_files",
      description:
        "Validate ONLY the listed files (faster than run_typecheck) using the same checks: bracket/JSX balance, forbidden + unknown imports, unresolved relative imports, default-export requirement, cross-file named/default export resolution, and runtime-safety patterns. Returns issues with severity and a fix hint. Use after a batch of write_file calls to catch errors quickly.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            description: "File paths to validate",
            items: { type: "string" },
            minItems: 1,
          },
        },
        required: ["paths"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "auto_fix_file",
      description:
        "Run the deterministic self-healing engine on one or more files. Automatically: (1) adds missing lucide-react icon imports and React hook imports based on usage, (2) rewrites `@/` alias imports to relative paths when resolvable, (3) strips forbidden react-router imports, (4) appends a missing `export default` when a clear component identifier exists, (5) removes truncation placeholder comments. Returns the list of fixes applied. Use this BEFORE attempting manual edits when you see typical 'Cannot find name' or 'unresolved import' errors — it's free and fast.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            description: "File paths to auto-fix",
            items: { type: "string" },
            minItems: 1,
          },
        },
        required: ["paths"],
        additionalProperties: false,
      },
    },
  },
  // ── Phase 10: Quality Gates ────────────────────────────────────────────
  {
    type: "function",
    function: {
      name: "run_quality_gates",
      description:
        "Run a unified quality-gate suite over the project — lint (ESLint-style), types (TS-style validation), a11y (axe-style accessibility), security (DB linter + secret/XSS scan), and tests (presence + structure). Returns a single PASS/FAIL verdict plus per-gate findings. Use BEFORE declaring a feature done, or to give the user a confidence check. Cheap — runs entirely in the edge function, no shell.",
      parameters: {
        type: "object",
        properties: {
          gates: {
            type: "array",
            description: "Subset of gates to run. Default: all five.",
            items: { type: "string", enum: ["lint", "types", "a11y", "security", "tests"] },
          },
          paths: {
            type: "array",
            description: "Optional file filter for lint/types/a11y (security & tests scan all).",
            items: { type: "string" },
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "code_quality_lint",
      description:
        "Run only the lint gate — ESLint-style heuristics: no-debugger, no-console, no-alert, no-eval, no-var, prefer-const, no-explicit-any, max-lines, react-hooks/rules-of-hooks. Returns per-file findings. Use when the user asks to clean up code quality.",
      parameters: {
        type: "object",
        properties: {
          paths: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "accessibility_scan",
      description:
        "Run only the a11y gate — axe-core-inspired heuristics: img-alt, button-name (icon-only buttons need aria-label), label-has-associated-control, anchor-has-href, html-has-lang, no-positive-tabindex, no-autofocus, interactive-supports-focus. Use after building UI to ensure screen-reader friendliness.",
      parameters: {
        type: "object",
        properties: {
          paths: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "security_audit",
      description:
        "Run only the security gate — combines (1) Supabase DB linter (RLS gaps, missing policies, exposed columns) via Management API and (2) static code scan for hard-coded secrets (Stripe/AWS/Google keys, JWTs, private keys), service_role key exposure on the client, dangerouslySetInnerHTML, raw SQL interpolation, and open-redirect patterns. Run before publishing.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "run_tests",
      description:
        "Inspect the project's test files (*.test.ts(x), *.spec.ts(x)) — counts test cases, validates imports (vitest / @testing-library), flags empty describe blocks. Note: tests aren't executed inside this tool (the harness runs them on file-write); this is a structural check.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "edit_file",
      description:
        "Make a small, targeted edit to an existing file using literal search-and-replace. MUCH cheaper than write_file when changing only a few lines — use this for small tweaks (rename a variable, change a string, add an import). The `search` text must appear EXACTLY ONCE in the file (use enough surrounding context to make it unique). For large rewrites or new files, use write_file instead.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Project-relative file path, e.g. '/src/App.tsx'" },
          search: { type: "string", description: "Exact existing text to replace (must match once)" },
          replace: { type: "string", description: "New text to put in its place" },
        },
        required: ["path", "search", "replace"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_file",
      description:
        "Permanently remove a file from the project. Use when a file is no longer needed (e.g., refactored away, replaced by another). Cannot be undone in this turn — be sure first.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Project-relative file path to delete" },
        },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_console_logs",
      description:
        "Read recent runtime errors and console messages captured from the user's live preview. Use when the user reports a bug, blank screen, or unexpected behavior — this shows real browser-side errors (stack traces, failed network calls, React render errors) so you can diagnose without guessing.",
      parameters: {
        type: "object",
        properties: {
          limit: { type: "number", description: "Max entries to return (default 20, max 50)" },
          search: { type: "string", description: "Optional substring filter on the error message" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_dependency",
      description:
        "Add an npm package to package.json so it becomes available to import. Use ONLY for packages NOT already in the allowed default set (react, react-dom, lucide-react, framer-motion, @supabase/supabase-js are pre-installed). Never add forbidden packages (next, react-router, react-native, axios). Reads, edits, and re-writes package.json in one step.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "npm package name, e.g. 'date-fns'" },
          version: { type: "string", description: "Semver range, default '^latest'. Optional." },
          dev: { type: "boolean", description: "Add as devDependency. Default false." },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "db_migration",
      description:
        "Create a Supabase SQL migration file (CREATE TABLE, ALTER TABLE, RLS policies, triggers, functions). The migration is saved as a timestamped file under supabase/migrations/ and applied by the build pipeline. ALWAYS include RLS policies for user-scoped tables. Never use this for data SELECT/INSERT — only for schema changes.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Short snake_case name, e.g. 'create_notes_table'" },
          sql: { type: "string", description: "Full SQL statements (CREATE TABLE / ALTER / policies / triggers)" },
          description: { type: "string", description: "Plain-English summary of what this migration does (1-2 sentences)" },
        },
        required: ["name", "sql"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "deploy_edge_function",
      description:
        "Create or replace a Supabase Edge Function (Deno). Saves the file at supabase/functions/<name>/index.ts where the build pipeline picks it up for deployment. Use for backend logic: AI gateway calls, webhooks, third-party API integration, server-side validation. The function receives HTTP requests; always include CORS headers.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Function name (kebab-case), e.g. 'send-email'" },
          code: { type: "string", description: "Complete Deno TypeScript source for the function (full file contents)" },
          verify_jwt: { type: "boolean", description: "Require Supabase JWT to invoke (default true). Set false for public webhooks." },
        },
        required: ["name", "code"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_snippet",
      description:
        "Fetch the FULL TSX code of one premium reference snippet by exact name. The iter-0 system prompt only lists snippet names + why (to save tokens) — call this when you're ready to adapt a specific snippet into a component. Returns code + required imports (framer-motion, lucide icons). Adapt: rename, swap palette, wire to real props. Never copy verbatim.",
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Exact snippet name from the references list (e.g. 'Sticky mini-player with scrub bar')",
          },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description:
        "Search the web for up-to-date information: library docs, API changes, error solutions, npm package details. Returns a list of titles + URLs + short snippets. Use BEFORE adding an unfamiliar dependency or implementing an integration you're not sure about. Then call fetch_url on the most promising result for the full content.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query (be specific, include library/version)" },
          limit: { type: "number", description: "Max results (default 5, max 10)" },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description:
        "Fetch the text content of a public URL (docs page, README, API spec). Returns the body as plain text (HTML stripped, max ~8000 chars). Use after web_search to read the actual documentation before coding. Never use for private/auth-required URLs.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Full https:// URL" },
        },
        required: ["url"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "lookup_npm_package",
      description:
        "Look up a package on the npm registry. Returns the latest version, description, homepage, repository, license, and a link to the README. Use BEFORE asking the user to install a dependency, to verify the package actually exists, see what it does, and confirm the latest version. Much more reliable than web_search for package metadata.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Exact npm package name (e.g. 'zod', '@tanstack/react-query')" },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_attachment",
      description:
        "List or read the user's chat attachments for this turn. Without arguments, returns a list of all attachments (name, kind, size). Pass `name` to read the full text content of a specific text/code attachment. Images are already injected into your view at the top of this conversation — you can REFERENCE them directly (e.g. 'the screenshot you shared'); use this tool only for text/code/PDF/document files.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Optional: attachment name to read in full. Omit to list all." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_network_requests",
      description:
        "Read recent network/API request failures captured from the user's live preview (4xx/5xx, CORS errors, fetch failures). Use when the user reports a feature is broken or data isn't loading — this shows real failed requests with status codes and URLs.",
      parameters: {
        type: "object",
        properties: {
          limit: { type: "number", description: "Max entries (default 20, max 50)" },
          status_filter: { type: "string", description: "Optional: 'errors' (4xx/5xx only) or 'all' (default 'errors')" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_secrets",
      description:
        "List the NAMES of secrets already configured for this project (Supabase Edge Function secrets). Returns names only — never values, for security. Use BEFORE asking the user to add an API key, to check if they already have it. Common names: STRIPE_SECRET_KEY, OPENAI_API_KEY, RESEND_API_KEY, LOVABLE_API_KEY.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_image",
      description:
        "Generate an image asset (PNG) using AI from a text prompt. Saves the file in the project (default /public/) so it can be referenced as a static asset. Use for placeholder images, hero visuals, icons, illustrations. The image is generated via Lovable AI Gateway (google/gemini-3-flash-image-preview).",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string", description: "Detailed description of the image (subject, style, colors, mood)" },
          path: { type: "string", description: "Where to save (e.g. '/public/hero.png' or '/src/assets/logo.png')" },
        },
        required: ["prompt", "path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_edge_function_logs",
      description:
        "Fetch recent execution logs for a deployed Supabase Edge Function (errors, console.log output, runtime crashes). Use to debug WHY an edge function call from the frontend failed — pair with read_network_requests which shows the failed HTTP call, then this to see what happened server-side.",
      parameters: {
        type: "object",
        properties: {
          function_name: { type: "string", description: "Edge function name (kebab-case, e.g. 'send-email')" },
          limit: { type: "number", description: "Max log lines (default 30, max 100)" },
        },
        required: ["function_name"],
        additionalProperties: false,
      },
    },
  },
  // ── Database introspection & query tools (Phase 5) ────────────────────
  {
    type: "function",
    function: {
      name: "list_tables",
      description:
        "List all tables in the user's linked Supabase project (public schema) with column names, types, RLS-enabled flag, and row count. Reads from the cached schema snapshot — fast, no SQL roundtrip. Use BEFORE writing migrations or queries to understand existing schema. Returns empty list if Supabase isn't linked yet.",
      parameters: {
        type: "object",
        properties: {
          include_columns: { type: "boolean", description: "Include column details (default true)" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "introspect_schema",
      description:
        "Live schema introspection — runs SELECT queries against information_schema and pg_catalog to fetch tables, columns, indexes, RLS policies, foreign keys, or triggers. More accurate than list_tables (no cache lag). Use `target` to pick what to inspect. Returns structured rows.",
      parameters: {
        type: "object",
        properties: {
          target: {
            type: "string",
            enum: ["tables", "columns", "policies", "indexes", "foreign_keys", "triggers", "functions"],
            description: "What to introspect",
          },
          table_name: { type: "string", description: "Optional: filter to a specific table (public schema)" },
        },
        required: ["target"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_query",
      description:
        "Run a read-only SELECT query against the user's linked Supabase database. SELECT statements only — INSERT/UPDATE/DELETE/DDL are rejected. Use for inspecting data when debugging (e.g. `SELECT * FROM orders WHERE status='pending' LIMIT 10`). Reserved schemas (auth, storage, etc.) are blocked. Returns rows or an error.",
      parameters: {
        type: "object",
        properties: {
          sql: { type: "string", description: "A single SELECT statement. No semicolons except a trailing one." },
          limit: { type: "number", description: "Optional row cap (default 100, max 1000) — appended automatically if missing" },
        },
        required: ["sql"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "suggest_rls_policy",
      description:
        "Generate a vetted RLS policy template for a table based on the access pattern. Returns ready-to-paste SQL (CREATE POLICY ...) following project conventions: `auth.uid() = user_id` for user-scoped data, `has_role(auth.uid(), 'admin')` for admin overrides, security-definer functions for cross-table checks (avoids recursion). Use BEFORE writing a migration that creates a new table.",
      parameters: {
        type: "object",
        properties: {
          table_name: { type: "string", description: "Target table name (public schema)" },
          pattern: {
            type: "string",
            enum: ["user_owned", "user_owned_admin_override", "public_read_admin_write", "admin_only", "authenticated_read"],
            description: "Access pattern: user_owned = each user only sees/edits own rows; user_owned_admin_override = same + admins see all; public_read_admin_write = anyone reads, only admins write; admin_only = admins only; authenticated_read = any logged-in user reads, only admins write.",
          },
          user_id_column: { type: "string", description: "Column that holds the owning user's auth.uid (default 'user_id'). Only relevant for user_owned patterns." },
        },
        required: ["table_name", "pattern"],
        additionalProperties: false,
      },
    },
  },
  // ── Phase 6: Backend awareness — secret management & function ops ─────
  {
    type: "function",
    function: {
      name: "request_secret",
      description:
        "Ask the user to add or update a secret (API key, token) for an integration. NEVER includes the value — emits a UI banner the user clicks to enter it securely. Use BEFORE calling list_secrets confirms the key is missing AND the user clearly wants this integration. After this call returns, the agent loop pauses; the user is prompted out-of-band, and on resume the secret will be present in list_secrets.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Secret env-var name (UPPER_SNAKE_CASE), e.g. 'STRIPE_SECRET_KEY'" },
          purpose: { type: "string", description: "1-line plain-English reason shown to the user, e.g. 'Required to charge customers via Stripe.'" },
          docs_url: { type: "string", description: "Optional URL where the user can find this secret in the provider's dashboard" },
        },
        required: ["name", "purpose"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_secret",
      description:
        "Delete a user-managed secret. Use ONLY when the user explicitly asks to remove an integration (e.g. 'remove Stripe', 'I no longer use Resend'). Refuses to delete platform-managed secrets (LOVABLE_*, SUPABASE_*).",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Secret env-var name to delete" },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_edge_functions",
      description:
        "List all edge functions in the project (deployed or pending) with their file paths. Use to see what backend functions exist before adding/modifying one — avoids accidental name collisions.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "invoke_edge_function",
      description:
        "Invoke a deployed Supabase Edge Function with a JSON body and return the response (status, body). Use AFTER deploy_edge_function to verify it works end-to-end. Auth is forwarded automatically (the user's JWT). Returns parsed JSON when possible, otherwise raw text. Times out after 15s.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Function name (kebab-case)" },
          method: { type: "string", description: "HTTP method (default POST). One of GET, POST, PUT, DELETE, PATCH." },
          body: { type: "object", description: "Optional JSON body for POST/PUT/PATCH" },
          query: { type: "object", description: "Optional query string params, e.g. {id:'123'}" },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
];

// ── Validation helpers ────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════
// VALIDATION — bracket / import / JSX / runtime-safety checks for project
// files. We can't run a real TS compiler in Deno, so this is a curated set
// of high-signal heuristics that catch the failure modes we actually see in
// generated code (forbidden imports, unresolved relative imports, JSX
// mismatch, unsafe `.map`/`.length`, missing default export, etc.).
//
// Every issue carries an optional `severity` ("error" | "warn") and `hint`
// so the agent can prioritise fixes. The `path`/`problem` fields are kept
// for backward compatibility with the auto-verify message format.
// ═══════════════════════════════════════════════════════════════════════════

const FORBIDDEN_IMPORT_PATTERNS: { pattern: RegExp; reason: string; hint: string }[] = [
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
const ALLOWED_BARE_PACKAGES = new Set<string>([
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

function extractImports(src: string): string[] {
  const out: string[] = [];
  const re = /(?:^|\n)\s*(?:import\s[^'"`]*from\s*|import\s*)['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) out.push(m[1]);
  return out;
}

function normalizePath(p: string): string {
  return p.startsWith("/") ? p : "/" + p;
}

function resolveRelativeImport(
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

interface ValidationIssue {
  path: string;
  problem: string;
  severity?: "error" | "warn";
  hint?: string;
  line?: number;
}

// Strip strings, template literals, regex, line comments and block comments
// so structural counts (brackets, JSX) aren't confused by content. This is a
// best-effort scrubber, not a real parser.
function stripStringsAndComments(src: string): string {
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
function bracketDelta(scrubbed: string): { round: number; curly: number; square: number } {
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
function jsxTagDelta(scrubbed: string): number {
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
function requiresDefaultExport(path: string): boolean {
  const p = normalizePath(path);
  return (
    p === "/src/App.tsx" ||
    p === "/src/App.jsx" ||
    /^\/src\/screens\//.test(p) ||
    /^\/src\/pages\//.test(p)
  );
}

// Cheap "looks like a React component file" test for runtime-safety scans.
function isComponentFile(path: string, content: string): boolean {
  const p = normalizePath(path);
  if (!/\.(tsx|jsx)$/.test(p)) return false;
  return /<[A-Za-z]/.test(content); // contains JSX
}

// Patterns the heal layer uses; mirroring them here so issues are caught
// BEFORE the file ever runs in the preview.
const RUNTIME_SAFETY_PATTERNS: { re: RegExp; problem: string; hint: string }[] = [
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
const SAFE_GLOBAL_NAMES = new Set([
  "Math", "JSON", "Object", "Array", "String", "Number", "Boolean", "Date",
  "console", "window", "document", "navigator", "localStorage", "sessionStorage",
  "Promise", "Map", "Set", "Symbol", "Error", "RegExp", "Intl", "URL",
  "React", "props", "this", "self",
]);

function scanRuntimeSafety(src: string): ValidationIssue[] {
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
function fileExports(src: string): { named: Set<string>; hasDefault: boolean } {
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

function parseImportNames(stmt: string): { default?: string; named: string[] } {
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

function validateFile(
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

async function validateProject(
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
const LUCIDE_ICONS = new Set<string>([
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
const REACT_NAMED = new Set<string>([
  "useState","useEffect","useRef","useMemo","useCallback","useReducer","useContext","useId",
  "useLayoutEffect","useTransition","useDeferredValue","useSyncExternalStore",
  "Fragment","createContext","forwardRef","memo","lazy","Suspense","Children","cloneElement",
]);

// Match identifiers used in JSX as components <Foo …> or <Foo/> or <Foo>
function findUsedComponentIdents(src: string): Set<string> {
  const out = new Set<string>();
  const re = /<([A-Z][A-Za-z0-9_]*)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) out.add(m[1]);
  return out;
}

// Match identifiers referenced as bare calls/values: `useState(`, `Fragment`,
// destructured uses, etc. We only need a coarse scan — false positives are
// harmless because we only auto-import names from a closed whitelist.
function findUsedBareIdents(src: string): Set<string> {
  const out = new Set<string>();
  const re = /\b([A-Za-z_][A-Za-z0-9_]*)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) out.add(m[1]);
  return out;
}

// Parse an entire file's import map: module spec → { default?, named:Set }
function parseImportMap(src: string): Map<string, { default?: string; named: Set<string>; raw: string }> {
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
function upsertImport(src: string, spec: string, names: string[], asDefault: string | null = null): string {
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
function resolveAliasToRelative(fromPath: string, alias: string, allPaths: Set<string>): string | null {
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

function relativizePath(fromDir: string, toAbs: string): string {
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
function inferDefaultExportIdent(path: string, src: string): string | null {
  const base = (path.split("/").pop() || "").replace(/\.(tsx?|jsx?)$/, "");
  if (!/^[A-Z][A-Za-z0-9_]*$/.test(base)) return null;
  const re = new RegExp(`(?:function|const|class)\\s+${base}\\b`);
  if (re.test(src)) return base;
  return null;
}

interface AutoFix {
  path: string;
  fix: string;
}

function autoFixFile(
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
async function autoFixBatch(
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

type GateFinding = {
  path: string;
  line?: number;
  rule: string;
  severity: "error" | "warn" | "info";
  problem: string;
  hint?: string;
};

type GateResult = {
  name: string;
  ok: boolean;
  findings: GateFinding[];
  checked: number;
  skipped?: string;
};

// ── Lint rules (ESLint-style heuristics, regex-based, AST-free) ───────────
function lintFile(path: string, content: string): GateFinding[] {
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
function a11yScanFile(path: string, content: string): GateFinding[] {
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
async function runSecurityAudit(ctx: ToolContext): Promise<GateResult> {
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
async function runTestsGate(ctx: ToolContext): Promise<GateResult> {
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

async function runLintGate(ctx: ToolContext, filterPaths?: string[]): Promise<GateResult> {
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

async function runA11yGate(ctx: ToolContext, filterPaths?: string[]): Promise<GateResult> {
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

async function runAllQualityGates(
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
function classifyRuntimeError(message: string): string | null {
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

// ═══════════════════════════════════════════════════════════════════════════
// TOOL EXECUTORS — server-side handlers for each tool
// ═══════════════════════════════════════════════════════════════════════════

interface ToolContext {
  supabase: ReturnType<typeof createClient>;
  userId: string;
  projectId: string;
  pendingAsk: { id: string; question: string; options: string[]; allow_other: boolean } | null;
  filesChanged: { path: string; action: "created" | "updated" }[];
  memoryDirty: boolean;
  // Per-run read cache: tracks how many times each path has been read this turn.
  // Prevents infinite read-loop bugs where the model keeps re-reading the same file.
  // Caches both success AND not-found/error results so bad paths don't cause DB spam.
  readCache: Map<string, { result: any; reads: number }>;
  // Matched domain id from the iter-0 keyword classifier (used by get_snippet
  // to suggest valid snippet names when the model passes an unknown one).
  matchedDomainId: string | null;
  // User's JWT — needed when the agent calls other Lovable edge functions
  // (e.g. supabase-run-sql) on the user's behalf so RLS + ownership checks pass.
  userJwt?: string;
  // Phase 9: multi-modal attachments forwarded by the client. Images are
  // injected into the first user message (vision); text/code files are
  // appended as labeled fences. The agent can also call `read_attachment`
  // to inspect them on demand.
  attachments?: Array<{ id: string; name: string; kind: "file" | "image"; size: number; mime: string; content: string }>;
  // Phase 11: outbound event channel — lets in-tool code emit progress
  // updates (and other transient events) to the client without pausing the
  // loop. Set by the request handler before invoking execTool.
  send?: (event: any) => void;
  // Phase 11: progress tracking. The agent declares total steps once via
  // report_progress({ total }), then emits per-step updates. The client
  // shows a determinate progress bar with ETA.
  progress?: { total: number; current: number; startedAt: number; label?: string } | null;
}

async function execTool(
  name: string,
  args: any,
  ctx: ToolContext,
  callId: string,
): Promise<{ result: any; askUser?: boolean }> {
  try {
    switch (name) {
      case "read_file": {
        if (typeof args.path !== "string") return { result: { error: "path must be a string" } };
        const requestedPath = args.path;
        const path = normalizePath(requestedPath);
        const cached = ctx.readCache.get(path);
        if (cached) {
          cached.reads++;
          // 2nd read → soft warning. 3rd+ read → hard block (return cached, no DB hit).
          if (cached.reads >= 3) {
            return {
              result: {
                ...cached.result,
                _warning:
                  `You have read this file ${cached.reads} times this turn. Content is unchanged since your first read. STOP re-reading — use the content you already have and proceed with edits.`,
              },
            };
          }
          return {
            result: {
              ...cached.result,
              _note: "Cached from earlier read this turn (no changes since). Avoid re-reading.",
            },
          };
        }
        const pathVariants = [...new Set([requestedPath, path, path.replace(/^\//, "")])];
        const { data, error } = await ctx.supabase
          .from("project_files")
          .select("path, content")
          .eq("project_id", ctx.projectId)
          .in("path", pathVariants)
          .limit(1);
        if (error) return { result: { error: error.message } };
        const rows = (data ?? []) as { path: string; content: string }[];
        const row = rows[0] ?? null;
        if (!row) {
          const basename = path.split("/").pop() || path;
          const { data: allPaths } = await ctx.supabase
            .from("project_files")
            .select("path")
            .eq("project_id", ctx.projectId);
          const candidates = ((allPaths ?? []) as { path: string }[])
            .map((r) => r.path)
            .filter((p) => p.endsWith(path) || p.endsWith(`/${basename}`))
            .slice(0, 8);
          const result = {
            error: `File not found: ${requestedPath}`,
            requested_path: requestedPath,
            candidates,
            hint: candidates.length > 0
              ? `Use the exact existing path: ${candidates[0]}`
              : "Call list_files or grep_files once to discover the correct path; do not keep retrying this same missing path.",
          };
          ctx.readCache.set(path, { result, reads: 1 });
          return { result };
        }
        const result = { path: row.path, content: row.content };
        ctx.readCache.set(path, { result, reads: 1 });
        return { result };
      }

      case "write_file": {
        if (typeof args.path !== "string" || typeof args.content !== "string") {
          return { result: { error: "path and content must be strings" } };
        }
        const { data: existing } = await ctx.supabase
          .from("project_files")
          .select("id")
          .eq("project_id", ctx.projectId)
          .eq("path", args.path)
          .maybeSingle();
        const action = existing ? "updated" : "created";
        const { error } = await ctx.supabase.from("project_files").upsert(
          {
            project_id: ctx.projectId,
            user_id: ctx.userId,
            path: args.path,
            content: args.content,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "project_id,path" },
        );
        if (error) return { result: { error: error.message } };
        ctx.filesChanged.push({ path: args.path, action });
        // Refresh read cache so subsequent reads see new content (and reset counter).
        ctx.readCache.set(normalizePath(args.path), { result: { path: args.path, content: args.content }, reads: 0 });
        return {
          result: { success: true, path: args.path, action, bytes: args.content.length },
        };
      }

      case "bulk_write_files": {
        const files = Array.isArray(args.files) ? args.files.slice(0, 12) : [];
        if (files.length === 0) return { result: { error: "files must be a non-empty array" } };

        const valid = files.filter((f: any) => typeof f?.path === "string" && typeof f?.content === "string");
        if (valid.length !== files.length) return { result: { error: "every file needs string path and content" } };

        const paths = valid.map((f: any) => f.path);
        const { data: existing, error: readErr } = await ctx.supabase
          .from("project_files")
          .select("path")
          .eq("project_id", ctx.projectId)
          .in("path", paths);
        if (readErr) return { result: { error: readErr.message } };

        const existingPaths = new Set(((existing ?? []) as { path: string }[]).map((r) => r.path));
        const now = new Date().toISOString();
        const rows = valid.map((f: any) => ({ project_id: ctx.projectId, user_id: ctx.userId, path: f.path, content: f.content, updated_at: now }));
        const { error } = await ctx.supabase.from("project_files").upsert(rows, { onConflict: "project_id,path" });
        if (error) return { result: { error: error.message } };

        const changed = valid.map((f: any) => ({ path: f.path, action: existingPaths.has(f.path) ? "updated" : "created", bytes: f.content.length }));
        for (const c of changed) ctx.filesChanged.push({ path: c.path, action: c.action as "created" | "updated" });
        for (const f of valid) ctx.readCache.set(normalizePath(f.path), { result: { path: f.path, content: f.content }, reads: 0 });
        return { result: { success: true, files: changed, count: changed.length } };
      }

      case "list_files": {
        const { data, error } = await ctx.supabase
          .from("project_files")
          .select("path")
          .eq("project_id", ctx.projectId)
          .order("path");
        if (error) return { result: { error: error.message } };
        return { result: { files: (data ?? []).map((r: any) => r.path) } };
      }

      case "search_files": {
        if (typeof args.query !== "string" || args.query.length === 0) {
          return { result: { error: "query must be a non-empty string" } };
        }
        const { data, error } = await ctx.supabase
          .from("project_files")
          .select("path, content")
          .eq("project_id", ctx.projectId);
        if (error) return { result: { error: error.message } };
        const matches: { path: string; line: number; preview: string }[] = [];
        for (const row of data ?? []) {
          const lines = (row.content as string).split("\n");
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes(args.query)) {
              matches.push({
                path: row.path,
                line: i + 1,
                preview: lines[i].trim().slice(0, 200),
              });
              if (matches.length >= 50) break;
            }
          }
          if (matches.length >= 50) break;
        }
        return { result: { query: args.query, matches } };
      }

      case "grep_files": {
        if (typeof args.pattern !== "string" || args.pattern.length === 0) {
          return { result: { error: "pattern required" } };
        }
        let re: RegExp;
        try {
          re = new RegExp(args.pattern, args.flags || "g");
        } catch (e: any) {
          return { result: { error: `invalid regex: ${e?.message}` } };
        }
        const { data, error } = await ctx.supabase
          .from("project_files")
          .select("path, content")
          .eq("project_id", ctx.projectId);
        if (error) return { result: { error: error.message } };
        const filter = typeof args.path_filter === "string" ? args.path_filter : "";
        const matches: { path: string; line: number; preview: string }[] = [];
        for (const row of data ?? []) {
          if (filter && !(row.path as string).includes(filter)) continue;
          const lines = (row.content as string).split("\n");
          for (let i = 0; i < lines.length; i++) {
            re.lastIndex = 0;
            if (re.test(lines[i])) {
              matches.push({
                path: row.path as string,
                line: i + 1,
                preview: lines[i].trim().slice(0, 200),
              });
              if (matches.length >= 60) break;
            }
          }
          if (matches.length >= 60) break;
        }
        return { result: { pattern: args.pattern, matches } };
      }

      case "read_memory": {
        if (typeof args.key !== "string") return { result: { error: "key required" } };
        const { data } = await ctx.supabase
          .from("project_memory")
          .select("content")
          .eq("project_id", ctx.projectId)
          .eq("category", `agent:${args.key}`)
          .eq("source", "agent")
          .maybeSingle();
        return { result: { key: args.key, value: data?.content ?? null } };
      }

      case "write_memory": {
        if (typeof args.key !== "string" || typeof args.value !== "string") {
          return { result: { error: "key and value must be strings" } };
        }
        const category = `agent:${args.key}`;
        // Upsert by (project_id, category) — find existing then update/insert.
        const { data: existing } = await ctx.supabase
          .from("project_memory")
          .select("id")
          .eq("project_id", ctx.projectId)
          .eq("category", category)
          .eq("source", "agent")
          .maybeSingle();
        if (existing?.id) {
          const { error } = await ctx.supabase
            .from("project_memory")
            .update({ content: args.value, updated_at: new Date().toISOString() })
            .eq("id", existing.id);
          if (error) return { result: { error: error.message } };
        } else {
          const { error } = await ctx.supabase.from("project_memory").insert({
            project_id: ctx.projectId,
            user_id: ctx.userId,
            category,
            content: args.value,
            source: "agent",
            weight: 1,
          });
          if (error) return { result: { error: error.message } };
        }
        ctx.memoryDirty = true;
        return { result: { success: true, key: args.key } };
      }

      case "list_memory": {
        const { data, error } = await ctx.supabase
          .from("project_memory")
          .select("category, content, updated_at")
          .eq("project_id", ctx.projectId)
          .eq("source", "agent")
          .order("updated_at", { ascending: false })
          .limit(40);
        if (error) return { result: { error: error.message } };
        const entries = (data ?? []).map((r: any) => ({
          key: String(r.category).replace(/^agent:/, ""),
          preview: String(r.content).slice(0, 200),
        }));
        return { result: { entries } };
      }

      case "ask_user": {
        if (typeof args.question !== "string" || !Array.isArray(args.options)) {
          return { result: { error: "question and options[] required" } };
        }
        const opts = args.options.filter((o: any) => typeof o === "string");
        if (opts.length < 2) {
          return { result: { error: "at least 2 options required" } };
        }
        ctx.pendingAsk = {
          id: callId,
          question: args.question,
          options: opts.slice(0, 4),
          allow_other: args.allow_other !== false,
        };
        // The agent loop will pause and yield this to the client.
        return { result: { pending: true }, askUser: true };
      }

      // ── Phase 11: Richer user interaction ───────────────────────────
      case "request_file_upload": {
        if (typeof args.purpose !== "string" || !args.purpose.trim()) {
          return { result: { error: "purpose required" } };
        }
        const accept = typeof args.accept === "string" ? args.accept : "*/*";
        const multiple = args.multiple === true;
        ctx.pendingAsk = {
          id: callId,
          question: `__FILE_REQUEST__:${JSON.stringify({
            purpose: args.purpose,
            accept,
            multiple,
          })}`,
          options: ["Upload file", "Skip"],
          allow_other: false,
        };
        return { result: { pending: true, purpose: args.purpose }, askUser: true };
      }

      case "request_confirmation": {
        if (typeof args.action !== "string" || typeof args.impact !== "string") {
          return { result: { error: "action and impact required" } };
        }
        const severity = ["low", "medium", "high"].includes(args.severity) ? args.severity : "medium";
        const confirmLabel = typeof args.confirm_label === "string" ? args.confirm_label : "Confirm";
        ctx.pendingAsk = {
          id: callId,
          question: `__CONFIRM__:${JSON.stringify({
            action: args.action,
            impact: args.impact,
            severity,
            confirm_label: confirmLabel,
          })}`,
          options: [confirmLabel, "Cancel"],
          allow_other: false,
        };
        return { result: { pending: true, action: args.action, severity }, askUser: true };
      }

      case "report_progress": {
        const total = Number.isFinite(args.total) ? Math.max(1, Math.floor(args.total)) : ctx.progress?.total;
        if (!total) {
          return { result: { error: "total required on first call" } };
        }
        const current = Number.isFinite(args.current)
          ? Math.max(0, Math.min(total, Math.floor(args.current)))
          : (ctx.progress?.current ?? 0);
        const label = typeof args.label === "string" ? args.label : ctx.progress?.label;
        const startedAt = ctx.progress?.startedAt ?? Date.now();
        ctx.progress = { total, current, startedAt, label };

        // ETA: linear extrapolation from elapsed time (only meaningful after step 1).
        let etaSeconds: number | null = null;
        if (current > 0 && current < total) {
          const elapsedMs = Date.now() - startedAt;
          const perStep = elapsedMs / current;
          etaSeconds = Math.round((perStep * (total - current)) / 1000);
        }
        const pct = Math.round((current / total) * 100);

        // Emit non-blocking progress event (the client renders a determinate bar).
        ctx.send?.({
          type: "progress",
          current,
          total,
          percent: pct,
          label,
          eta_seconds: etaSeconds,
        });

        return {
          result: { current, total, percent: pct, eta_seconds: etaSeconds, label },
        };
      }

      case "run_typecheck": {
        const v = await validateProject(ctx);
        const errors = v.issues.filter((i) => i.severity !== "warn");
        const warnings = v.issues.filter((i) => i.severity === "warn");
        return {
          result: {
            ok: v.ok,
            checked: v.checked,
            issue_count: v.issues.length,
            error_count: errors.length,
            warning_count: warnings.length,
            // errors first, full hint included
            issues: v.issues.slice(0, 30).map((i) => ({
              path: i.path,
              severity: i.severity ?? "error",
              problem: i.problem,
              hint: i.hint,
            })),
          },
        };
      }

      case "validate_files": {
        if (!Array.isArray(args.paths) || args.paths.length === 0) {
          return { result: { error: "paths[] required" } };
        }
        const paths = args.paths.filter((p: any) => typeof p === "string");
        const v = await validateProject(ctx, paths);
        const errors = v.issues.filter((i) => i.severity !== "warn");
        const warnings = v.issues.filter((i) => i.severity === "warn");
        return {
          result: {
            ok: v.ok,
            checked: v.checked,
            issue_count: v.issues.length,
            error_count: errors.length,
            warning_count: warnings.length,
            issues: v.issues.slice(0, 30).map((i) => ({
              path: i.path,
              severity: i.severity ?? "error",
              problem: i.problem,
              hint: i.hint,
            })),
          },
        };
      }

      case "get_snippet": {
        if (typeof args.name !== "string" || !args.name.trim()) {
          return { result: { error: "name (string) required" } };
        }
        const snip = getSnippetByName(args.name);
        if (!snip) {
          // Suggest valid names from the matched domain (if any) for guidance.
          const suggestions = ctx.matchedDomainId
            ? listSnippetNamesForDomain(ctx.matchedDomainId)
            : [];
          return {
            result: {
              error: `Snippet "${args.name}" not found.`,
              available: suggestions,
            },
          };
        }
        return {
          result: {
            name: snip.name,
            why: snip.why,
            uses: snip.uses ?? [],
            code: snip.code,
            note:
              "Adapt — don't copy verbatim. Rename identifiers, swap colors to your palette, wire to real props from your data layer.",
          },
        };
      }

      case "edit_file": {
        if (
          typeof args.path !== "string" ||
          typeof args.search !== "string" ||
          typeof args.replace !== "string"
        ) {
          return { result: { error: "path, search, replace must be strings" } };
        }
        if (args.search.length === 0) {
          return { result: { error: "search must not be empty" } };
        }
        const { data: row, error: readErr } = await ctx.supabase
          .from("project_files")
          .select("content")
          .eq("project_id", ctx.projectId)
          .eq("path", args.path)
          .maybeSingle();
        if (readErr) return { result: { error: readErr.message } };
        if (!row) return { result: { error: `File not found: ${args.path}` } };
        const original = row.content as string;
        const idx = original.indexOf(args.search);
        if (idx === -1) {
          return { result: { error: "search text not found in file — read_file and retry with exact context" } };
        }
        if (original.indexOf(args.search, idx + 1) !== -1) {
          return { result: { error: "search text appears multiple times — add more surrounding context to make it unique" } };
        }
        const updated = original.slice(0, idx) + args.replace + original.slice(idx + args.search.length);
        const { error: writeErr } = await ctx.supabase.from("project_files").upsert(
          {
            project_id: ctx.projectId,
            user_id: ctx.userId,
            path: args.path,
            content: updated,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "project_id,path" },
        );
        if (writeErr) return { result: { error: writeErr.message } };
        ctx.filesChanged.push({ path: args.path, action: "updated" });
        ctx.readCache.set(normalizePath(args.path), { result: { path: args.path, content: updated }, reads: 0 });
        return {
          result: {
            success: true,
            path: args.path,
            action: "updated",
            bytes_delta: args.replace.length - args.search.length,
          },
        };
      }

      case "delete_file": {
        if (typeof args.path !== "string") return { result: { error: "path required" } };
        const { error } = await ctx.supabase
          .from("project_files")
          .delete()
          .eq("project_id", ctx.projectId)
          .eq("path", args.path);
        if (error) return { result: { error: error.message } };
        ctx.filesChanged.push({ path: args.path, action: "updated" });
        ctx.readCache.delete(normalizePath(args.path));
        return { result: { success: true, path: args.path, deleted: true } };
      }

      case "read_console_logs": {
        const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
        let q = ctx.supabase
          .from("project_error_history")
          .select("file_path, error_message, error_stack, fix_kind, created_at")
          .eq("project_id", ctx.projectId)
          .order("created_at", { ascending: false })
          .limit(limit);
        const { data, error } = await q;
        if (error) return { result: { error: error.message } };
        let rows = (data ?? []) as any[];
        if (typeof args.search === "string" && args.search.length > 0) {
          const needle = args.search.toLowerCase();
          rows = rows.filter((r) =>
            (r.error_message || "").toLowerCase().includes(needle),
          );
        }
        return {
          result: {
            count: rows.length,
            entries: rows.map((r) => ({
              file: r.file_path,
              kind: r.fix_kind,
              message: r.error_message,
              stack: r.error_stack ? String(r.error_stack).slice(0, 500) : null,
              at: r.created_at,
            })),
          },
        };
      }

      case "add_dependency": {
        if (typeof args.name !== "string" || args.name.length === 0) {
          return { result: { error: "name required" } };
        }
        const forbidden = ["next", "react-router", "react-router-dom", "react-native", "axios"];
        if (forbidden.some((f) => args.name === f || args.name.startsWith(f + "/"))) {
          return { result: { error: `Forbidden package: ${args.name}` } };
        }
        const version = typeof args.version === "string" && args.version.length > 0
          ? args.version
          : "latest";
        const dev = args.dev === true;
        const { data: pkgRow } = await ctx.supabase
          .from("project_files")
          .select("content")
          .eq("project_id", ctx.projectId)
          .eq("path", "/package.json")
          .maybeSingle();
        let pkg: any;
        if (pkgRow) {
          try {
            pkg = JSON.parse(pkgRow.content as string);
          } catch {
            return { result: { error: "package.json is not valid JSON" } };
          }
        } else {
          pkg = { name: "app", version: "0.0.0", dependencies: {}, devDependencies: {} };
        }
        const bucket = dev ? "devDependencies" : "dependencies";
        pkg[bucket] = pkg[bucket] || {};
        pkg[bucket][args.name] = version.startsWith("^") || version.startsWith("~") || version === "latest"
          ? version
          : `^${version}`;
        const newContent = JSON.stringify(pkg, null, 2) + "\n";
        const { error } = await ctx.supabase.from("project_files").upsert(
          {
            project_id: ctx.projectId,
            user_id: ctx.userId,
            path: "/package.json",
            content: newContent,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "project_id,path" },
        );
        if (error) return { result: { error: error.message } };
        ctx.filesChanged.push({ path: "/package.json", action: "updated" });
        return { result: { success: true, package: args.name, version, bucket } };
      }

      case "db_migration": {
        if (typeof args.name !== "string" || typeof args.sql !== "string") {
          return { result: { error: "name and sql required" } };
        }
        if (!/^[a-z0-9_]+$/i.test(args.name)) {
          return { result: { error: "name must be snake_case alphanumeric" } };
        }
        const ts = new Date().toISOString().replace(/[-:T.]/g, "").slice(0, 14);
        const path = `/supabase/migrations/${ts}_${args.name}.sql`;
        const header = args.description
          ? `-- ${args.description}\n\n`
          : "";
        const { error } = await ctx.supabase.from("project_files").upsert(
          {
            project_id: ctx.projectId,
            user_id: ctx.userId,
            path,
            content: header + args.sql + "\n",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "project_id,path" },
        );
        if (error) return { result: { error: error.message } };
        ctx.filesChanged.push({ path, action: "created" });
        return {
          result: {
            success: true,
            path,
            note: "Migration saved. The build pipeline will apply it on next deploy.",
          },
        };
      }

      case "deploy_edge_function": {
        if (typeof args.name !== "string" || typeof args.code !== "string") {
          return { result: { error: "name and code required" } };
        }
        if (!/^[a-z0-9-]+$/.test(args.name)) {
          return { result: { error: "name must be kebab-case (a-z, 0-9, -)" } };
        }
        const path = `/supabase/functions/${args.name}/index.ts`;
        const { data: existing } = await ctx.supabase
          .from("project_files")
          .select("id")
          .eq("project_id", ctx.projectId)
          .eq("path", path)
          .maybeSingle();
        const action = existing ? "updated" : "created";
        const { error } = await ctx.supabase.from("project_files").upsert(
          {
            project_id: ctx.projectId,
            user_id: ctx.userId,
            path,
            content: args.code,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "project_id,path" },
        );
        if (error) return { result: { error: error.message } };
        ctx.filesChanged.push({ path, action });
        // Also patch supabase/config.toml if verify_jwt explicitly false.
        let configNote = "";
        if (args.verify_jwt === false) {
          const { data: cfgRow } = await ctx.supabase
            .from("project_files")
            .select("content")
            .eq("project_id", ctx.projectId)
            .eq("path", "/supabase/config.toml")
            .maybeSingle();
          const block = `\n[functions.${args.name}]\nverify_jwt = false\n`;
          const newCfg = (cfgRow?.content as string ?? "") + block;
          await ctx.supabase.from("project_files").upsert(
            {
              project_id: ctx.projectId,
              user_id: ctx.userId,
              path: "/supabase/config.toml",
              content: newCfg,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "project_id,path" },
          );
          ctx.filesChanged.push({ path: "/supabase/config.toml", action: "updated" });
          configNote = " config.toml updated (verify_jwt=false).";
        }
        return {
          result: {
            success: true,
            path,
            action,
            note: `Edge function ${action}. The build pipeline will deploy it.${configNote}`,
          },
        };
      }

      // ── Phase 2 tools ─────────────────────────────────────────────────
      case "web_search": {
        if (typeof args.query !== "string" || args.query.length === 0) {
          return { result: { error: "query required" } };
        }
        const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 10);

        // ── 1. Tavily (preferred — proper search API, no bot blocks) ──
        const tavilyKey = Deno.env.get("TAVILY_API_KEY");
        if (tavilyKey) {
          try {
            const r = await fetch("https://api.tavily.com/search", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                api_key: tavilyKey,
                query: args.query,
                max_results: limit,
                search_depth: "basic",
                include_answer: false,
              }),
              signal: AbortSignal.timeout(15000),
            });
            if (r.ok) {
              const data = await r.json();
              const results = (data.results || []).slice(0, limit).map((it: any) => ({
                title: String(it.title || "").slice(0, 200),
                url: it.url,
                snippet: String(it.content || "").slice(0, 300),
              }));
              return {
                result: { query: args.query, count: results.length, results, provider: "tavily" },
              };
            }
            console.warn("[web_search] tavily failed", r.status, "— falling back to DDG");
          } catch (e: any) {
            console.warn("[web_search] tavily error", e?.message, "— falling back to DDG");
          }
        }

        // ── 2. DuckDuckGo HTML fallback (often bot-blocked) ──
        try {
          const r = await fetch(
            `https://duckduckgo.com/html/?q=${encodeURIComponent(args.query)}`,
            { headers: { "User-Agent": "Mozilla/5.0 (compatible; LovableAgent/1.0)" } },
          );
          if (!r.ok) {
            return {
              result: {
                error: `search failed: ${r.status}. Set TAVILY_API_KEY secret for reliable web search.`,
              },
            };
          }
          const html = await r.text();
          const results: { title: string; url: string; snippet: string }[] = [];
          const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
          let m: RegExpExecArray | null;
          while ((m = re.exec(html)) !== null && results.length < limit) {
            const stripTags = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
            let url = m[1];
            const u = url.match(/uddg=([^&]+)/);
            if (u) try { url = decodeURIComponent(u[1]); } catch {}
            results.push({
              title: stripTags(m[2]).slice(0, 200),
              url,
              snippet: stripTags(m[3]).slice(0, 300),
            });
          }
          if (results.length === 0) {
            return {
              result: {
                query: args.query,
                count: 0,
                results: [],
                warning: "DuckDuckGo returned no parseable results (likely bot-blocked). Add TAVILY_API_KEY secret for reliable search.",
              },
            };
          }
          return { result: { query: args.query, count: results.length, results, provider: "duckduckgo" } };
        } catch (e: any) {
          return { result: { error: `search error: ${e?.message ?? e}` } };
        }
      }

      case "fetch_url": {
        if (typeof args.url !== "string" || !/^https?:\/\//.test(args.url)) {
          return { result: { error: "valid http(s) url required" } };
        }
        try {
          const r = await fetch(args.url, {
            headers: { "User-Agent": "Mozilla/5.0 (compatible; LovableAgent/1.0)" },
            signal: AbortSignal.timeout(15000),
          });
          if (!r.ok) return { result: { error: `fetch failed: ${r.status}`, url: args.url } };
          const ct = r.headers.get("content-type") || "";
          let body = await r.text();
          if (/html/i.test(ct)) {
            // Strip scripts/styles, then tags
            body = body
              .replace(/<script[\s\S]*?<\/script>/gi, " ")
              .replace(/<style[\s\S]*?<\/style>/gi, " ")
              .replace(/<[^>]+>/g, " ")
              .replace(/\s+/g, " ")
              .trim();
          }
          const truncated = body.length > 8000;
          return {
            result: {
              url: args.url,
              content_type: ct,
              length: body.length,
              truncated,
              content: body.slice(0, 8000),
            },
          };
        } catch (e: any) {
          return { result: { error: `fetch error: ${e?.message ?? e}` } };
        }
      }

      case "lookup_npm_package": {
        if (typeof args.name !== "string" || !args.name.trim()) {
          return { result: { error: "name (string) required" } };
        }
        try {
          const r = await fetch(`https://registry.npmjs.org/${encodeURIComponent(args.name)}`, {
            signal: AbortSignal.timeout(10000),
          });
          if (!r.ok) return { result: { error: `npm registry: ${r.status}`, name: args.name } };
          const j: any = await r.json();
          const latest = j["dist-tags"]?.latest;
          const meta = latest ? j.versions?.[latest] : null;
          return {
            result: {
              name: j.name,
              latest_version: latest,
              description: j.description ?? meta?.description ?? null,
              homepage: j.homepage ?? null,
              repository: typeof j.repository === "object" ? j.repository?.url : j.repository,
              license: j.license ?? meta?.license ?? null,
              keywords: (j.keywords ?? []).slice(0, 12),
              readme_url: `https://www.npmjs.com/package/${j.name}`,
              types: meta?.types || meta?.typings || null,
              dependencies: meta?.dependencies ? Object.keys(meta.dependencies).slice(0, 20) : [],
            },
          };
        } catch (e: any) {
          return { result: { error: `lookup failed: ${e?.message ?? e}` } };
        }
      }

      case "read_attachment": {
        const list = ctx.attachments ?? [];
        if (!args.name) {
          return {
            result: {
              count: list.length,
              attachments: list.map((a) => ({ name: a.name, kind: a.kind, size: a.size, mime: a.mime })),
              note: list.some((a) => a.kind === "image")
                ? "Image attachments are already visible in your context — describe/use them directly without calling this tool."
                : undefined,
            },
          };
        }
        const found = list.find((a) => a.name === args.name);
        if (!found) {
          return { result: { error: `Attachment "${args.name}" not found.`, available: list.map((a) => a.name) } };
        }
        if (found.kind === "image") {
          return { result: { name: found.name, kind: "image", note: "Image already visible in context — reference it directly." } };
        }
        return {
          result: {
            name: found.name,
            kind: found.kind,
            size: found.size,
            mime: found.mime,
            content: found.content,
          },
        };
      }

      case "read_network_requests": {
        const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
        const errorsOnly = (args.status_filter ?? "errors") !== "all";
        // Try a network-events table; if it doesn't exist, fall back to project_error_history with kind=network.
        let q = ctx.supabase
          .from("project_error_history")
          .select("file_path, error_message, error_stack, fix_kind, created_at")
          .eq("project_id", ctx.projectId)
          .order("created_at", { ascending: false })
          .limit(limit * 3);
        const { data, error } = await q;
        if (error) return { result: { error: error.message } };
        let rows = (data ?? []) as any[];
        // Filter for network-ish entries
        rows = rows.filter((r) => {
          const msg = String(r.error_message || "");
          return /\b(fetch|network|cors|http|status\s*[45]\d\d|failed to fetch|xhr|api)\b/i.test(msg) ||
                 String(r.fix_kind || "").includes("network");
        });
        if (errorsOnly) {
          rows = rows.filter((r) => /\b(fail|error|[45]\d\d)\b/i.test(String(r.error_message || "")));
        }
        rows = rows.slice(0, limit);
        return {
          result: {
            count: rows.length,
            entries: rows.map((r) => ({
              message: r.error_message,
              stack: r.error_stack ? String(r.error_stack).slice(0, 300) : null,
              at: r.created_at,
            })),
          },
        };
      }

      case "list_secrets": {
        // We can't actually query Supabase Vault from the agent (privileged).
        // Best-effort: enumerate well-known secret names that are present in
        // Deno.env (project edge runtime). We return only NAMES, never values.
        const known = [
          "LOVABLE_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY",
          "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PUBLISHABLE_KEY",
          "RESEND_API_KEY", "SENDGRID_API_KEY",
          "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN",
          "GITHUB_TOKEN", "OPENROUTER_API_KEY",
          "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
        ];
        const present: string[] = [];
        for (const k of known) {
          try { if (Deno.env.get(k)) present.push(k); } catch { /* perms */ }
        }
        return {
          result: {
            note: "Names only — values are never exposed to the agent.",
            count: present.length,
            secrets: present,
          },
        };
      }

      case "generate_image": {
        if (typeof args.prompt !== "string" || typeof args.path !== "string") {
          return { result: { error: "prompt and path required" } };
        }
        const apiKey = Deno.env.get("LOVABLE_API_KEY");
        if (!apiKey) return { result: { error: "LOVABLE_API_KEY not set" } };
        try {
          const r = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model: "google/gemini-3-flash-image-preview",
              messages: [{ role: "user", content: args.prompt }],
              modalities: ["image", "text"],
            }),
          });
          if (!r.ok) {
            const t = await r.text();
            return { result: { error: `image gen failed: ${r.status} ${t.slice(0, 200)}` } };
          }
          const j = await r.json();
          const imgUrl: string | undefined = j?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
          if (!imgUrl) return { result: { error: "no image returned by model" } };
          // Strip data URI prefix → store the raw base64 as text. Build pipeline
          // can decode. (We don't have storage in this edge fn.)
          const m = imgUrl.match(/^data:([^;]+);base64,(.+)$/);
          if (!m) return { result: { error: "unexpected image format" } };
          const dataUri = imgUrl; // store the full data URI as file content
          const path = args.path.startsWith("/") ? args.path : `/${args.path}`;
          const { error } = await ctx.supabase.from("project_files").upsert(
            {
              project_id: ctx.projectId,
              user_id: ctx.userId,
              path,
              content: dataUri,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "project_id,path" },
          );
          if (error) return { result: { error: error.message } };
          ctx.filesChanged.push({ path, action: "created" });
          return {
            result: {
              success: true,
              path,
              mime: m[1],
              size_b64: m[2].length,
              note: "Saved as data-URI in project_files. Reference via import or <img src='/path'>.",
            },
          };
        } catch (e: any) {
          return { result: { error: `image error: ${e?.message ?? e}` } };
        }
      }

      case "read_edge_function_logs": {
        if (typeof args.function_name !== "string") {
          return { result: { error: "function_name required" } };
        }
        const fnName = args.function_name.replace(/[^a-z0-9-]/gi, "");
        const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 100);
        // Strategy: try Supabase Management API (real Edge Function logs) via the
        // user's linked OAuth token. If that fails (no link), fall back to the
        // local edge_function_logs table if it exists.
        try {
          const { data: link } = await ctx.supabase
            .from("project_supabase_links")
            .select("supabase_project_ref")
            .eq("project_id", ctx.projectId)
            .maybeSingle();
          if (link?.supabase_project_ref) {
            try {
              const { getValidAccessToken, SBOAUTH_API_BASE } = await import("../_shared/sboauth.ts");
              const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
              const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
              const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.45.0");
              const admin = createClient(SUPABASE_URL, SERVICE);
              const accessToken = await getValidAccessToken(admin, ctx.userId);
              // Logflare query via Management API analytics endpoint.
              const sql = `select id, timestamp, event_message, metadata from function_logs where event_message is not null order by timestamp desc limit ${limit}`;
              const r = await fetch(
                `${SBOAUTH_API_BASE}/projects/${link.supabase_project_ref}/analytics/endpoints/logs.all?sql=${encodeURIComponent(sql)}`,
                { headers: { Authorization: `Bearer ${accessToken}` } },
              );
              if (r.ok) {
                const json: any = await r.json().catch(() => ({}));
                const allRows = Array.isArray(json?.result) ? json.result : [];
                // Filter client-side by function name (function_id metadata).
                const filtered = allRows.filter((row: any) => {
                  const meta = Array.isArray(row?.metadata) ? row.metadata[0] : row?.metadata;
                  return !fnName || (meta?.function_id || meta?.execution_id || row?.event_message || "").toString().includes(fnName);
                }).slice(0, limit);
                return {
                  result: {
                    function: fnName,
                    source: "supabase_management_api",
                    count: filtered.length,
                    logs: filtered.map((row: any) => ({
                      timestamp: row.timestamp,
                      message: row.event_message,
                    })),
                  },
                };
              }
            } catch (_e) { /* fall through to local table */ }
          }
          // Fallback: local edge_function_logs table.
          const { data, error } = await ctx.supabase
            .from("edge_function_logs" as any)
            .select("level, message, timestamp")
            .eq("function_name", fnName)
            .order("timestamp", { ascending: false })
            .limit(limit);
          if (error) {
            return {
              result: {
                note: "No live logs available. Link Supabase via the connect button, or check the dashboard manually.",
                function: fnName,
                source: "none",
              },
            };
          }
          return {
            result: {
              function: fnName,
              source: "local_cache",
              count: (data ?? []).length,
              logs: data ?? [],
            },
          };
        } catch (e: any) {
          return { result: { error: `logs error: ${e?.message ?? e}` } };
        }
      }

      // ── Phase 6: Backend awareness — secret & function ops ────────────
      case "request_secret": {
        if (typeof args.name !== "string" || typeof args.purpose !== "string") {
          return { result: { error: "name and purpose required" } };
        }
        const name = args.name.toUpperCase().replace(/[^A-Z0-9_]/g, "");
        if (!name) return { result: { error: "invalid secret name" } };
        if (/^(LOVABLE_|SUPABASE_)/.test(name)) {
          return {
            result: {
              error: `${name} is platform-managed and cannot be set by the agent. Skip request_secret for it.`,
            },
          };
        }
        // Already present? Tell the agent — no need to bug the user.
        try {
          if (Deno.env.get(name)) {
            return { result: { already_set: true, name, note: "Secret already configured. Use it directly." } };
          }
        } catch { /* env perms */ }
        // Reuse the pendingAsk pause channel — emit a special "secret_request" via askUser flag.
        // The client will recognise the structured payload and render a secure input.
        ctx.pendingAsk = {
          id: callId,
          question: `__SECRET_REQUEST__:${name}`,
          options: [args.purpose, args.docs_url || ""],
          allow_other: false,
        };
        return { result: { pending: true, name, purpose: args.purpose }, askUser: true };
      }

      case "delete_secret": {
        if (typeof args.name !== "string") return { result: { error: "name required" } };
        const name = args.name.toUpperCase().replace(/[^A-Z0-9_]/g, "");
        if (!name) return { result: { error: "invalid secret name" } };
        if (/^(LOVABLE_|SUPABASE_|OPENROUTER_|SBOAUTH_)/.test(name)) {
          return { result: { error: `${name} is platform-managed and cannot be deleted by the agent.` } };
        }
        // We don't have direct vault write access from the agent; emit a structured
        // event by reusing pendingAsk — the client surfaces it as a one-tap confirm.
        ctx.pendingAsk = {
          id: callId,
          question: `__SECRET_DELETE__:${name}`,
          options: ["Confirm delete", "Cancel"],
          allow_other: false,
        };
        return { result: { pending: true, name }, askUser: true };
      }

      case "list_edge_functions": {
        const { data, error } = await ctx.supabase
          .from("project_files")
          .select("path, updated_at")
          .eq("project_id", ctx.projectId)
          .like("path", "/supabase/functions/%/index.ts");
        if (error) return { result: { error: error.message } };
        const fns = (data ?? []).map((row: any) => {
          const m = String(row.path).match(/\/supabase\/functions\/([^/]+)\/index\.ts$/);
          return { name: m?.[1] ?? row.path, path: row.path, updated_at: row.updated_at };
        });
        return { result: { count: fns.length, functions: fns } };
      }

      case "invoke_edge_function": {
        if (typeof args.name !== "string") return { result: { error: "name required" } };
        const fnName = args.name.replace(/[^a-z0-9-]/gi, "");
        if (!fnName) return { result: { error: "invalid function name" } };
        const method = (typeof args.method === "string" ? args.method : "POST").toUpperCase();
        if (!["GET", "POST", "PUT", "DELETE", "PATCH"].includes(method)) {
          return { result: { error: "method must be GET/POST/PUT/DELETE/PATCH" } };
        }
        const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
        const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
        let url = `${SUPABASE_URL}/functions/v1/${fnName}`;
        if (args.query && typeof args.query === "object") {
          const qs = new URLSearchParams();
          for (const [k, v] of Object.entries(args.query)) qs.set(k, String(v));
          const s = qs.toString();
          if (s) url += `?${s}`;
        }
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15_000);
        try {
          const r = await fetch(url, {
            method,
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${ctx.userJwt || ANON}`,
              apikey: ANON,
            },
            body: method === "GET" ? undefined : JSON.stringify(args.body ?? {}),
            signal: ctrl.signal,
          });
          const text = await r.text();
          let parsed: any = text;
          try { parsed = JSON.parse(text); } catch { /* keep raw */ }
          return {
            result: {
              status: r.status,
              ok: r.ok,
              body: typeof parsed === "string" ? parsed.slice(0, 4000) : parsed,
            },
          };
        } catch (e: any) {
          return { result: { error: e?.name === "AbortError" ? "timeout (15s)" : (e?.message ?? String(e)) } };
        } finally {
          clearTimeout(timer);
        }
      }

      case "auto_fix_file": {
        if (!Array.isArray(args.paths) || args.paths.length === 0) {
          return { result: { error: "paths[] required" } };
        }
        const paths = args.paths.filter((p: any) => typeof p === "string");
        if (paths.length === 0) return { result: { error: "paths must be strings" } };
        const af = await autoFixBatch(ctx, paths);
        // Re-run validation on the same files so the model sees what's left.
        const v = await validateProject(ctx, paths);
        const errors = v.issues.filter((i) => i.severity !== "warn");
        return {
          result: {
            ok: v.ok,
            fixes_applied: af.fixes.length,
            changed_paths: af.changedPaths,
            fixes: af.fixes.slice(0, 30),
            remaining_issue_count: errors.length,
            remaining_issues: v.issues.slice(0, 20).map((i) => ({
              path: i.path,
              severity: i.severity ?? "error",
              problem: i.problem,
              hint: i.hint,
            })),
          },
        };
      }

      // ── Phase 10: Quality Gates ─────────────────────────────────────
      case "run_quality_gates": {
        const gates = Array.isArray(args.gates)
          ? args.gates.filter((g: any) => typeof g === "string")
          : undefined;
        const filterPaths = Array.isArray(args.paths)
          ? args.paths.filter((p: any) => typeof p === "string")
          : undefined;
        const out = await runAllQualityGates(ctx, { gates, filterPaths });
        return {
          result: {
            ok: out.ok,
            verdict: out.ok ? "PASS" : "FAIL",
            summary: out.summary,
            gates: out.gates.map((g) => ({
              name: g.name,
              ok: g.ok,
              checked: g.checked,
              skipped: g.skipped,
              finding_count: g.findings.length,
              findings: g.findings.slice(0, 15),
            })),
          },
        };
      }

      case "code_quality_lint": {
        const filterPaths = Array.isArray(args.paths)
          ? args.paths.filter((p: any) => typeof p === "string")
          : undefined;
        const g = await runLintGate(ctx, filterPaths);
        return {
          result: {
            ok: g.ok,
            checked: g.checked,
            finding_count: g.findings.length,
            findings: g.findings.slice(0, 50),
          },
        };
      }

      case "accessibility_scan": {
        const filterPaths = Array.isArray(args.paths)
          ? args.paths.filter((p: any) => typeof p === "string")
          : undefined;
        const g = await runA11yGate(ctx, filterPaths);
        return {
          result: {
            ok: g.ok,
            checked: g.checked,
            finding_count: g.findings.length,
            findings: g.findings.slice(0, 50),
          },
        };
      }

      case "security_audit": {
        const g = await runSecurityAudit(ctx);
        return {
          result: {
            ok: g.ok,
            checked: g.checked,
            finding_count: g.findings.length,
            findings: g.findings.slice(0, 50),
          },
        };
      }

      case "run_tests": {
        const g = await runTestsGate(ctx);
        return {
          result: {
            ok: g.ok,
            test_files: g.checked,
            skipped: g.skipped,
            finding_count: g.findings.length,
            findings: g.findings.slice(0, 30),
          },
        };
      }

      // ── Phase 5: Database integration tools ─────────────────────────
      case "list_tables": {
        const includeColumns = args.include_columns !== false;
        const { data: link, error: linkErr } = await ctx.supabase
          .from("project_supabase_links")
          .select("schema_cache, schema_cached_at, supabase_project_ref")
          .eq("project_id", ctx.projectId)
          .maybeSingle();
        if (linkErr) return { result: { error: linkErr.message } };
        if (!link) {
          return {
            result: {
              error: "No Supabase project linked. Ask the user to connect Supabase first (Cloud is auto-linked).",
            },
          };
        }
        const cache: any = link.schema_cache || {};
        const tables = Array.isArray(cache.tables) ? cache.tables : [];
        const out = tables.map((t: any) => ({
          name: t.name,
          schema: t.schema || "public",
          rls_enabled: !!t.rls_enabled,
          row_count: t.live_rows_estimate ?? t.row_count ?? null,
          ...(includeColumns
            ? {
                columns: (t.columns || []).map((c: any) => ({
                  name: c.name,
                  type: c.data_type || c.format,
                  nullable: c.is_nullable !== false,
                  default: c.default_value ?? null,
                })),
              }
            : {}),
        }));
        return {
          result: {
            project_ref: link.supabase_project_ref,
            cached_at: link.schema_cached_at,
            count: out.length,
            tables: out,
            note: out.length === 0 ? "Schema cache empty. Run a migration or call introspect_schema for live data." : undefined,
          },
        };
      }

      case "introspect_schema": {
        const target = String(args.target || "");
        const tableFilter = typeof args.table_name === "string" ? args.table_name.replace(/[^a-z0-9_]/gi, "") : "";
        const queries: Record<string, string> = {
          tables: `SELECT table_name, table_type FROM information_schema.tables WHERE table_schema='public' ${tableFilter ? `AND table_name='${tableFilter}'` : ""} ORDER BY table_name`,
          columns: `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' ${tableFilter ? `AND table_name='${tableFilter}'` : ""} ORDER BY table_name, ordinal_position`,
          policies: `SELECT schemaname, tablename, policyname, cmd, roles, qual, with_check FROM pg_policies WHERE schemaname='public' ${tableFilter ? `AND tablename='${tableFilter}'` : ""} ORDER BY tablename, policyname`,
          indexes: `SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' ${tableFilter ? `AND tablename='${tableFilter}'` : ""} ORDER BY tablename, indexname`,
          foreign_keys: `SELECT tc.table_name, kcu.column_name, ccu.table_name AS foreign_table, ccu.column_name AS foreign_column FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON tc.constraint_name=kcu.constraint_name JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name=tc.constraint_name WHERE tc.constraint_type='FOREIGN KEY' AND tc.table_schema='public' ${tableFilter ? `AND tc.table_name='${tableFilter}'` : ""}`,
          triggers: `SELECT trigger_name, event_manipulation, event_object_table, action_timing FROM information_schema.triggers WHERE trigger_schema='public' ${tableFilter ? `AND event_object_table='${tableFilter}'` : ""} ORDER BY event_object_table, trigger_name`,
          functions: `SELECT routine_name, data_type AS return_type, security_type FROM information_schema.routines WHERE routine_schema='public' AND routine_type='FUNCTION' ORDER BY routine_name`,
        };
        const sql = queries[target];
        if (!sql) return { result: { error: `Unknown target: ${target}` } };
        try {
          const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
          const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
          const r = await fetch(`${SUPABASE_URL}/functions/v1/supabase-run-sql`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${ctx.userJwt || ANON}`,
              apikey: ANON,
            },
            body: JSON.stringify({ project_id: ctx.projectId, sql: sql + " LIMIT 500" }),
          });
          const json: any = await r.json().catch(() => ({}));
          if (!json?.ok) {
            return { result: { error: json?.error || json?.reason || "introspection failed", target } };
          }
          // Management API returns array of rows directly.
          const rows = Array.isArray(json.result) ? json.result : (json.result?.rows ?? []);
          return { result: { target, count: rows.length, rows } };
        } catch (e: any) {
          return { result: { error: `introspect failed: ${e?.message ?? e}` } };
        }
      }

      case "read_query": {
        const sqlRaw = typeof args.sql === "string" ? args.sql.trim() : "";
        if (!sqlRaw) return { result: { error: "sql required" } };
        // Strip trailing semicolon for inspection.
        const probe = sqlRaw.replace(/;+\s*$/, "").trim();
        // Enforce single SELECT (no semicolons in middle, no DDL/DML keywords at start).
        if (/;/.test(probe)) {
          return { result: { error: "Only a single statement is allowed (no inner semicolons)." } };
        }
        if (!/^\s*(SELECT|WITH)\b/i.test(probe)) {
          return { result: { error: "read_query is SELECT-only. Use db_migration for schema changes." } };
        }
        // Block any write keywords just in case.
        if (/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|COPY)\b/i.test(probe)) {
          return { result: { error: "Write/DDL keywords not allowed in read_query." } };
        }
        const limit = Math.min(Math.max(Number(args.limit) || 100, 1), 1000);
        const finalSql = /\bLIMIT\s+\d+\s*$/i.test(probe) ? probe : `${probe} LIMIT ${limit}`;
        try {
          const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
          const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
          const r = await fetch(`${SUPABASE_URL}/functions/v1/supabase-run-sql`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${ctx.userJwt || ANON}`,
              apikey: ANON,
            },
            body: JSON.stringify({ project_id: ctx.projectId, sql: finalSql }),
          });
          const json: any = await r.json().catch(() => ({}));
          if (!json?.ok) {
            return { result: { error: json?.error || json?.reason || "query failed" } };
          }
          const rows = Array.isArray(json.result) ? json.result : (json.result?.rows ?? []);
          return { result: { count: rows.length, rows: rows.slice(0, limit) } };
        } catch (e: any) {
          return { result: { error: `query failed: ${e?.message ?? e}` } };
        }
      }

      case "suggest_rls_policy": {
        const tableRaw = typeof args.table_name === "string" ? args.table_name.trim() : "";
        const table = tableRaw.replace(/[^a-z0-9_]/gi, "");
        if (!table) return { result: { error: "table_name required" } };
        const userCol = (typeof args.user_id_column === "string" ? args.user_id_column : "user_id").replace(/[^a-z0-9_]/gi, "") || "user_id";
        const pattern = String(args.pattern || "");
        const enableRls = `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`;
        let policies = "";
        let notes = "";
        switch (pattern) {
          case "user_owned":
            policies = [
              `CREATE POLICY "Users view own ${table}" ON public.${table} FOR SELECT USING (auth.uid() = ${userCol});`,
              `CREATE POLICY "Users insert own ${table}" ON public.${table} FOR INSERT WITH CHECK (auth.uid() = ${userCol});`,
              `CREATE POLICY "Users update own ${table}" ON public.${table} FOR UPDATE USING (auth.uid() = ${userCol});`,
              `CREATE POLICY "Users delete own ${table}" ON public.${table} FOR DELETE USING (auth.uid() = ${userCol});`,
            ].join("\n");
            notes = `Each user only sees/edits rows where ${userCol} = their auth.uid().`;
            break;
          case "user_owned_admin_override":
            policies = [
              `CREATE POLICY "Users view own ${table}" ON public.${table} FOR SELECT USING (auth.uid() = ${userCol} OR has_role(auth.uid(), 'admin'));`,
              `CREATE POLICY "Users insert own ${table}" ON public.${table} FOR INSERT WITH CHECK (auth.uid() = ${userCol});`,
              `CREATE POLICY "Users update own ${table}" ON public.${table} FOR UPDATE USING (auth.uid() = ${userCol} OR has_role(auth.uid(), 'admin'));`,
              `CREATE POLICY "Admins manage ${table}" ON public.${table} FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));`,
            ].join("\n");
            notes = `Users see only their own rows; admins (via has_role) see/edit everything. Requires the existing has_role(uuid, app_role) security-definer function.`;
            break;
          case "public_read_admin_write":
            policies = [
              `CREATE POLICY "Anyone reads ${table}" ON public.${table} FOR SELECT USING (true);`,
              `CREATE POLICY "Admins manage ${table}" ON public.${table} FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));`,
            ].join("\n");
            notes = `Anyone (including unauthenticated) can read; only admins can insert/update/delete.`;
            break;
          case "admin_only":
            policies = `CREATE POLICY "Admins only ${table}" ON public.${table} FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));`;
            notes = `Only admins can read/write. No public access at all.`;
            break;
          case "authenticated_read":
            policies = [
              `CREATE POLICY "Authenticated read ${table}" ON public.${table} FOR SELECT TO authenticated USING (true);`,
              `CREATE POLICY "Admins write ${table}" ON public.${table} FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));`,
            ].join("\n");
            notes = `Any logged-in user reads; only admins write.`;
            break;
          default:
            return { result: { error: `Unknown pattern: ${pattern}` } };
        }
        const sql = `${enableRls}\n\n${policies}\n`;
        return {
          result: {
            table,
            pattern,
            sql,
            notes,
            next_step: `Pass this SQL into db_migration with name like 'add_rls_${table}'.`,
          },
        };
      }

      default:
        return { result: { error: `Unknown tool: ${name}` } };
    }
  } catch (e: any) {
    return { result: { error: e?.message ?? String(e) } };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// LLM gateway helper
// ═══════════════════════════════════════════════════════════════════════════
// ── Tool subset selection (Priority 1 token optimisation) ────────────────
// Each tool is tagged with a "category". Based on the user's intent + the
// current iteration, we send only the relevant subset to the LLM. This
// trims ~1,500 tokens/iteration vs. always sending all 17 tools.
//
//   core         → always sent (read/write/bulk-write/edit/list_files, write_memory)
//   search       → grep_files (search_files dropped, redundant)
//   memory_read  → read_memory, list_memory (sent on iter 0 only)
//   interactive  → ask_user (only when request is ambiguous)
//   verify       → run_typecheck, validate_files (after iter ≥ 2 OR files changed)
//   debug        → read_console_logs (only on bug/error intent)
//   backend      → db_migration, deploy_edge_function (only on backend intent)
//   deps         → add_dependency (only on dep intent)
//   destructive  → delete_file (only on cleanup/refactor intent)
const TOOL_CATEGORY: Record<string, string> = {
  read_file: "core",
  write_file: "core",
  bulk_write_files: "core",
  edit_file: "core",
  list_files: "core",
  write_memory: "core",
  grep_files: "search",
  search_files: "search_alt",
  read_memory: "memory_read",
  list_memory: "memory_read",
  ask_user: "interactive",
  // Phase 11 — richer interaction
  request_file_upload: "interactive",
  request_confirmation: "interactive",
  report_progress: "core",
  run_typecheck: "verify",
  validate_files: "verify",
  auto_fix_file: "verify",
  read_console_logs: "debug",
  db_migration: "backend",
  deploy_edge_function: "backend",
  add_dependency: "deps",
  delete_file: "destructive",
  get_snippet: "snippet",
  // Phase 2 — research/external & ops tools
  web_search: "research",
  fetch_url: "research",
  lookup_npm_package: "research",
  read_attachment: "core",
  read_network_requests: "debug",
  list_secrets: "backend",
  generate_image: "assets",
  read_edge_function_logs: "debug",
  // Phase 5 — database integration tools
  list_tables: "backend",
  introspect_schema: "backend",
  read_query: "backend",
  suggest_rls_policy: "backend",
  // Phase 6 — backend awareness
  request_secret: "backend",
  delete_secret: "backend",
  list_edge_functions: "backend",
  invoke_edge_function: "backend",
  // Phase 10 — Quality Gates
  run_quality_gates: "verify",
  code_quality_lint: "verify",
  accessibility_scan: "verify",
  security_audit: "verify",
  run_tests: "verify",
};

type Intent = {
  backend: boolean;
  deps: boolean;
  debug: boolean;
  destructive: boolean;
  ambiguous: boolean;
  uiOnly: boolean;
  research: boolean;
  assets: boolean;
};

function classifyIntent(message: string): Intent {
  const m = (message || "").toLowerCase();
  const backend = /\b(database|table|column|sql|migration|rls|policy|trigger|edge\s*function|webhook|api\s*key|auth|signup|login|server[-\s]?side|supabase\s+(table|function)|secret|env\s*var)\b/.test(m);
  const deps = /\b(install|add)\s+(?:a\s+)?(?:npm\s+|the\s+)?(?:package|library|dep(?:endency)?)|\bpackage\.json\b|\bnpm\s+install\b/.test(m);
  const debug = /\b(error|bug|broken|crash|blank\s*screen|not\s*working|fix\s+(?:the|this)|console|undefined|cannot\s+read|stack\s*trace|network|fetch\s*fail|cors|404|500)\b/.test(m);
  const destructive = /\b(delete|remove|drop)\s+(?:the\s+)?(?:file|component|page|screen)\b/.test(m);
  const ambiguous = m.trim().length < 12 || /\b(something|anything|whatever|stuff|idk|not sure)\b/.test(m);
  const uiOnly = !backend && !deps && /\b(color|colour|style|font|theme|dark|light|button|layout|ui|design|spacing|padding|margin|hero|landing|card|navbar|header|footer|responsive|mobile|tailwind)\b/.test(m);
  const research = /\b(search|look\s*up|google|docs?\s+for|documentation|how\s+to\s+(?:use|integrate)|latest\s+version|stack\s*overflow|github)\b/.test(m);
  const assets = /\b(image|illustration|icon|logo|hero\s*image|placeholder\s*image|asset|generate\s+(?:an?\s+)?(?:image|picture|photo))\b/.test(m);
  return { backend, deps, debug, destructive, ambiguous, uiOnly, research, assets };
}

// ── Priority 4: Trim resumed conversation history ─────────────────────
// When the agent paused on ask_user, the client posts back the full prior
// conversation so we can resume mid-thought. That history includes every
// tool result the agent has seen — read_file dumps, list_files arrays,
// grep matches — and can easily reach 20k+ tokens. We don't actually need
// the full body; a one-line summary preserves the tool_call_id contract
// and lets the model re-call the tool if it really needs the data again.
//
// Rules:
//   • Tool messages whose content > TOOL_TRIM_THRESHOLD chars are replaced
//     with `[Trimmed: <bytes> chars from `<tool>`. Re-call if needed.]`.
//   • Tool name resolved by walking back to the matching assistant tool_call.
//   • Assistant messages with tool_calls are kept verbatim (small + needed
//     for OpenAI tool-call referential integrity).
//   • The most recent N tool messages are LEFT INTACT so the model still has
//     fresh context to reason about its last actions.
const TOOL_TRIM_THRESHOLD = 800;
const KEEP_RECENT_TOOLS = 2;

function trimResumedHistory(history: any[]): any[] {
  if (!Array.isArray(history) || history.length === 0) return history;

  // Build a map: tool_call_id -> tool name (from assistant tool_calls).
  const idToName = new Map<string, string>();
  for (const msg of history) {
    if (msg?.role === "assistant" && Array.isArray(msg.tool_calls)) {
      for (const tc of msg.tool_calls) {
        const id = tc?.id;
        const name = tc?.function?.name;
        if (id && name) idToName.set(id, name);
      }
    }
  }

  // Find indices of all tool messages so we can preserve the last N intact.
  const toolIdxs: number[] = [];
  for (let i = 0; i < history.length; i++) {
    if (history[i]?.role === "tool") toolIdxs.push(i);
  }
  const keepFromIdx = toolIdxs.length > KEEP_RECENT_TOOLS
    ? toolIdxs[toolIdxs.length - KEEP_RECENT_TOOLS]
    : -1;

  let trimmedCount = 0;
  let savedChars = 0;
  const out = history.map((msg, i) => {
    if (msg?.role !== "tool") return msg;
    if (i >= keepFromIdx) return msg; // keep recent ones intact
    const content = typeof msg.content === "string" ? msg.content : "";
    if (content.length <= TOOL_TRIM_THRESHOLD) return msg;
    const toolName = idToName.get(msg.tool_call_id) || "tool";
    trimmedCount++;
    savedChars += content.length;
    return {
      ...msg,
      content:
        `[Trimmed: ${content.length} chars from \`${toolName}\` result. ` +
        `Re-call \`${toolName}\` if you need this data again.]`,
    };
  });

  if (trimmedCount > 0) {
    console.log(
      `[ai-agent] resume trim: ${trimmedCount} tool message(s), saved ~${savedChars} chars (~${Math.round(savedChars / 4)} tokens)`,
    );
  }
  return out;
}

function selectTools(
  intent: Intent,
  iter: number,
  ctx: { filesChanged: { path: string; action: string }[]; matchedDomainId?: string | null },
  forced: Set<string>,
): typeof TOOLS {
  const allow = new Set<string>(["core"]);

  // search: keep grep_files only (drop literal search_files, redundant).
  allow.add("search");

  // First iteration: let the agent see what it remembers.
  if (iter === 0) allow.add("memory_read");

  // Verification tools: only after the agent has actually written files,
  // OR from iter ≥ 2 onward (where it's likely sanity-checking).
  if (ctx.filesChanged.length > 0 || iter >= 2) allow.add("verify");

  // Backend / deps / debug / destructive / research / assets — only on matching intent.
  if (intent.backend) allow.add("backend");
  if (intent.deps) allow.add("deps");
  if (intent.debug) allow.add("debug");
  if (intent.destructive) allow.add("destructive");
  if (intent.research || intent.deps || intent.backend) allow.add("research");
  if (intent.assets) allow.add("assets");

  // ask_user only when request is genuinely ambiguous.
  if (intent.ambiguous) allow.add("interactive");

  // Snippet lazy-loading: only useful when the iter-0 system prompt actually
  // listed snippet names (i.e. domain matched). Without that index, the
  // model has nothing to look up.
  if (ctx.matchedDomainId) allow.add("snippet");

  // Escalation: if a previous iteration the model tried to call a tool we
  // didn't expose, the loop adds that category to `forced` so the next call
  // includes it. Guarantees we never lock the agent out of a needed tool.
  for (const c of forced) allow.add(c);

  return TOOLS.filter((t) => {
    const cat = TOOL_CATEGORY[t.function.name] ?? "core";
    return allow.has(cat);
  });
}

// ── Prompt caching (Anthropic / Claude via OpenRouter) ───────────────────
// OpenRouter passes Anthropic's `cache_control: { type: "ephemeral" }`
// breakpoints straight through to the Anthropic API, giving us a 90%
// discount on cached input tokens (5-minute TTL). Anthropic allows up to
// 4 cache breakpoints per request — we use 2:
//   1. System prompt   (huge, identical across iterations of a turn)
//   2. Tools array     (also identical across iterations)
// Conversation/tool messages stay uncached because they grow every turn.
//
// Gemini does implicit caching automatically (no code change needed).
// GPT-5 does automatic caching too. So we only inject markers for Claude.
//
// References:
//   • https://openrouter.ai/docs/features/prompt-caching
//   • https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching
function isClaudeModel(model: string): boolean {
  return /^anthropic\//i.test(model) || /\bclaude\b/i.test(model);
}

// Wrap a string into Anthropic's content-block array form with a cache marker
// at the end. OpenRouter accepts this shape for any provider but only Anthropic
// honours `cache_control` — others silently ignore it.
function withCacheMarker(text: string): any {
  return [
    {
      type: "text",
      text,
      cache_control: { type: "ephemeral" },
    },
  ];
}

// Apply cache markers to the system message + tool definitions (Claude only).
// We mutate copies, never the originals, so the in-memory conversation stays
// in plain string form for everything else (history echo, trimming, etc.).
function applyClaudeCaching(messages: any[], tools: any[]): { messages: any[]; tools: any[] } {
  // System message → wrap content as cached block.
  const cachedMessages = messages.map((m, i) => {
    if (i === 0 && m?.role === "system" && typeof m.content === "string" && m.content.length > 1024) {
      return { ...m, content: withCacheMarker(m.content) };
    }
    return m;
  });

  // Tools → mark the LAST tool's description with cache_control. Anthropic
  // caches everything up to and including that breakpoint, so one marker
  // covers the entire tool array.
  const cachedTools = tools.length > 0
    ? tools.map((t, i) => {
        if (i !== tools.length - 1) return t;
        // OpenRouter forwards `cache_control` placed at the function level
        // for tool definitions. We mirror Anthropic's tool-block shape.
        return {
          ...t,
          cache_control: { type: "ephemeral" },
        };
      })
    : tools;

  return { messages: cachedMessages, tools: cachedTools };
}

async function callLLM(
  messages: any[],
  apiKey: string,
  model: string,
  stream = false,
  tools: typeof TOOLS = TOOLS,
) {
  // Inject Anthropic cache breakpoints when talking to a Claude model.
  // No-op for Gemini / GPT (they have their own automatic caching).
  let outMessages = messages;
  let outTools: any[] = tools as any[];
  if (isClaudeModel(model)) {
    const cached = applyClaudeCaching(messages, tools as any[]);
    outMessages = cached.messages;
    outTools = cached.tools;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), stream ? LLM_STREAM_BODY_TIMEOUT_MS : 60_000);
  try {
    const resp = await fetch(GATEWAY, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://lovable.dev",
      "X-Title": "Lovable Agent",
    },
    body: JSON.stringify({
      model,
      messages: outMessages,
      tools: outTools,
      tool_choice: "auto",
      temperature: 0.4,
      stream,
      // Ask OpenRouter to include cache usage stats in the response so we
      // can log hit rates and verify caching is actually working.
      usage: { include: true },
      // Kimi K2.6 can spend a long time in hidden reasoning before emitting a
      // tool call. Keep reasoning lightweight so tool calls/code writes start
      // quickly instead of idling until the Edge worker aborts.
      reasoning: { effort: "low", exclude: true },
    }),
    signal: ctrl.signal,
  });
    clearTimeout(timer);
    return resp;
  } catch (e: any) {
    clearTimeout(timer);
    throw new Error(`LLM request failed: ${e?.name === "AbortError" ? "timeout before response" : (e?.message ?? e)}`);
  }
}

// Parses an OpenAI-compatible streaming chat-completion response, calling
// `onTextDelta(chunk)` for every assistant content delta and accumulating
// tool_calls into their final shape. Returns the assembled assistant message
// (text + tool_calls) once the stream closes — same shape as a non-stream
// response's `choices[0].message`, so the rest of the loop can stay unchanged.
async function consumeLLMStream(
  resp: Response,
  onTextDelta: (delta: string) => void,
  onIdle?: (elapsedMs: number) => void,
  opts?: { firstEventTimeoutMs?: number; idleNoticeMs?: number },
): Promise<{ content: string; tool_calls: any[] }> {
  const reader = resp.body!.getReader();
  const dec = new TextDecoder();
  let buffer = "";
  let content = "";
  const startedAt = Date.now();
  let sawModelEvent = false;
  let lastModelEventAt = startedAt;
  let lastIdleNoticeAt = 0;
  // tool_calls arrive as deltas keyed by `index`. We assemble each one then
  // sort by index at the end so the outgoing array matches OpenAI's order.
  const toolCallsByIndex = new Map<
    number,
    { id?: string; type?: string; function: { name?: string; arguments: string } }
  >();

  try {
  while (true) {
    const remaining = LLM_STREAM_BODY_TIMEOUT_MS - (Date.now() - startedAt);
    if (remaining <= 0) throw new Error("LLM stream body timed out");
    let idleTimer: number | undefined;
    const chunk = await Promise.race([
      reader.read().then((result) => ({ kind: "read" as const, result })),
      new Promise<{ kind: "idle" }>((resolve) => {
        idleTimer = setTimeout(() => resolve({ kind: "idle" }), Math.min(LLM_STREAM_IDLE_HEARTBEAT_MS, remaining));
      }),
    ]);
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    if (chunk.kind === "idle") {
      const elapsed = Date.now() - startedAt;
      if (!sawModelEvent && elapsed >= (opts?.firstEventTimeoutMs ?? LLM_FIRST_EVENT_TIMEOUT_MS)) {
        throw new Error(`No model stream events after ${Math.round(elapsed / 1000)}s`);
      }
      if (sawModelEvent && Date.now() - lastModelEventAt >= LLM_NEXT_EVENT_TIMEOUT_MS) {
        throw new Error(`No further model stream events for ${Math.round((Date.now() - lastModelEventAt) / 1000)}s`);
      }
      if (elapsed - lastIdleNoticeAt >= (opts?.idleNoticeMs ?? LLM_IDLE_NOTICE_MS)) {
        lastIdleNoticeAt = elapsed;
        onIdle?.(elapsed);
      }
      continue;
    }
    const { done, value } = chunk.result;
    if (done) break;
    buffer += dec.decode(value, { stream: true });

    let sepIdx: number;
    while ((sepIdx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, sepIdx).trim();
      buffer = buffer.slice(sepIdx + 1);
      if (!line || !line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") continue;
      let json: any;
      try {
        json = JSON.parse(payload);
      } catch {
        continue;
      }

      // Log Anthropic cache stats when present (final SSE chunk usually carries `usage`).
      // Helps verify caching is actually working — look for `cache_read_input_tokens > 0`.
      const u = json.usage;
      if (u && (u.cache_read_input_tokens != null || u.cache_creation_input_tokens != null)) {
        console.log(
          `[cache] read=${u.cache_read_input_tokens ?? 0} created=${u.cache_creation_input_tokens ?? 0} input=${u.prompt_tokens ?? u.input_tokens ?? 0} output=${u.completion_tokens ?? u.output_tokens ?? 0}`,
        );
      }

      const delta = json.choices?.[0]?.delta;
      if (!delta) continue;
      sawModelEvent = true;
      lastModelEventAt = Date.now();

      if (typeof delta.content === "string" && delta.content.length > 0) {
        content += delta.content;
        onTextDelta(delta.content);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = typeof tc.index === "number" ? tc.index : 0;
          let acc = toolCallsByIndex.get(idx);
          if (!acc) {
            acc = { function: { arguments: "" } };
            toolCallsByIndex.set(idx, acc);
          }
          if (tc.id) acc.id = tc.id;
          if (tc.type) acc.type = tc.type;
          if (tc.function?.name) acc.function.name = tc.function.name;
          if (typeof tc.function?.arguments === "string") {
            acc.function.arguments += tc.function.arguments;
          }
        }
      }
    }
  }
  } finally {
    try { reader.cancel().catch(() => {}); } catch { /* noop */ }
  }

  const tool_calls = [...toolCallsByIndex.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => ({
      id: v.id ?? crypto.randomUUID(),
      type: v.type ?? "function",
      function: {
        name: v.function.name ?? "",
        arguments: v.function.arguments ?? "{}",
      },
    }));

  return { content, tool_calls };
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN HANDLER
// ═══════════════════════════════════════════════════════════════════════════
serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Auth
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
  const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY");

  if (!OPENROUTER_API_KEY) {
    return new Response(
      JSON.stringify({
        error:
          "OPENROUTER_API_KEY missing. Add it in Supabase edge function secrets.",
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });

  const token = authHeader.replace("Bearer ", "");
  const { data: claimsData, error: claimsErr } = await supabase.auth.getClaims(token);
  if (claimsErr || !claimsData?.claims) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const userId = claimsData.claims.sub as string;

  // Parse request body
  let body: any;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const projectId: string | undefined = body.projectId;
  const userMessage: string | undefined = body.message;
  const priorMessages: any[] = Array.isArray(body.messages) ? body.messages : [];
  // resumedHistory: full OpenAI-format conversation (assistant tool_calls,
  // tool results, user messages) returned by the previous `paused` event.
  // When present, we use it directly instead of rebuilding from priorMessages —
  // this preserves all tool_call_ids and avoids dedup / reordering bugs.
  const resumedHistoryRaw: any[] = Array.isArray(body.resumedHistory)
    ? body.resumedHistory
    : [];
  // Priority 4: resumed history can balloon to 20k+ tokens because it
  // includes every prior tool result (read_file dumps, list_files arrays,
  // grep results). Trim large tool-message bodies down to summaries before
  // the loop ever sees them.
  const resumedHistory = trimResumedHistory(resumedHistoryRaw);
  const model: string = typeof body.model === "string" ? body.model : DEFAULT_MODEL;

  // ── Phase 9: Multi-modal attachments ──────────────────────────────────
  // The client may pass `attachments: [{name,kind,size,content,mime}]`
  // where `content` is either plain text (kind="file") or a data URL
  // (kind="image"). We split them into:
  //   • imageAttachments → injected as `image_url` parts in the first user
  //     message so the multimodal model can SEE the screenshot/Figma export.
  //   • textAttachments  → appended to the text portion as labeled fences
  //     (PDFs are pre-parsed client-side or kept as raw text excerpts).
  // Stored on ToolContext so the `read_attachment` tool can list them later.
  type RawAttachment = { id?: string; name: string; kind: "file" | "image"; size?: number; content: string; mime?: string };
  const rawAttachments: RawAttachment[] = Array.isArray(body.attachments)
    ? body.attachments.filter((a: any) => a && typeof a.name === "string" && typeof a.content === "string")
    : [];
  // Sanity caps to protect token budget: max 6 attachments, max 200KB text each.
  const attachments = rawAttachments.slice(0, 6).map((a) => ({
    id: a.id || crypto.randomUUID(),
    name: a.name,
    kind: a.kind === "image" ? "image" : "file",
    size: a.size ?? a.content.length,
    mime: a.mime || (a.kind === "image" ? "image/png" : "text/plain"),
    content: a.kind === "image"
      ? a.content // keep data URL intact for image_url
      : (a.content || "").slice(0, 200_000),
  })) as RawAttachment[];
  const imageAttachments = attachments.filter((a) => a.kind === "image" && /^data:image\//.test(a.content));
  const textAttachments = attachments.filter((a) => a.kind !== "image");

  // Build the textual attachment block (file-fenced).
  const attachmentTextBlock = textAttachments.length > 0
    ? "\n\n## Attached files\n" + textAttachments.map((a) => {
        const ext = (a.name.split(".").pop() || "").toLowerCase();
        const lang = ["ts","tsx","js","jsx","json","css","html","md","py","sql","yaml","yml","sh","bash"].includes(ext) ? ext : "";
        return `\n### ${a.name} (${a.size} bytes)\n\`\`\`${lang}\n${a.content}\n\`\`\``;
      }).join("\n")
    : "";

  if (!projectId || !userMessage) {
    return new Response(
      JSON.stringify({ error: "projectId and message are required" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  // Verify the user owns this project
  const { data: project, error: projErr } = await supabase
    .from("projects")
    .select("id, user_id, name")
    .eq("id", projectId)
    .maybeSingle();
  if (projErr || !project) {
    return new Response(JSON.stringify({ error: "Project not found" }), {
      status: 404,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (project.user_id !== userId) {
    return new Response(JSON.stringify({ error: "Forbidden" }), {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // ═══ Build the SSE stream ═══
  let __closed = false; // shared between start() and cancel()
  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      let __seq = 0;
      const send = (event: any) => {
        if (__closed) return;
        try {
          controller.enqueue(enc.encode(`data: ${JSON.stringify({ ...event, seq: __seq++ })}\n\n`));
        } catch (e) {
          // Client disconnected (refresh / nav away). Mark closed so we stop
          // trying to write — without this, every subsequent enqueue throws
          // and crashes the agent loop mid-polish.
          __closed = true;
          console.warn("[ai-agent] stream closed by client, suppressing further writes");
        }
      };

      const ctx: ToolContext = {
        supabase,
        userId,
        projectId,
        pendingAsk: null,
        filesChanged: [],
        memoryDirty: false,
        readCache: new Map(),
        matchedDomainId: null,
        userJwt: token,
        attachments,
        send,
        progress: null,
      };

      // Tracks how many times we've auto-injected a "fix these errors" prompt
      // this run. Reset per request (i.e., per top-level user message).
      let autoHealAttempts = 0;
      // Per-file heal counter — if the same file keeps failing validation,
      // suppress the validator for that file (likely a heuristic false positive)
      // instead of looping forever. Cap matches MAX_AUTO_HEAL.
      const perFileHealCount = new Map<string, number>();
      const suppressedFiles = new Set<string>();
      // Per-file write counter — guards against the LLM endlessly re-writing
      // the same file with truncated output (the "BottomNav.tsx stalled" bug
      // where 5 consecutive bulk_write_files all targeted the same file).
      const perFileWriteCount = new Map<string, number>();
      const MAX_WRITES_PER_FILE = 3;
      // Batch-level guard: GPT-4o-mini can sometimes emit a dozen
      // bulk_write_files calls in ONE assistant turn. Executing all of them
      // floods the UI with "bulk_write_files" rows and can burn the whole
      // Edge Function window before our post-write guards run.
      const MAX_WRITE_TOOL_CALLS_PER_TURN = 3;
      const MAX_BULK_WRITE_CALLS_PER_TURN = 2;
      const MAX_FILE_WRITES_PER_TURN = 24;
      // Global guard: how many bulk_write turns have happened in a row without
      // the validator going green. Prevents the "endless bulk_write_files"
      // loop where the LLM rotates through 4-5 files indefinitely (no single
      // file hits MAX_WRITES_PER_FILE quickly, but the run never converges).
      let consecutiveBulkWriteTurns = 0;
      const MAX_CONSECUTIVE_BULK_WRITES = 6;

      // Conversation history we feed back to the LLM each turn.
      // Two paths:
      //   1) RESUME after ask_user — client sends `resumedHistory` (full
      //      OpenAI message array including assistant tool_calls + tool
      //      results). We append the user's answer as a synthetic user
      //      message and continue the loop.
      //   2) FRESH turn — build from priorMessages (plain text history) +
      //      the new user message.
      let conversation: any[];
      // Tracks whether the project is essentially empty (no App.tsx). Drives
      // which workflow guidance section we include on iter 0.
      let isEmptyProject = false;
      if (resumedHistory.length > 0) {
        console.log(
          `[ai-agent] RESUME with ${resumedHistory.length} prior messages, answer="${userMessage.slice(0, 80)}"`,
        );
        conversation = [
          { role: "system", content: AGENT_SYSTEM_PROMPT },
          ...resumedHistory,
          buildUserMessage(userMessage + attachmentTextBlock, imageAttachments),
        ];
      } else {
        // ── Fetch full file list (path-only is cheap) so we can build a
        // compact structure tree AND project-state hint in one query.
        const { data: filesProbe } = await supabase
          .from("project_files")
          .select("path")
          .eq("project_id", projectId);
        const allPaths: string[] = (filesProbe ?? []).map((f: any) => f.path);
        const fileCount = allPaths.length;
        const hasAppEntry = allPaths.some((p) =>
          ["/src/App.tsx", "src/App.tsx", "/App.tsx", "App.tsx"].includes(p),
        );
        isEmptyProject = !hasAppEntry;

        // ── Build compact structure summary (max ~80 paths shown). For
        // large projects we group by top-level dir and show counts so the
        // model still gets shape awareness without 500-line tree dumps.
        const structureSummary = (() => {
          if (fileCount === 0) return "";
          const sorted = [...allPaths].sort();
          if (sorted.length <= 80) {
            return "Project files:\n" + sorted.map((p) => `  ${p}`).join("\n");
          }
          const byDir = new Map<string, string[]>();
          for (const p of sorted) {
            const seg = p.replace(/^\//, "").split("/")[0] || "/";
            if (!byDir.has(seg)) byDir.set(seg, []);
            byDir.get(seg)!.push(p);
          }
          const lines: string[] = ["Project files (grouped, large project):"];
          for (const [dir, paths] of byDir) {
            lines.push(`  ${dir}/  (${paths.length} files)`);
            for (const p of paths.slice(0, 8)) lines.push(`    ${p}`);
            if (paths.length > 8) lines.push(`    … +${paths.length - 8} more`);
          }
          return lines.join("\n");
        })();

        // ── Load persistent memory so the agent remembers prior decisions
        // (design tokens, user preferences, project purpose) without the
        // user having to repeat them.
        let memorySummary = "";
        try {
          // Pull both buckets:
          //  • agent-written entries (category 'agent:*', source 'agent') — key/value
          //  • freeform journal entries (other categories) — content snippets
          // We surface up to 20 most recent of each.
          const { data: mem } = await supabase
            .from("project_memory")
            .select("category, content, source, updated_at")
            .eq("project_id", projectId)
            .order("updated_at", { ascending: false })
            .limit(40);
          if (mem && mem.length > 0) {
            const lines = mem.slice(0, 20).map((m: any) => {
              const isAgent = m.source === "agent";
              const label = isAgent
                ? (m.category as string).replace(/^agent:/, "")
                : `[${m.category}]`;
              return `  • ${label}: ${(m.content as string).slice(0, 200)}`;
            });
            memorySummary =
              "Persistent project memory (from previous sessions):\n" +
              lines.join("\n");
          }
        } catch (_) { /* non-fatal */ }

        // ── Load recent error/fix history so the agent learns from past
        // failures without the user having to remind it. We surface the
        // last 5 entries and detect "recurring" errors (same error message
        // ≥3 times) so the agent can flag fragile code paths.
        let errorHistorySummary = "";
        try {
          const { data: errs } = await supabase
            .from("project_error_history")
            .select("file_path, error_message, fix_kind, fix_summary, created_at")
            .eq("project_id", projectId)
            .order("created_at", { ascending: false })
            .limit(20);
          if (errs && errs.length > 0) {
            // Detect recurring errors (normalized message → count).
            const counts = new Map<string, number>();
            for (const e of errs) {
              const key = String(e.error_message || "").slice(0, 120).toLowerCase();
              if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
            }
            const recurring = [...counts.entries()].filter(([, c]) => c >= 3);

            const recent = errs.slice(0, 5).map((e: any) => {
              const file = (e.file_path || "?").split("/").pop();
              const msg = String(e.error_message || "").slice(0, 140);
              const fix = String(e.fix_summary || e.fix_kind || "").slice(0, 80);
              return `  • ${file} — ${msg}${fix ? ` → fixed: ${fix}` : ""}`;
            });

            const lines = ["Recent error history (past auto-heals — avoid repeating these mistakes):", ...recent];
            if (recurring.length > 0) {
              lines.push("");
              lines.push("⚠️ RECURRING ERRORS (≥3x — these patterns are fragile, change approach if you encounter them again):");
              for (const [msg, c] of recurring.slice(0, 3)) {
                lines.push(`  • ${c}× — ${msg}`);
              }
            }
            errorHistorySummary = lines.join("\n");
          }
        } catch (_) { /* non-fatal */ }

        const projectStateHint =
          fileCount === 0
            ? `[Project state: EMPTY — no files yet. You are building from scratch. Skip list_files and start scaffolding directly: create components first, then /src/App.tsx as the entry point.]`
            : !hasAppEntry
            ? `[Project state: ${fileCount} file(s) exist but NO /src/App.tsx entry point. Treat this as a scratch build and create the full scaffold.]`
            : `[Project state: ${fileCount} existing file(s) including /src/App.tsx. This is an EDIT — read_file BEFORE changing things. The file tree below is already provided, so you do NOT need to call list_files unless you suspect it's stale.]`;

        const contextBlock = [
          projectStateHint,
          structureSummary,
          memorySummary,
          errorHistorySummary,
        ]
          .filter(Boolean)
          .join("\n\n");

        const HISTORY_KEEP = 6; // ~3 user/assistant pairs
        const filteredPrior = priorMessages
          .filter(
            (m) => m && typeof m.role === "string" && typeof m.content === "string",
          )
          .map((m) => ({ role: m.role, content: m.content }));
        const truncatedPrior =
          filteredPrior.length > HISTORY_KEEP
            ? filteredPrior.slice(-HISTORY_KEEP)
            : filteredPrior;
        console.log(
          `[ai-agent] FRESH turn, files=${fileCount}, mem=${memorySummary ? "yes" : "no"}, errHist=${errorHistorySummary ? "yes" : "no"}, ${truncatedPrior.length}/${filteredPrior.length} prior msgs, msg="${userMessage.slice(0, 80)}"`,
        );
        conversation = [
          { role: "system", content: AGENT_SYSTEM_PROMPT },
          ...truncatedPrior,
          buildUserMessage(`${contextBlock}\n\n${userMessage}${attachmentTextBlock}`, imageAttachments),
        ];
      }

      // ── Domain blueprint injection (Phase 1: hybrid keyword + LLM tiebreak)
      // Only for fresh empty-project turns (scratch builds). Selects the best-
      // matching app archetype from the registry and injects a compact
      // blueprint into the iter-0 system prompt so the agent builds on top of
      // a real, opinionated foundation instead of inventing a generic shell.
      let domainHint: string | undefined;
      if (isEmptyProject && resumedHistory.length === 0) {
        try {
          const kw = matchDomainByKeyword(userMessage);
          let chosen: DomainTemplate = kw.domain;
          if (kw.ambiguous) {
            // Pick the top 4 keyword candidates and ask the configured model to disambiguate.
            const text = " " + userMessage.toLowerCase() + " ";
            const candidates = DOMAINS
              .map((d) => ({
                d,
                s: d.keywords.reduce(
                  (n, k) => n + (text.includes(k.toLowerCase()) ? 1 : 0),
                  0,
                ),
              }))
              .filter((x) => x.s > 0)
              .sort((a, b) => b.s - a.s)
              .slice(0, 4)
              .map((x) => x.d);
            chosen = await classifyDomainWithLLM(
              userMessage,
              candidates.length > 0 ? candidates : DOMAINS.slice(0, 8),
              async (sys, usr) => {
                const r = await fetch(GATEWAY, {
                  method: "POST",
                  headers: {
                    Authorization: `Bearer ${Deno.env.get("OPENROUTER_API_KEY")}`,
                    "Content-Type": "application/json",
                    "HTTP-Referer": "https://lovable.dev",
                    "X-Title": "Lovable Agent",
                  },
                  body: JSON.stringify({
                    model,
                    messages: [
                      { role: "system", content: sys },
                      { role: "user", content: usr },
                    ],
                    temperature: 0,
                    max_tokens: 16,
                  }),
                });
                const j = await r.json();
                return j?.choices?.[0]?.message?.content ?? "";
              },
            );
          }
          domainHint = renderDomainHint(chosen) + renderDomainSnippetIndex(chosen.id);
          ctx.matchedDomainId = chosen.id;
          console.log(
            `[ai-agent] domain matched: ${chosen.id} (kw_conf=${kw.confidence.toFixed(2)}, ambiguous=${kw.ambiguous})`,
          );
        } catch (e) {
          console.warn("[ai-agent] domain match failed, falling back:", e);
        }
      }

      try {
        // Classify the user's intent ONCE — drives tool subsetting per iter.
        const intent = classifyIntent(userMessage);
        const forcedCategories = new Set<string>();
        console.log(
          `[ai-agent] intent: backend=${intent.backend} deps=${intent.deps} debug=${intent.debug} destructive=${intent.destructive} ambiguous=${intent.ambiguous} uiOnly=${intent.uiOnly}`,
        );

        // ── Priority 3: Context block lifecycle ─────────────────────────
        // The big context block (file tree + memory + error history) was
        // injected into the first user message of this turn. It can be
        // 2-5k tokens and gets re-sent on every iteration. After the model
        // has had a few iterations to absorb it, we replace that first user
        // message with a slim stub and append a fresh DELTA refresh listing
        // only what changed (new files written, new auto-heal issues seen).
        // This keeps the model oriented without paying the full block cost
        // on every middle iteration.
        const isFreshTurn = resumedHistory.length === 0;
        const firstUserIdx = conversation.length - 1; // last entry pushed
        const originalFirstUser = isFreshTurn ? conversation[firstUserIdx] : null;
        let contextStripped = false;
        let lastRefreshedFileCount = 0;
        const REFRESH_EVERY = 3;

        for (let iter = 0; iter < MAX_LOOP_ITERATIONS; iter++) {
          send({ type: "iteration", n: iter + 1 });

          const toolsForIter = selectTools(intent, iter, ctx, forcedCategories);

          // Per-iter system prompt (Priority 2): full guidance only on iter 0;
          // middle iters carry just CORE+MEMORY; only re-add FINAL_FORMAT in
          // the last few iters so wrap-up rules are present.
          // IMPORTANT: keep this DETERMINISTIC (function of `iter` only) so the
          // system prompt prefix stays byte-identical across mid-iters → Claude
          // cache_control prefix stays valid → cache_read_input_tokens > 0.
          // Previously we flipped on `filesChanged.length > 0 && iter >= 2`,
          // which broke the cache prefix mid-loop and forced full re-billing.
          const finalLikely = iter >= MAX_LOOP_ITERATIONS - 3;
          conversation[0] = {
            role: "system",
            content: buildSystemPrompt({
              iter,
              isEmpty: isEmptyProject,
              finalLikely,
              domainHint,
              hasAttachments: Array.isArray(ctx.attachments) && ctx.attachments.length > 0,
            }),
          };

          // Priority 3: At iter==REFRESH_EVERY, strip the original context
          // block from the first user message (model has seen it 3 times,
          // it's in attention now). At every multiple of REFRESH_EVERY
          // thereafter, append a small delta refresh if anything changed.
          if (
            isFreshTurn &&
            originalFirstUser &&
            iter > 0 &&
            iter % REFRESH_EVERY === 0
          ) {
            if (!contextStripped) {
              conversation[firstUserIdx] = {
                role: "user",
                content:
                  `[Context block (file tree + memory + error history) shown earlier in this turn — trimmed to save tokens. The original request follows.]\n\n${userMessage}`,
              };
              contextStripped = true;
              console.log(`[ai-agent] iter ${iter}: stripped context block from first user message`);
            }
            // Build a delta of files changed since last refresh.
            const newChanges = ctx.filesChanged.slice(lastRefreshedFileCount);
            if (newChanges.length > 0) {
              const lines = newChanges
                .slice(0, 30)
                .map((c) => `  • ${c.action}: ${c.path}`);
              const more = newChanges.length > 30 ? `\n  … +${newChanges.length - 30} more` : "";
              conversation.push({
                role: "user",
                content:
                  `[Context refresh — files changed since the last refresh (${newChanges.length} total):\n${lines.join("\n")}${more}]`,
              });
              lastRefreshedFileCount = ctx.filesChanged.length;
              console.log(`[ai-agent] iter ${iter}: injected delta refresh (${newChanges.length} file changes)`);
            }
          }



          // Stream this iteration so token-level deltas reach the UI as the
          // model thinks. We still aggregate the full message at the end so
          // the rest of the loop (tool execution, history bookkeeping) sees
          // the same shape it did before.
          let activeModel = model;
          let resp = await callLLM(conversation, OPENROUTER_API_KEY, activeModel, true, toolsForIter);

          if (!resp.ok && /^x-ai\/grok-4\.1-fast$/i.test(activeModel)) {
            const txt = await resp.text().catch(() => "");
            console.error("Grok gateway error, falling back:", resp.status, txt);
            send({ type: "thinking", text: "Grok did not start reliably, switching executor model…" });
            activeModel = GROK_FALLBACK_MODEL;
            resp = await callLLM(conversation, OPENROUTER_API_KEY, activeModel, true, toolsForIter);
          }

          if (resp.status === 429) {
            send({
              type: "error",
              message: "Rate limit reached. Please wait a moment and try again.",
            });
            break;
          }
          if (resp.status === 402) {
            send({
              type: "error",
              message:
                "AI credits exhausted. Top up at Lovable workspace settings.",
            });
            break;
          }
          if (!resp.ok) {
            const txt = await resp.text();
            console.error("LLM gateway error:", resp.status, txt);
            send({ type: "error", message: `AI gateway error (${resp.status})` });
            break;
          }

          let textContent = "";
          let toolCalls: any[] = [];
          try {
            let sawVisibleOutput = false;
            const assembled = await consumeLLMStream(resp, (delta) => {
              // Each delta is a small chunk; the UI appends them in order.
              sawVisibleOutput = true;
              send({ type: "thinking", text: delta });
            }, (elapsedMs) => {
              send({
                type: "thinking",
                text: sawVisibleOutput
                  ? "\nStill waiting for the model to continue…"
                  : `Waiting for ${activeModel} to start code generation (${Math.round(elapsedMs / 1000)}s)…`,
              });
            }, { firstEventTimeoutMs: LLM_FIRST_EVENT_TIMEOUT_MS, idleNoticeMs: LLM_IDLE_NOTICE_MS });
            textContent = assembled.content;
            toolCalls = assembled.tool_calls;
          } catch (streamErr: any) {
            if (/^x-ai\/grok-4\.1-fast$/i.test(activeModel) && /No model stream events/i.test(String(streamErr?.message ?? ""))) {
              send({ type: "thinking", text: "Grok stayed silent, switching executor model…" });
              activeModel = GROK_FALLBACK_MODEL;
              const retryResp = await callLLM(conversation, OPENROUTER_API_KEY, activeModel, true, toolsForIter);
              if (retryResp.ok) {
                let sawRetryOutput = false;
                const retryAssembled = await consumeLLMStream(retryResp, (delta) => {
                  sawRetryOutput = true;
                  send({ type: "thinking", text: delta });
                }, (elapsedMs) => {
                  send({ type: "thinking", text: sawRetryOutput ? "\nStill waiting for the model to continue…" : `Waiting for ${activeModel} to start code generation (${Math.round(elapsedMs / 1000)}s)…` });
                }, { firstEventTimeoutMs: LLM_FIRST_EVENT_TIMEOUT_MS, idleNoticeMs: LLM_IDLE_NOTICE_MS });
                textContent = retryAssembled.content;
                toolCalls = retryAssembled.tool_calls;
              } else {
                const txt = await retryResp.text().catch(() => "");
                console.error("Fallback gateway error:", retryResp.status, txt);
                send({ type: "error", message: `AI gateway error (${retryResp.status})` });
                break;
              }
            } else {
            console.error("stream consume error:", streamErr);
            send({
              type: "error",
              message: `AI stream interrupted: ${streamErr?.message || "unknown"}`,
            });
            break;
            }
          }

          // No tool calls → agent thinks it's done. Run ONE final full-project
          // validation as a safety net. If issues remain and we still have
          // self-heal budget, force one more iteration.
          if (toolCalls.length === 0) {
            if (ctx.filesChanged.length > 0 && autoHealAttempts < MAX_AUTO_HEAL) {
              const finalCheck = await validateProject(ctx);
              // Filter out suppressed files (likely false positives that we
              // already tried to fix repeatedly).
              const liveIssues = finalCheck.issues.filter(
                (i) => !suppressedFiles.has(i.path),
              );
              if (!finalCheck.ok && liveIssues.length > 0) {
                // Bump per-file counter; suppress files that hit the cap.
                for (const i of liveIssues) {
                  const next = (perFileHealCount.get(i.path) ?? 0) + 1;
                  perFileHealCount.set(i.path, next);
                  if (next >= MAX_AUTO_HEAL) {
                    suppressedFiles.add(i.path);
                    console.log(
                      `[ai-agent] suppressing validator for ${i.path} after ${next} failed heal attempts (likely false positive)`,
                    );
                  }
                }
                autoHealAttempts++;
                const issueText = liveIssues
                  .slice(0, 12)
                  .map((i) => {
                    const sev = i.severity === "warn" ? "⚠️" : "❌";
                    const hint = i.hint ? `\n   → ${i.hint}` : "";
                    return `${sev} ${i.path}: ${i.problem}${hint}`;
                  })
                  .join("\n");
                send({
                  type: "auto_verify",
                  ok: false,
                  checked: finalCheck.checked,
                  issue_count: liveIssues.length,
                  attempt: autoHealAttempts,
                  final: true,
                  issues: liveIssues.slice(0, 12).map((i) => ({
                    path: i.path,
                    problem: i.problem,
                    severity: i.severity,
                  })),
                });
                conversation.push({ role: "assistant", content: textContent });
                conversation.push({
                  role: "user",
                  content:
                    `[Final validation failed (attempt ${autoHealAttempts}/${MAX_AUTO_HEAL}). ` +
                    `${liveIssues.length} issue(s) across the project:\n\n${issueText}\n\n` +
                    `Fix these now with write_file before finishing. Do NOT write a final summary yet.]`,
                });
                continue;
              }
            }
            conversation.push({ role: "assistant", content: textContent });
            send({
              type: "done",
              summary: textContent,
              files_changed: ctx.filesChanged,
            });
            break;
          }

          // Push the assistant's tool-call message into the conversation
          // EXACTLY as the LLM returned it (required by the OpenAI tool-calling
          // spec — tool results must reference these tool_call ids).
          conversation.push({
            role: "assistant",
            content: textContent || null,
            tool_calls: toolCalls,
          });

          // Pre-compute call ids + parsed args so we can fire the safe ones
          // in parallel. ask_user is the only tool that pauses the loop, so
          // it MUST run alone — if any tool call in this batch is ask_user,
          // fall back to sequential execution to preserve correctness.
          const prepared = toolCalls.map((tc) => {
            const callId: string = tc.id ?? crypto.randomUUID();
            const fnName: string = tc.function?.name ?? "";
            let args: any = {};
            try {
              args = JSON.parse(tc.function?.arguments ?? "{}");
            } catch (e) {
              console.error("tool args parse error", e, tc.function?.arguments);
            }
            return { tc, callId, fnName, args };
          });

          // Abort pathological single-turn write floods before executing them.
          // This catches the exact failure mode where the model outputs many
          // bulk_write_files calls, then the user sees only loading/spam until
          // the outer V2 watchdog eventually reports a stall.
          const writePrepared = prepared.filter((p) => p.fnName === "write_file" || p.fnName === "bulk_write_files");
          const bulkPrepared = prepared.filter((p) => p.fnName === "bulk_write_files");
          const fileWriteCountThisBatch = writePrepared.reduce((sum, p) => {
            if (p.fnName === "write_file") return sum + 1;
            return sum + (Array.isArray(p.args?.files) ? p.args.files.length : 0);
          }, 0);
          if (
            writePrepared.length > MAX_WRITE_TOOL_CALLS_PER_TURN ||
            bulkPrepared.length > MAX_BULK_WRITE_CALLS_PER_TURN ||
            fileWriteCountThisBatch > MAX_FILE_WRITES_PER_TURN
          ) {
            const msg = `Stopped: the model attempted ${writePrepared.length} write tool calls (${bulkPrepared.length} bulk_write_files, ${fileWriteCountThisBatch} files) in one turn. This is a runaway bulk-write loop, so no more writes were executed. Please retry with a smaller scope or a stronger model.`;
            console.warn(`[ai-agent] ${msg}`);
            send({ type: "error", message: msg });
            break;
          }

          // UI noise guard: models sometimes call read_file for the same path
          // repeatedly (or several times in one batch). The LLM still gets a
          // valid tool result for every tool_call_id, but the timeline only
          // shows the first visible read per path so users don't see spam.
          const visibleToolIds = new Set<string>();
          const batchReadPaths = new Set<string>();
          let hasDuplicateReadPath = false;
          for (const p of prepared) {
            if (p.fnName !== "read_file" || typeof p.args?.path !== "string") {
              visibleToolIds.add(p.callId);
              continue;
            }
            const norm = normalizePath(p.args.path);
            if (batchReadPaths.has(norm)) hasDuplicateReadPath = true;
            const alreadyRead = ctx.readCache.has(norm) || batchReadPaths.has(norm);
            if (!alreadyRead) visibleToolIds.add(p.callId);
            batchReadPaths.add(norm);
          }

          // Escalation: if the model invoked any tool whose category was NOT
          // exposed this iteration, add that category to `forcedCategories`
          // so subsequent iterations include it. Belt-and-braces — should
          // rarely fire because we filter the tools list, but covers
          // edge-cases where the model hallucinates an aliased tool name.
          for (const p of prepared) {
            const cat = TOOL_CATEGORY[p.fnName];
            if (cat && !forcedCategories.has(cat)) {
              const exposed = toolsForIter.some((t) => t.function.name === p.fnName);
              if (!exposed) {
                forcedCategories.add(cat);
                console.log(`[ai-agent] escalating tool category "${cat}" (model called ${p.fnName})`);
              }
            }
          }

          // Any tool that pauses the loop must run alone (ask_user, request_file_upload,
          // request_confirmation — and the secret_request/delete pause channels too).
          const PAUSING_TOOLS = new Set([
            "ask_user",
            "request_file_upload",
            "request_confirmation",
            "request_secret",
            "delete_secret",
          ]);
          const hasAskUser = prepared.some((p) => PAUSING_TOOLS.has(p.fnName));
          let pausedForUser = false;

          if (!hasAskUser && prepared.length > 1 && !hasDuplicateReadPath) {
            // Parallel path — emit all tool_call events first so the UI
            // shows every pending row, then run them concurrently.
            for (const p of prepared) {
              if (visibleToolIds.has(p.callId)) {
                send({ type: "tool_call", id: p.callId, name: p.fnName, args: p.args });
              }
            }
            const results = await Promise.all(
              prepared.map((p) => execTool(p.fnName, p.args, ctx, p.callId)),
            );
            for (let i = 0; i < prepared.length; i++) {
              const p = prepared[i];
              const { result } = results[i];
              if (visibleToolIds.has(p.callId)) {
                send({ type: "tool_result", id: p.callId, name: p.fnName, result });
              }
              conversation.push({
                role: "tool",
                tool_call_id: p.callId,
                content: JSON.stringify(result),
              });
              if (p.fnName === "write_file" && (result as any)?.success) {
                send({
                  type: "file_changed",
                  path: (result as any).path,
                  action: (result as any).action,
                });
              }
              if (p.fnName === "bulk_write_files" && (result as any)?.success && Array.isArray((result as any).files)) {
                for (const f of (result as any).files) send({ type: "file_changed", path: f.path, action: f.action });
              }
              if (p.fnName === "write_memory" && (result as any)?.saved) {
                send({ type: "memory_updated", key: (result as any).key });
              }
            }
          } else {
            // Sequential path — preserves ask_user pause semantics.
            for (const p of prepared) {
              if (visibleToolIds.has(p.callId)) {
                send({ type: "tool_call", id: p.callId, name: p.fnName, args: p.args });
              }
              const { result, askUser } = await execTool(
                p.fnName,
                p.args,
                ctx,
                p.callId,
              );
              if (visibleToolIds.has(p.callId)) {
                send({ type: "tool_result", id: p.callId, name: p.fnName, result });
              }
              conversation.push({
                role: "tool",
                tool_call_id: p.callId,
                content: JSON.stringify(result),
              });
              if (p.fnName === "write_file" && (result as any)?.success) {
                send({
                  type: "file_changed",
                  path: (result as any).path,
                  action: (result as any).action,
                });
              }
              if (p.fnName === "bulk_write_files" && (result as any)?.success && Array.isArray((result as any).files)) {
                for (const f of (result as any).files) send({ type: "file_changed", path: f.path, action: f.action });
              }
              if (p.fnName === "write_memory" && (result as any)?.saved) {
                send({ type: "memory_updated", key: (result as any).key });
              }
              if (askUser && ctx.pendingAsk) {
                send({
                  type: "ask_user",
                  id: ctx.pendingAsk.id,
                  question: ctx.pendingAsk.question,
                  options: ctx.pendingAsk.options,
                  allow_other: ctx.pendingAsk.allow_other,
                });
                pausedForUser = true;
                break;
              }
            }
          }

          if (pausedForUser) {
            // Echo the full conversation (minus system prompt) so the client
            // can pass it back verbatim on resume. This preserves all
            // tool_call_ids and prevents the LLM from "forgetting" what it
            // already did or asking the same question twice.
            const historyEcho = conversation.slice(1);
            console.log(
              `[ai-agent] PAUSED for ask_user, echoing ${historyEcho.length} messages`,
            );
            send({
              type: "paused",
              reason: "ask_user",
              files_changed: ctx.filesChanged,
              history: historyEcho,
            });
            break;
          }

          // ── Auto-verify written files (silent self-heal) ───────────────
          const writtenThisTurn = prepared
            .flatMap((p) => p.fnName === "write_file"
              ? [p.args?.path]
              : p.fnName === "bulk_write_files" && Array.isArray(p.args?.files)
              ? p.args.files.map((f: any) => f?.path)
              : [])
            .filter((x): x is string => typeof x === "string");

          // Track per-file write count and abort runaway loops where the LLM
          // keeps re-writing the same file (truncated output / endless retry).
          let runawayFile: string | null = null;
          for (const path of writtenThisTurn) {
            const next = (perFileWriteCount.get(path) ?? 0) + 1;
            perFileWriteCount.set(path, next);
            if (next > MAX_WRITES_PER_FILE) runawayFile = path;
          }
          if (runawayFile) {
            const msg = `Stopped: the model rewrote ${runawayFile} ${perFileWriteCount.get(runawayFile)} times without progress. The file output is likely being truncated. Try a smaller scope, or split the file.`;
            console.warn(`[ai-agent] ${msg}`);
            send({ type: "error", message: msg });
            break;
          }

          // Global rotation guard — increments on EVERY turn that wrote any
          // file. Reset when validator returns ok. If we exceed the cap, abort
          // with an actionable error instead of letting the loop spin.
          const wroteAnyFile = writtenThisTurn.length > 0;
          if (wroteAnyFile) {
            consecutiveBulkWriteTurns++;
            // Only trigger "repeated file set" abort when we've seen the SAME
            // group rewritten multiple times — not just twice on a small set.
            // Requires: 3+ files in the turn AND every file rewritten 3+ times.
            const repeatedFileSet = writtenThisTurn.length >= 3 &&
              writtenThisTurn.every((path) => (perFileWriteCount.get(path) ?? 0) >= 3);
            if (consecutiveBulkWriteTurns > MAX_CONSECUTIVE_BULK_WRITES || repeatedFileSet) {
              const rotated = [...new Set(writtenThisTurn)].slice(0, 5).join(", ");
              const reason = repeatedFileSet
                ? "rewrote the same file set repeatedly after type-checking"
                : `performed ${consecutiveBulkWriteTurns} consecutive write turns without the project validating cleanly`;
              const msg = `Stopped: the model ${reason} (rotating through: ${rotated}) using ${activeModel}. This is a repair loop. Try a smaller scope or switch model.`;
              console.warn(`[ai-agent] ${msg}`);
              send({ type: "error", message: msg });
              break;
            }
          }

          if (writtenThisTurn.length > 0 && autoHealAttempts < MAX_AUTO_HEAL) {
            // ── Phase 7: Self-Healing — apply deterministic auto-fixes
            // BEFORE asking the LLM to repair. This handles the most common
            // failure modes (missing imports, @/ aliases, missing default
            // export) without burning a costly LLM round-trip.
            let autoFixed: AutoFix[] = [];
            try {
              const af = await autoFixBatch(ctx, writtenThisTurn);
              autoFixed = af.fixes;
              if (autoFixed.length > 0) {
                console.log(
                  `[ai-agent] auto-fix applied ${autoFixed.length} repair(s) across ${af.changedPaths.length} file(s):\n${
                    autoFixed.map((f) => `  ✓ ${f.path}: ${f.fix}`).join("\n")
                  }`,
                );
                send({
                  type: "auto_fix",
                  count: autoFixed.length,
                  changed_paths: af.changedPaths,
                  fixes: autoFixed.slice(0, 20),
                });
              }
            } catch (afErr) {
              console.warn("[ai-agent] auto-fix engine failed:", afErr);
            }

            const v = await validateProject(ctx, writtenThisTurn);
            // Drop issues for files we've already given up on (false positives).
            const liveIssues = v.issues.filter((i) => !suppressedFiles.has(i.path));
            if (!v.ok && liveIssues.length > 0) {
              for (const i of liveIssues) {
                const next = (perFileHealCount.get(i.path) ?? 0) + 1;
                perFileHealCount.set(i.path, next);
                if (next >= MAX_AUTO_HEAL) {
                  suppressedFiles.add(i.path);
                  console.log(
                    `[ai-agent] suppressing validator for ${i.path} after ${next} failed heal attempts (likely false positive)`,
                  );
                }
              }
              autoHealAttempts++;
              const issueText = liveIssues
                .slice(0, 12)
                .map((i) => {
                  const sev = i.severity === "warn" ? "⚠️" : "❌";
                  const hint = i.hint ? `\n   → ${i.hint}` : "";
                  return `${sev} ${i.path}: ${i.problem}${hint}`;
                })
                .join("\n");

              // Pull recent runtime errors and translate to actionable hints.
              let runtimeHintBlock = "";
              try {
                const { data: recentErrs } = await ctx.supabase
                  .from("project_error_history")
                  .select("file_path, error_message")
                  .eq("project_id", ctx.projectId)
                  .order("created_at", { ascending: false })
                  .limit(5);
                const hints: string[] = [];
                for (const e of (recentErrs ?? []) as any[]) {
                  const hint = classifyRuntimeError(e.error_message);
                  if (hint) hints.push(`  • ${(e.file_path || "?")}: ${hint}`);
                }
                if (hints.length > 0) {
                  runtimeHintBlock =
                    "\n\nRuntime/console errors detected — actionable hints:\n" +
                    hints.join("\n");
                }
              } catch (_) { /* non-fatal */ }

              const fixedBlock = autoFixed.length > 0
                ? `\n\n✅ Auto-fix engine already applied ${autoFixed.length} repair(s):\n${
                    autoFixed.slice(0, 8).map((f) => `  • ${f.path}: ${f.fix}`).join("\n")
                  }\n(These are saved — do not re-do them.)`
                : "";

              // Log full issue list so we can debug repair-loop causes from edge logs.
              console.log(
                `[ai-agent] auto-verify FAILED attempt=${autoHealAttempts}/${MAX_AUTO_HEAL} model=${activeModel} issues=${liveIssues.length}:\n${issueText}`,
              );
              send({
                type: "auto_verify",
                ok: false,
                checked: v.checked,
                issue_count: liveIssues.length,
                attempt: autoHealAttempts,
                auto_fixes_applied: autoFixed.length,
                issues: liveIssues.slice(0, 12).map((i) => ({
                  path: i.path,
                  problem: i.problem,
                  severity: i.severity,
                })),
              });
              conversation.push({
                role: "user",
                content:
                  `[Auto-verify failed (attempt ${autoHealAttempts}/${MAX_AUTO_HEAL}). ` +
                  `${liveIssues.length} issue(s) remaining in files you just wrote:\n\n${issueText}` +
                  `${fixedBlock}${runtimeHintBlock}\n\n` +
                  `Read the affected file(s) if needed, then fix all REMAINING issues with write_file/edit_file. ` +
                  `Do NOT write a final summary until validation passes.]`,
              });
              continue;
            } else {
              // Validation green — reset the consecutive-write counter so the
              // next batch of legitimate writes isn't punished.
              consecutiveBulkWriteTurns = 0;
              send({
                type: "auto_verify",
                ok: true,
                checked: v.checked,
                issue_count: 0,
                auto_fixes_applied: autoFixed.length,
              });
            }
          }

          if (iter === MAX_LOOP_ITERATIONS - 1) {
            send({
              type: "error",
              message: `Agent loop hit the safety limit of ${MAX_LOOP_ITERATIONS} iterations without finishing.`,
            });
            break; // defensive — ensure we exit even if loop condition changes later
          }
        }
      } catch (err: any) {
        console.error("agent loop error:", err);
        send({ type: "error", message: err?.message ?? "Agent error" });
      } finally {
        __closed = true;
        try { controller.close(); } catch { /* already closed by client */ }
      }
    },
    cancel() {
      // Client aborted (refresh / tab close). Flag so in-flight send() calls
      // become no-ops instead of throwing.
      __closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      ...corsHeaders,
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
});
