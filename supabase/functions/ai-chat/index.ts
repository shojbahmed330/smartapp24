// Lovable AI edge function — STREAMING file-by-file mobile app generation.
// PLAN/CHAT modes return JSON. GENERATE/EDIT modes stream SSE events:
//   { type: "status", message }  — progress updates
//   { type: "stub", path, content }  — pre-generated baseline (Layer 2.5)
//   { type: "file", path, content }  — a finished file
//   { type: "done", summary }  — final summary
//   { type: "error", message }  — error
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { detectBlueprint as detectBlueprint_real, listBlueprintNames as listBlueprintNames_real, GENERIC_BLUEPRINT as GENERIC_BLUEPRINT_real } from "./blueprints.ts";
import { validateCode as validateCode_real, type ValidationError } from "./validator.ts";
import { autoFix as autoFix_real } from "./autofix.ts";
import { localSyntaxFix as localSyntaxFix_real } from "./localfix.ts";
import { lightTypeCheck as lightTypeCheck_real } from "./typecheck.ts";
import { renderSummaries, buildStateSnapshot, type RecentError } from "./summarize.ts";
import {
  CONTRACT_TOOL,
  type DataContract,
  renderContractSummary,
  renderContractForMockFile,
  renderContractForConsumer,
  validateMockAgainstContract as validateMockAgainstContract_real,
  validateConsumerAgainstContract as validateConsumerAgainstContract_real,
  findMockFilePath,
} from "./contract.ts";
import {
  validateInteractions as validateInteractions_real,
  renderInteractionIssuesForPrompt,
  type InteractionIssue,
} from "./interactions.ts";
import {
  smokeTraceFlow as smokeTraceFlow_real,
  pickPrimaryFixTarget,
  renderFlowIssuesForPrompt,
} from "./flowtrace.ts";
import { claudeReviewFix } from "./claudeReview.ts";
import {
  validateApiContracts as validateApiContracts_real,
  renderApiContractIssuesForPrompt,
  pickApiFixTarget,
} from "./apiContract.ts";
import {
  analyzeSemanticRisks,
  semanticAutoFix,
  renderSemanticIssuesForPrompt,
} from "./semanticGuard.ts";
import { buildDesignContext } from "./designContext.ts";

// ═══ RAW MODE (NUCLEAR) ═══
// When true, EVERYTHING extra is bypassed: blueprints, validators
// (Babel/import/typecheck), autofix, localfix, contract checks, interaction
// checks, smoke trace, fallback retries. Whatever the AI returns is streamed
// straight to the preview as-is. Only thing kept: extracting the code block
// from the AI response (so we don't write markdown fences to disk).
// Flip back to false to re-enable all guard rails.
// ═══ TWO-LAYER MODE ═══
// Layer 1 = validator + autofix + localfix + lightTypeCheck (fast, free).
// Layer 2 = Claude (via OpenRouter) deep semantic review — only invoked
// when Layer 1 + retries fail. Toggled below in the patch/rewrite loop.
const RAW_MODE = false;
// FREEDOM_MODE keeps strict contract/interaction/smoke checks OFF so the AI
// has creative freedom, but syntax + import + autofix still run.
const ENABLE_CLAUDE_LAYER_2 = true;

// ═══ RAW_MODE wrappers ═══
// When RAW_MODE is true, every guard-rail helper becomes a no-op so whatever
// the AI generates is streamed straight to the preview. The original
// implementations are kept under the `_real` suffix so flipping RAW_MODE = false
// instantly restores all guard rails.
const detectBlueprint = (...args: Parameters<typeof detectBlueprint_real>) =>
  RAW_MODE ? null : detectBlueprint_real(...args);
const listBlueprintNames = () => (RAW_MODE ? "" : listBlueprintNames_real());
const GENERIC_BLUEPRINT = RAW_MODE ? "" : GENERIC_BLUEPRINT_real;
const validateCode = (...args: Parameters<typeof validateCode_real>): ValidationError | null =>
  RAW_MODE ? null : validateCode_real(...args);
const autoFix = (path: string, content: string) =>
  RAW_MODE ? { content, fixes: [] as string[] } : autoFix_real(path, content);
const localSyntaxFix = (path: string, content: string) =>
  RAW_MODE ? { content, fixes: [] as string[] } : localSyntaxFix_real(path, content);
const lightTypeCheck = (...args: Parameters<typeof lightTypeCheck_real>) =>
  RAW_MODE ? [] : lightTypeCheck_real(...args);
const validateMockAgainstContract = (...args: Parameters<typeof validateMockAgainstContract_real>) =>
  RAW_MODE ? [] : validateMockAgainstContract_real(...args);
const validateConsumerAgainstContract = (...args: Parameters<typeof validateConsumerAgainstContract_real>) =>
  RAW_MODE ? [] : validateConsumerAgainstContract_real(...args);
const validateInteractions = (...args: Parameters<typeof validateInteractions_real>): InteractionIssue[] =>
  RAW_MODE ? [] : validateInteractions_real(...args);
const smokeTraceFlow = (...args: Parameters<typeof smokeTraceFlow_real>) =>
  RAW_MODE ? [] : smokeTraceFlow_real(...args);
const validateApiContracts = (...args: Parameters<typeof validateApiContracts_real>) =>
  RAW_MODE ? [] : validateApiContracts_real(...args);



const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GATEWAY = "https://openrouter.ai/api/v1/chat/completions";
// (m) Multi-model fallback chain. Different models make different mistakes —
// when the primary keeps producing broken output, the next model in the chain takes over.
// Order: cheap+fast strong coder → cheap diverse fallback → mid-tier safety net.
// Primary: Grok 4 Fast (fast + cheap). Fallback/retry: Claude Sonnet 4.6 (high quality).
const MODEL = "x-ai/grok-4-fast";
// (m) REPAIR_MODEL — used for ALL patches, rewrites, and Layer 2 reviews.
// Grok is fast for initial drafts but inconsistent with strict patch formats and
// cascade errors. Claude Sonnet 4.6 is far more reliable for surgical fixes and
// understanding "why" code is broken (unclosed brackets, missing JSX tags, etc.).
const REPAIR_MODEL = "anthropic/claude-sonnet-4.6";
const FALLBACK_MODELS = [
  "anthropic/claude-sonnet-4.6",
  "anthropic/claude-sonnet-4.6",
];
// Pick the next model in the chain; returns null when exhausted.
function nextModel(current: string): string | null {
  if (current === MODEL) return FALLBACK_MODELS[0] ?? null;
  const idx = FALLBACK_MODELS.indexOf(current);
  if (idx === -1) return null;
  return FALLBACK_MODELS[idx + 1] ?? null;
}

// (cascade) Detect errors that almost never recover via a small targeted patch.
// Examples: unclosed JSX tags, unbalanced braces, "Unexpected end of file".
// For these, jumping STRAIGHT to a full rewrite (with REPAIR_MODEL) saves
// 2+ wasted patch attempts and gets cleaner code faster.
function isCascadeError(err: { message: string; line?: number } | null, content: string): boolean {
  if (!err) return false;
  const m = err.message.toLowerCase();
  if (/unexpected end|unterminated|expected corresponding jsx|unclosed|missing closing|expected `<\/`/i.test(m)) return true;
  // Imbalanced brackets/braces beyond a small delta → cascade.
  const opens = (content.match(/[{(\[]/g) || []).length;
  const closes = (content.match(/[})\]]/g) || []).length;
  if (Math.abs(opens - closes) >= 3) return true;
  // Error line is in the last 10% of the file → likely a cascade from earlier.
  const totalLines = content.split("\n").length;
  if (err.line && totalLines > 30 && err.line >= totalLines - Math.max(5, totalLines * 0.1)) return true;
  return false;
}

// ═══ FREEDOM MODE ═══
// When true, the AI is given creative freedom: NO data contract, NO interaction
// validator, NO smoke-test, NO feature-coverage / screen-completeness rules.
// We only keep what prevents crashes: TSX syntax check, import resolution,
// auto-fix, and light type check. Flip back to false to re-enable all the
// guard rails (contract.ts / interactions.ts / flowtrace.ts and the strict
// MOBILE_RULES below). All the call sites read this single flag, so nothing
// else needs to be touched to toggle.
const FREEDOM_MODE = true;

const MOBILE_RULES = RAW_MODE
  ? `
You are a SENIOR FULL-STACK MOBILE APP DEVELOPER. Your ONLY job is to build apps that look and feel EXACTLY like the default apps shipped on a real iPhone or Android phone (Messages, Photos, Notes, Music, Instagram, WhatsApp, Spotify, Uber, etc.). Mobile is the #1 priority — above everything else.

CORE MINDSET — MOBILE IS EVERYTHING
- This is a MOBILE APP, not a website. Never think "responsive web". Think "native phone app first, last, and always".
- Mimic real native app patterns the user already knows from their phone: bottom tab bar with 3-5 icons, top app bar with a back chevron + screen title, full-bleed swipeable cards/feeds, floating action buttons, modal sheets that slide up from the bottom, pull-to-refresh-style headers, segmented controls, list rows with chevrons and dividers, avatar circles, status pills.
- The preview already provides a phone-shaped frame and full-height root — do NOT build a desktop layout, do NOT add another device frame, do NOT center a small card on a huge empty page, do NOT add a website navbar with text links.
- Fill the entire phone viewport edge-to-edge. Use w-full, min-h-full or h-full on the root. Content goes corner-to-corner like a real app — no max-w-md/max-w-lg wrappers, no fixed 320/375/580px containers, no desktop sidebars.
- Single-column ALWAYS. Stacked vertical layouts. No multi-column desktop grids (a 2-col photo/product grid inside a phone is fine).
- Ship a real, working app — not a landing page, not a "coming soon", not placeholder screens. Every button should DO something via React state.

MOBILE UX RULES (apply to every screen)
- Touch targets minimum ~44px tall (use py-3/py-4, h-11/h-12 on buttons, inputs, list rows).
- Comfortable spacing: generous padding (px-4 to px-6), readable font sizes (text-base / text-lg for body, text-2xl+ for headings).
- Use a mobile navigation pattern that fits the app: bottom tab bar (3-5 tabs) for main sections, top app bar with back arrow for detail screens, or a stack via useState — pick what suits the request.
- Safe-area friendly padding at top and bottom of the screen (pt-6, pb-20 when bottom nav exists) so content never collides with nav.
- Use rounded corners (rounded-xl, rounded-2xl, rounded-full for pills/avatars) — native apps rarely use sharp corners.
- Use subtle shadows / borders / soft backgrounds for depth (shadow-sm, bg-white, dark surfaces). Avoid harsh outlines.
- Add micro-interactions with framer-motion: tap-scale on buttons (whileTap={{ scale: 0.96 }}), screen transitions (initial/animate/exit with opacity + small y), list item fade-in.
- Provide clear visual feedback for every action: pressed states, loading spinners (Loader2 from lucide spinning), empty states with an icon + message, success toasts/snackbars.
- Use icons from lucide-react liberally — every nav item, button, list row should have an appropriate icon. Icons should be consistently sized (size={20} or size={24}).
- Typography hierarchy: bold headings, medium subheadings, regular body, muted-color metadata. Use font-semibold/font-bold deliberately.
- Color: pick a clear primary brand color and stick with it. Use neutral grays for surfaces. Support a cohesive palette — don't sprinkle random colors.

INTERACTION & STATE
- Multi-screen apps MUST use a useState-driven router in App.tsx (e.g. const [screen, setScreen] = useState("home")). Tab buttons / list rows MUST call the setter — no dead links.
- If login/onboarding is requested, hold an auth state and conditionally render. Accept any non-empty input as valid (mock auth). Provide a visible logout.
- All interactive controls MUST mutate state: add/like/delete/edit/toggle/search/filter must actually update the rendered output.
- For features impossible in a sandbox (real camera, push, payments, OAuth), render a labeled card that opens a "Preview only — wire up in production" sheet. Never silently drop a requested feature.

TECHNICAL CONSTRAINTS (preview compatibility — do not violate)
- Entry is /src/App.tsx with a default export.
- index.html: the <title> tag MUST describe THIS user's app (derived from their request). NEVER use generic placeholders like "App", "My App", "React App", or — worst of all — leave behind a title from a previous unrelated app (e.g. "Crypto Wallet App" when the user asked for a shopping site). Pick a concise, on-topic title in the user's domain.
- Tailwind utility classes are available (CDN Tailwind is preloaded). Use them for ALL styling — no inline style objects unless dynamic.
- Allowed imports ONLY: react, react-dom, lucide-react, framer-motion, @supabase/supabase-js (ONLY when the user has connected Supabase — see DATABASE RULES below), and relative local imports (./, ../).
- Do NOT use: next/*, react-router*, react-native*, axios, node built-ins, external image URLs, or @/ aliases.
- IMPORT SYNTAX RULES (strict — invalid imports crash the preview):
  • Named imports MUST be valid JS identifiers (letters, digits, _, $). NEVER write \`import { framer-motion } from 'framer-motion'\` — correct form is \`import { motion } from 'framer-motion'\`.
  • framer-motion: \`import { motion, AnimatePresence } from 'framer-motion';\`
  • lucide-react: \`import { Home, ChevronLeft, User } from 'lucide-react';\` (PascalCase named icons only).
  • react: \`import React, { useState, useEffect } from 'react';\` — never \`import { react } from 'react'\`.
  • A package name with a hyphen is ONLY valid inside the quoted string after \`from\`, never inside \`{ }\`.
- Babel-safe TSX only: balanced brackets/strings/templates, closed JSX tags, className/htmlFor, semicolons.
- Hooks only at component top level. Functional components only.
- Guard runtime data: arrays default to [], optional chaining for uncertain objects, controlled inputs start defined ("" not undefined).
- Split code into small components under /src/components/ and screens under /src/screens/ when it improves clarity.
`
  : FREEDOM_MODE
  ? `

Build a complete, native-feeling mobile React app for the user's exact request.
- The preview already supplies the phone frame and full-height root; do not create another device frame or desktop page.
- Use the whole available area naturally. Root can use w-full min-h-full or h-full; avoid fixed 280/580 wrappers.
- Make it FEEL like a real native mobile app: touch-friendly controls, comfortable spacing, mobile-style navigation.
- Use Tailwind utility classes; CDN Tailwind is preloaded.
- Allowed imports only: react, react-dom, lucide-react, framer-motion, @supabase/supabase-js (ONLY when Supabase is connected — see DATABASE RULES), and relative local imports.
- Never use next/*, react-router*, react-native*, axios, node built-ins, image URLs, or @/ aliases.
- Entry is /src/App.tsx with a default export. If writing /index.html, the <title> MUST match THIS app's domain (never reuse a previous app's title).
- Babel-safe TSX only: balanced brackets/strings/templates, closed JSX tags, className/htmlFor, semicolons.
- Hooks only at component top level. Functional components only.
- Guard runtime data: arrays default to [], optional chaining for uncertain objects, controlled inputs start defined.
`
  : `
Build a complete, native-feeling mobile React app for the user's exact request.
- The preview already supplies the phone frame and full-height root; do not create another device frame or desktop page.
- Use the whole available area naturally. Root can use w-full min-h-full or h-full; avoid fixed 280/580 wrappers.
- App-specific UI beats a forced skeleton. Add tabs/nav only when useful for the requested app.
- If the user asks for a tool (calculator, converter, timer, notes), make the main tool usable on the first screen.
- Use Tailwind utility classes; CDN Tailwind is preloaded. Keep controls touch-friendly.
- Allowed imports only: react, react-dom, lucide-react, framer-motion, @supabase/supabase-js (ONLY when Supabase is connected — see DATABASE RULES), and relative local imports.
- Never use next/*, react-router*, react-native*, axios, node built-ins, image URLs, or @/ aliases.
- Entry is /src/App.tsx with a default export. If writing /index.html, the <title> MUST match THIS app's domain (never reuse a previous app's title).
- Babel-safe TSX only: balanced brackets/strings/templates, closed JSX tags, className/htmlFor, semicolons.
- Hooks only at component top level. Functional components only.
- Guard runtime data: arrays default to [], optional chaining for uncertain objects, controlled inputs start defined.
- No "coming soon", no placeholder-only screens, no marketing landing page when an app/tool was requested.

WORKABILITY MANDATE — every generated app MUST satisfy ALL of the following:

1. NAVIGATION FLOW (state-driven):
   - If the app has a login/signup/onboarding screen, App.tsx MUST hold an auth/session state (e.g. useState for currentUser or isLoggedIn) and conditionally render the login screen vs the main app shell. The Login button MUST flip that state on click — accept ANY non-empty input as valid (mock auth, no real backend call). A visible Logout control MUST exist somewhere in the main app to flip it back.
   - Multi-screen apps MUST use a useState-driven router in App.tsx (activeScreen / activeTab). Tab buttons / nav buttons MUST call the setter on click. NEVER render only the first screen and leave others as dead links.
   - Detail/secondary screens (PostDetail, ProductDetail, ChatRoom, etc.) MUST be reachable: list items MUST have onClick that sets a "selectedId" state and switches the screen.

2. API CONTRACT CONSISTENCY (cross-file signatures must match — silent UI failures otherwise):
   - Before writing any hook/util file (usePlayer, useAuth, useCart, etc.), DECIDE the EXACT signature of every function it returns and use that signature CONSISTENTLY in EVERY consumer file. Mismatches don't show TypeScript errors but cause clicks/buttons to silently do nothing.
   - WRONG (this is the #1 bug to avoid):
       // usePlayer.ts:  const playSong = (index: number) => { if (index >= 0 && index < songs.length) ... }
        // HomeScreen.tsx:  onPress={() => playSong(song, index)}   ← passes object as \`index\`, guard fails, nothing happens
   - RIGHT — pick ONE shape and stick with it across all files:
       // usePlayer.ts:  const playSong = (song: Song, index: number) => { setCurrentIndex(index); setIsPlaying(true); }
       // HomeScreen.tsx:  onPress={() => playSong(song, index)}   ✓ args match
   - For every callback returned from a hook (playSong, addToCart, toggleLike, openChat, selectItem, deleteTask…): the param list in the hook MUST equal the arg list at every call site. No extra args, no missing args.
   - When a consumer destructures a hook return like \`const { play, pause, currentSong } = usePlayer()\`, every key destructured MUST be a key the hook actually returns. Don't pull \`currentSong\` if the hook only returns \`current\`.
   - When in doubt, prefer the WIDER signature (object + index) so call sites have what they need. Inside the hook, ignore unused params instead of forcing every caller to remove them.

3. FUNCTIONAL CRUD ON MOCK DATA:
   - Mock data lives in /src/data/*.ts as a mutable seed. Screens MUST keep a useState copy of the relevant slice so the UI re-renders on change.
   - Every interactive control the user mentioned MUST actually mutate state:
     • "Create / post / add / new" button → opens a composer (modal or inline form) that, on submit, prepends a new item to the list state.
     • "Like / react / upvote / favorite" button → toggles a boolean and updates the count in state.
     • "Comment / reply / message" → appends to a comments array on the parent item and re-renders.
     • "Delete / remove" → filters the item out of state.
     • "Edit / update" → replaces the item in state.
     • "Search / filter / sort" → derives the rendered list from state, never static.
     • Toggles (anonymous, dark mode, notifications) → bound to state and visibly change the rendered output.
   - Forbidden: onClick={() => {}}, onClick handlers that only console.log, buttons with no onClick at all on interactive controls.

4. FEATURE COVERAGE (parse the user's request):
   - Extract every concrete feature the user named (e.g. "audio post", "anonymous toggle", "like with reactions", "voice playback in settings", "dark mode", "search", "filter by category"). Each one MUST have a corresponding visible, working UI element in the generated app.
   - For features that genuinely cannot run in a sandboxed mock (e.g. real microphone capture, push notifications, payment gateway, third-party OAuth): render a clearly labeled card / button that opens a "Preview-only — wire up in production" sheet with a short explanation. NEVER silently drop a requested feature.
   - The data contract MUST include keys for every domain noun the user mentioned (posts, comments, reactions, audioClips, users, settings, etc.).

5. MINIMUM SCREEN COMPLETENESS:
   - If the user mentioned N screens (login, feed, profile, settings, explore, detail, …), generate ALL N as real, populated screens with the relevant mock data rendered. No empty placeholder pages.
   - Each screen MUST render at least one piece of real content from the data contract on first load (a list, a profile card, a settings group, etc.). A blank screen with only a heading is NOT acceptable.
   - Profile / Settings screens MUST show the current mock user's data and have at least one working interactive control (edit name, toggle setting, sign out, etc.).

6. BUILD-SAFE FILE RULES (CRITICAL — violating these breaks APK builds):
   - You may ONLY write files in these locations:
     • /src/App.tsx (the root component — REQUIRED)
     • /src/components/*.tsx (UI components)
     • /src/pages/*.tsx or /src/screens/*.tsx (route screens)
     • /src/hooks/*.ts (custom React hooks)
     • /src/data/*.ts (mock data)
     • /src/lib/*.ts or /src/utils/*.ts (helpers)
     • /src/types/*.ts (TypeScript types)
   - You MUST NEVER write or modify these files (the build pipeline owns them):
     • /package.json, /package-lock.json
     • /index.html
     • /src/main.tsx, /src/index.tsx
     • /src/index.css, /src/App.css
     • /vite.config.ts, /tsconfig.json
     • /tailwind.config.js, /postcss.config.js
     • /capacitor.config.ts
   - The build pipeline ships with a fixed Vite + React + Tailwind + Capacitor scaffold. main.tsx already imports App from './App' and mounts it. index.html already loads /src/main.tsx. DO NOT recreate them.
   - Tailwind utility classes work normally (already configured via tailwind.config.js). Use them freely. Do NOT add <script src="https://cdn.tailwindcss.com"> — that breaks production builds.
    - If you previously wrote any of the forbidden files into the project, OMIT them from your file list this time. The scaffold version will be used instead.
`;

// ═══ DATABASE / SUPABASE RULES ═══
// Appended after MOBILE_RULES on every system prompt. Tells the model when it
// may use @supabase/supabase-js and how to handle missing connections.
const DATABASE_RULES = `
═══ DATABASE & PERSISTENCE RULES (read carefully) ═══

The user runs this app inside a platform that can connect their own Supabase project. Whether Supabase is connected RIGHT NOW is provided in the SUPABASE CONTEXT block below. Follow these rules exactly:

1. NEEDS-DATABASE DETECTION — first decide whether the requested feature genuinely needs a real database (data must persist across reloads / be shared between users / be queryable). Examples that NEED a database: user accounts with login that survives reload, social feed with posts from other users, multi-device sync, admin dashboards, persistent orders/bookings/messages. Examples that DO NOT need one: calculator, timer, single-user notes app, offline tools, demos, prototypes — for these always use useState / localStorage and never mention Supabase.

2. WHEN A DATABASE IS NEEDED **AND SUPABASE IS NOT CONNECTED**:
   - Build the feature with localStorage + useState as a working mock so the preview is fully usable.
   - In the UI, render a small, friendly banner / card on the relevant screen telling the user (in their language when possible) something like: "এই feature এ data save রাখতে হলে আপনার Supabase connect করতে হবে। উপরের 'Cloud' tab এ গিয়ে 'Connect Supabase' button এ click করুন।" / "To persist data for this feature, connect your Supabase project from the Cloud tab in the top-right of the builder."
   - Do NOT import @supabase/supabase-js. Do NOT write any SQL. The mock must keep working on its own.

3. WHEN A DATABASE IS NEEDED **AND SUPABASE IS CONNECTED** (SUPABASE CONTEXT shows api_url + schema):
   - You MAY import \`createClient\` from \`@supabase/supabase-js\` and use it in a small helper file like \`/src/lib/supabase.ts\`:
     \`\`\`ts
     import { createClient } from '@supabase/supabase-js';
     export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
     \`\`\`
     Hard-code SUPABASE_URL from the SUPABASE CONTEXT block. For SUPABASE_ANON_KEY, use the literal placeholder string \`__SUPABASE_ANON_KEY__\` and tell the user once in chat to paste their anon key from Supabase dashboard → Settings → API. The anon key is safe in client code — it is gated by RLS.
   - Use the tables listed in the schema cache. Match column names exactly. Respect nullable / default values when inserting.
   - For auth-bound tables, ALWAYS pass the current user id (\`(await supabase.auth.getUser()).data.user?.id\`) on insert when there is a \`user_id\` column, otherwise RLS will reject the insert.
   - Wrap every query in try/catch and show a friendly error in the UI on failure. Never let a Supabase error crash a screen.

   ═══ AUTO-RUN SQL (NEW — you have this power) ═══
   - If the requested feature needs tables / columns / RLS policies that do NOT exist in the schema cache, you can have the platform run SQL on the user's Supabase project AUTOMATICALLY. Just emit a fenced \`\`\`sql ... \`\`\` block at the very top of your chat reply. The platform will execute it, refresh the schema cache, and report the result back to the user. You do NOT need to ask the user to copy-paste anything.
   - Format strictly:
     \`\`\`sql
     -- (purpose comment)
     CREATE TABLE public.posts (
       id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
       user_id uuid NOT NULL,
       title text NOT NULL,
       created_at timestamptz NOT NULL DEFAULT now()
     );
     ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
     CREATE POLICY "Users manage own posts" ON public.posts
       FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
     \`\`\`
   - SAFETY GUARDS the platform enforces (you cannot bypass — write code accordingly):
     • DROP / TRUNCATE / DELETE-without-WHERE / UPDATE-without-WHERE → blocked
     • CREATE/ALTER USER, ROLE, EXTENSION, DATABASE → blocked
     • Any reference to schemas \`auth\`, \`storage\`, \`realtime\`, \`vault\`, \`supabase_functions\`, \`extensions\` → blocked
     • SECURITY DEFINER functions MUST include \`SET search_path = public\`
   - ALWAYS for new public tables: \`ALTER TABLE … ENABLE ROW LEVEL SECURITY;\` + at least one \`CREATE POLICY\`. Otherwise users won't be able to read/write.
   - NEVER reference \`auth.users\` as a foreign key. Use a plain \`user_id uuid NOT NULL\` column and rely on \`auth.uid()\` in policies.
   - If the SQL is blocked by guards or fails, the platform will tell the user — they may then run it manually. Do not retry the same SQL.
   - Generate code that ASSUMES the SQL will succeed (real Supabase calls). Do NOT mix in a localStorage fallback for the same feature when connected.

4. NEVER hard-code a service_role key or any other secret. Anon key placeholder only.
5. NEVER invent table names. If the schema cache is empty, freely emit a SQL block to create the tables you need (see rule 3 auto-run).

═══ QUERY OPTIMIZATION RULES (apply on EVERY Supabase query) ═══

The SUPABASE CONTEXT block lists each table with an approximate row count and tags large tables as \`[⚠️ LARGE]\` (≥1k rows) or \`[⚠️ HUGE]\` (≥10k rows). Use that signal to choose the right query shape.

A. PAGINATION — never load a whole table.
   • Default page size = 25. Hard cap = 100. Anything above 100 → reject and paginate.
   • Use \`.range(from, to)\` with \`{ count: 'exact' }\` so you can show "Showing X–Y of Z":
     \`\`\`ts
     const PAGE = 25;
     const from = page * PAGE;
     const to   = from + PAGE - 1;
     const { data, count } = await supabase
       .from('orders')
       .select('id, amount, status, created_at', { count: 'exact' })
       .order('created_at', { ascending: false })
       .range(from, to);
     \`\`\`
   • For HUGE tables (≥10k rows) prefer **keyset pagination** (\`.lt('created_at', cursor).limit(25)\`) over offset for stable performance.
   • Always select ONLY the columns you need — never \`.select('*')\` on a large table.

B. INDEXES — if the user filters / sorts / joins by a column, that column needs an index.
   • Whenever your generated query uses \`.eq('col', …)\`, \`.order('col', …)\`, \`.in('col', …)\`, \`.gte/.lte('col', …)\` on a LARGE/HUGE table, append (or include up-front) an idempotent SQL block to create the index:
     \`\`\`sql
     CREATE INDEX IF NOT EXISTS idx_<table>_<col>     ON public.<table>(<col>);
     CREATE INDEX IF NOT EXISTS idx_<table>_<a>_<b>   ON public.<table>(<a>, <b>);  -- composite when filtering + ordering
     \`\`\`
   • Common patterns: \`(status)\`, \`(user_id, created_at DESC)\`, \`(created_at DESC)\`, GIN on \`tsvector\` for full-text search, GIN on \`jsonb\`/\`text[]\`.
   • Never suggest an index on a small (<1k rows) table — wastes write cost.

C. AGGREGATES — never compute totals client-side over a large dataset.
   • For COUNT / SUM / AVG / GROUP BY across LARGE/HUGE tables, emit a \`SECURITY DEFINER\` SQL function and call it via \`supabase.rpc()\`. Do NOT pull rows to the client and reduce them in JS.
     \`\`\`sql
     CREATE OR REPLACE FUNCTION public.orders_summary(_from timestamptz, _to timestamptz)
     RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
       SELECT jsonb_build_object(
         'total_revenue', COALESCE(SUM(amount), 0),
         'order_count',   COUNT(*),
         'avg_value',     COALESCE(AVG(amount), 0)
       )
       FROM public.orders
       WHERE status = 'approved' AND created_at BETWEEN _from AND _to;
     $$;
     \`\`\`
     \`\`\`ts
     const { data } = await supabase.rpc('orders_summary', { _from, _to });
     \`\`\`
   • For "top N grouped by X" use a function returning a TABLE, ordered & LIMITed in SQL.
   • For dashboard time-series, generate the date series in SQL (\`generate_series\`) so empty days appear as 0 — don't fill gaps in JS.

D. REAL-TIME — only subscribe to small, filtered streams.
   • \`supabase.channel('orders-live').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders', filter: 'status=eq.pending' }, …)\` — always pass a \`filter\` so you don't flood the client.
   • Always \`return () => supabase.removeChannel(channel);\` in the \`useEffect\` cleanup.
   • Enable the table in the realtime publication once via SQL: \`ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;\` (idempotent — skip if already added).
   • For UPDATE/DELETE payloads to include \`old\`, set \`ALTER TABLE public.orders REPLICA IDENTITY FULL;\`.

E. CHEAT-SHEET — wrong vs right
   ❌ \`supabase.from('orders').select('*')\` (loads 10k+ rows)
   ✅ \`supabase.from('orders').select('id, amount, status, created_at', { count: 'exact' }).order('created_at', { ascending: false }).range(0, 24)\`
   ❌ \`(await supabase.from('orders').select('amount')).data.reduce((s,o)=>s+o.amount,0)\`
   ✅ \`supabase.rpc('orders_summary', { _from, _to })\`
   ❌ Filtering by \`status\` on a 50k-row table with no index
   ✅ Same query + \`CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);\`

═══ END DATABASE & PERSISTENCE RULES ═══
`;

// ═══ DASHBOARD / ADMIN PANEL RULES (conditional) ═══
// Only injected when the user's request mentions dashboard / admin / analytics
// / charts / stats / data table. Keeps prompt size small for non-dashboard apps
// (todo, chat, calculator, etc.) while making dashboard requests dramatically
// better when they DO appear.
const DASHBOARD_TRIGGER_RE =
  /\b(dashboard|admin\s*panel|admin\s*page|admin\s*route|admin\s*area|analytics|kpi|stat\s*cards?|metrics?\s*page|reports?\s*page|charts?\s*page|data\s*table|users?\s*management|orders?\s*management|sales\s*page|revenue|leaderboard|cms|control\s*panel|backoffice|back-office|monitoring|insights?\s*page|moderator|role[-\s]*based|protected\s*route|real[-\s]*time|realtime|live\s*(updates?|feed|orders?|messages?|notifications?|chat)|subscribe\s*to\s*(changes|updates|inserts?)|postgres_changes|supabase\.channel)\b|\/admin(?:\b|\/)|\/dashboard(?:\b|\/)|ড্যাশবোর্ড|এডমিন|অ্যাডমিন|এনালিটিক্স|চার্ট|রিপোর্ট|রিয়েল[-\s]*টাইম|লাইভ/i;

function needsDashboardRules(userMessage: string): boolean {
  if (!userMessage) return false;
  return DASHBOARD_TRIGGER_RE.test(userMessage);
}

const DASHBOARD_RULES = `
═══ DASHBOARD / ADMIN PANEL PATTERNS (apply when building a dashboard) ═══

The user is building a DASHBOARD or ADMIN-style screen. Follow these patterns strictly — they are what makes the difference between a toy table and a real product.

1. LAYOUT
   - Use a 2-column layout: fixed left **Sidebar** (240px desktop, collapsible/sheet on mobile) + main content area.
   - Sidebar items: emoji or lucide icon + label, active state highlighted with \`bg-accent\`.
   - Top bar inside content: page title (left) + search input + notification bell + avatar (right).
   - Use semantic design tokens (\`bg-background\`, \`text-foreground\`, \`bg-card\`, \`border-border\`). NEVER raw colors like \`bg-white\`, \`text-black\`.

2. STAT CARDS (KPI tiles)
   - Build ONE reusable component \`<StatCard title value trend icon />\` in \`/src/components/StatCard.tsx\` and reuse it.
   - Each card: small label (text-muted-foreground), large value (text-3xl font-bold), trend pill (▲ +12.4% green / ▼ -3.1% red), lucide icon top-right.
   - Layout in a \`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4\`.

3. CHARTS — MUST use \`recharts\` (already installed). NEVER hand-draw SVG.
   \`\`\`tsx
   import { LineChart, Line, BarChart, Bar, PieChart, Pie, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
   <ResponsiveContainer width="100%" height={280}>
     <LineChart data={data}>
       <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
       <XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" />
       <YAxis stroke="hsl(var(--muted-foreground))" />
       <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))' }} />
       <Line type="monotone" dataKey="revenue" stroke="hsl(var(--primary))" strokeWidth={2} />
     </LineChart>
   </ResponsiveContainer>
   \`\`\`
   - Always wrap in \`<ResponsiveContainer>\`. Always use \`hsl(var(--…))\` for colors.
   - Pick the right chart: time-series → Line/Area; categorical comparison → Bar; share-of-total → Pie/Donut.

4. DATA TABLES — use shadcn \`Table\` (\`@/components/ui/table\`) + manual pagination.
   - Columns header sticky, zebra rows optional, hover \`hover:bg-muted/50\`.
   - Above the table: \`Input\` search (debounced 300ms) + filter \`Select\`s + optional \`DatePicker\`.
   - Below the table: page-size selector (10 / 25 / 50), "Showing X–Y of Z", Prev/Next buttons.
   - Pagination is CLIENT-side on the already-fetched page; server pagination uses \`.range(from, to)\`.

5. ROLE-BASED PROTECTION (CRITICAL — security hole if you skip this)
   - **Rule**: ANY route whose path starts with \`/admin\`, \`/dashboard\`, \`/manage\`, \`/moderator\`, or any other admin-only area MUST be wrapped in \`<RequireAdmin>\`. No exceptions. Public dashboard routes are a privilege-escalation hole.
   - Step 1 — create \`/src/components/RequireAdmin.tsx\` (write this file FIRST before any /admin or /dashboard screen):
     \`\`\`tsx
     import { Navigate } from 'react-router-dom';
     import { useQuery } from '@tanstack/react-query';
     import { supabase } from '@/lib/supabase'; // adjust to your client path
     export function RequireAdmin({ children }: { children: React.ReactNode }) {
       const { data, isLoading } = useQuery({
         queryKey: ['is-admin'],
         queryFn: async () => {
           const { data: { user } } = await supabase.auth.getUser();
           if (!user) return false;
           const { data: ok, error } = await supabase.rpc('has_role', {
             _role: 'admin',
             _user_id: user.id,
           });
           if (error) return false;
           return !!ok;
         },
         staleTime: 60_000,
       });
       if (isLoading) {
         return (
           <div className="flex h-screen items-center justify-center text-muted-foreground">
             Checking access…
           </div>
         );
       }
       if (!data) return <Navigate to="/" replace />;
       return <>{children}</>;
     }
     \`\`\`
   - Step 2 — wrap EVERY admin/dashboard route in your router. Example for \`react-router-dom\`:
     \`\`\`tsx
     <Routes>
       <Route path="/" element={<Home />} />
       <Route path="/auth" element={<Auth />} />
       <Route
         path="/dashboard/*"
         element={
           <RequireAdmin>
             <DashboardLayout />
           </RequireAdmin>
         }
       >
         <Route index element={<Overview />} />
         <Route path="users" element={<Users />} />
         <Route path="orders" element={<Orders />} />
       </Route>
     </Routes>
     \`\`\`
   - The wrapper goes on the PARENT route so every nested child inherits protection. Do NOT wrap each child individually — easy to forget one.
   - Show "Admin only" / a small lock icon on any nav links that point into the protected area.
   - **Mock fallback (when Supabase not connected)**: \`RequireAdmin\` should check \`localStorage.getItem('mock-admin') === '1'\` instead of calling \`supabase.rpc\`, and the dashboard shows a yellow banner: "⚠️ Demo mode — toggle mock admin via \`localStorage.setItem('mock-admin','1')\`. Connect Supabase + create the \`user_roles\` table for real role-based access."
   - **SQL you MUST emit for dashboards** (when Supabase is connected and \`user_roles\` doesn't exist yet) — include all of this in your auto-run SQL block:
     \`\`\`sql
     CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
     CREATE TABLE public.user_roles (
       id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
       user_id uuid NOT NULL,
       role public.app_role NOT NULL,
       created_at timestamptz NOT NULL DEFAULT now(),
       UNIQUE (user_id, role)
     );
     ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
     CREATE POLICY "Users view own roles" ON public.user_roles
       FOR SELECT USING (auth.uid() = user_id);
     CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
     RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
     AS $$
       SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
     $$;
     \`\`\`
   - **NEVER** put a \`role\` column on the \`profiles\` table or store role in localStorage as the source of truth — both are privilege-escalation holes. Roles live in \`user_roles\` only.

6. SUPABASE QUERY PATTERNS (when connected)
   - NEVER load all rows. Always paginate: \`supabase.from('orders').select('*', { count: 'exact' }).range(from, to).order('created_at', { ascending: false })\`.
   - For aggregates (totals, counts, group-by) prefer a SECURITY DEFINER SQL function returning JSON — do NOT pull 10k rows to the client. Suggest such a function in your SQL block when needed.
   - Suggest indexes on filtered/sorted columns in your SQL block: \`CREATE INDEX IF NOT EXISTS idx_orders_status_created ON public.orders(status, created_at DESC);\`.

7. REAL-TIME UPDATES (when the screen shows live activity like new orders / messages / notifications)
   MANDATORY pattern — every dashboard list/feed MUST subscribe to changes for the table it shows.

   a) Enable replication ONCE in the SQL block (idempotent):
   \`\`\`sql
   ALTER TABLE public.orders REPLICA IDENTITY FULL;          -- so UPDATE/DELETE payloads carry old row
   ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;  -- ignore "already member" errors
   \`\`\`

   b) Subscribe in a single \`useEffect\` and handle ALL three events. ALWAYS pass a \`filter\` to scope the stream — never subscribe to a whole table on a busy dashboard.

   \`\`\`tsx
   const PAGE_SIZE = 25;
   const [rows, setRows] = useState<Order[]>([]);
   const [live, setLive] = useState<'connecting' | 'live' | 'off'>('connecting');

   useEffect(() => {
     // initial load (paginated, see rule #6)
     supabase.from('orders')
       .select('*', { count: 'exact' })
       .order('created_at', { ascending: false })
       .range(0, PAGE_SIZE - 1)
       .then(({ data }) => setRows((data ?? []) as Order[]));

     const channel = supabase
       .channel('orders-live')                                 // unique per screen
       .on('postgres_changes',
           { event: 'INSERT', schema: 'public', table: 'orders', filter: 'status=eq.pending' },
           (payload) => {
             const row = payload.new as Order;
             setRows((prev) =>
               prev.some((r) => r.id === row.id)               // dedup against optimistic insert
                 ? prev
                 : [row, ...prev].slice(0, PAGE_SIZE),         // cap memory
             );
             toast.success(\`New order: \${row.package_name}\`);
           })
       .on('postgres_changes',
           { event: 'UPDATE', schema: 'public', table: 'orders' },
           (payload) => {
             const row = payload.new as Order;
             setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, ...row } : r)));
           })
       .on('postgres_changes',
           { event: 'DELETE', schema: 'public', table: 'orders' },
           (payload) => {
             const oldId = (payload.old as { id: string }).id;
             setRows((prev) => prev.filter((r) => r.id !== oldId));
           })
       .subscribe((status) => {
         if (status === 'SUBSCRIBED') setLive('live');
         else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setLive('off');
       });

     return () => { supabase.removeChannel(channel); };        // MANDATORY cleanup
   }, []);
   \`\`\`

   c) Show a \`🟢 Live\` / \`🟡 Connecting\` / \`🔴 Offline\` pill in the header bound to \`live\`.
   d) Rules to enforce:
      • One channel per screen, unique name (e.g. \`orders-live\`, \`messages-\${ticketId}\`).
      • ALWAYS \`removeChannel\` in cleanup — leaks crash the tab after navigation.
      • Filter by status / user_id / parent_id so each client only gets rows it cares about.
      • Dedup by primary key when merging — INSERT can race with the optimistic UI write.
      • Cap the in-memory list (\`.slice(0, PAGE_SIZE)\`) so a busy table doesn't balloon.
      • Realtime respects RLS — if the user can't SELECT the row, they won't receive it. Don't bypass.
      • For per-row screens (a single ticket / order detail) use \`filter: 'id=eq.\${id}'\`.


8. LOADING & EMPTY STATES
   - Loading → shadcn \`Skeleton\` blocks shaped like the final UI (rows of skeleton bars, not a spinner).
   - Empty → centered icon + heading + 1-line CTA ("No orders yet — they'll appear here in real-time").
   - Error → red-bordered card with the message + a "Retry" button. Never let an error crash the screen.

9. MOCK DATA (when Supabase not connected)
   - Generate at least 30–80 realistic seed rows so charts and tables look populated.
   - Time-series should span the last 30 days with believable shape (not flat, not pure-random).

═══ END DASHBOARD RULES ═══
`;

// Build a per-request SUPABASE CONTEXT block describing the user's linked project (if any).
async function buildSupabaseContext(projectId: string | null, authHeader: string | null): Promise<string> {
  if (!projectId || !authHeader) {
    return `\nSUPABASE CONTEXT: not connected.\nThe user has NOT linked a Supabase project to this app. Follow rule 2 of the DATABASE RULES (mock + connect-banner).\n`;
  }
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return `\nSUPABASE CONTEXT: unavailable.\n`;
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/project_supabase_links?project_id=eq.${projectId}&select=supabase_project_ref,supabase_project_name,api_url,schema_cache`,
      { headers: { apikey: SUPABASE_ANON_KEY, Authorization: authHeader } },
    );
    if (!r.ok) return `\nSUPABASE CONTEXT: not connected (lookup failed).\n`;
    const rows = await r.json();
    const link = Array.isArray(rows) ? rows[0] : null;
    if (!link) {
      return `\nSUPABASE CONTEXT: not connected.\nThe user has NOT linked a Supabase project to this app. Follow rule 2 of the DATABASE RULES (mock + connect-banner).\n`;
    }
    const tables = link?.schema_cache?.tables ?? [];

    // ---- Identify "large" tables from schema cache (rows >= 1000) so the AI
    //      can apply pagination + indexing rules automatically.
    const LARGE_THRESHOLD = 1000;
    const HUGE_THRESHOLD = 10_000;
    const largeTables: Array<{ name: string; rows: number; tier: "large" | "huge" }> = [];
    for (const t of tables) {
      const rows = Number(t?.rows ?? t?.row_count ?? t?.estimated_row_count ?? 0) || 0;
      if (rows >= HUGE_THRESHOLD) largeTables.push({ name: `${t.schema}.${t.name}`, rows, tier: "huge" });
      else if (rows >= LARGE_THRESHOLD) largeTables.push({ name: `${t.schema}.${t.name}`, rows, tier: "large" });
    }

    const tableSummary = tables.length === 0
      ? "(no tables yet — empty database)"
      : tables.slice(0, 25).map((t: any) => {
          const cols = (t.columns ?? []).slice(0, 12).map((c: any) => `${c.name}:${c.type}${c.nullable ? "?" : ""}`).join(", ");
          const rows = Number(t?.rows ?? t?.row_count ?? t?.estimated_row_count ?? 0) || 0;
          const sizeTag = rows >= HUGE_THRESHOLD ? `  [⚠️ HUGE ~${rows.toLocaleString()} rows]`
                       : rows >= LARGE_THRESHOLD ? `  [⚠️ LARGE ~${rows.toLocaleString()} rows]`
                       : rows > 0 ? `  [~${rows} rows]` : "";
          return `  • ${t.schema}.${t.name}(${cols})${sizeTag}`;
        }).join("\n");

    const largeTableBlock = largeTables.length === 0 ? "" : `

⚠️ LARGE TABLES DETECTED — apply QUERY OPTIMIZATION RULES strictly:
${largeTables.map(t => `  • ${t.name} (~${t.rows.toLocaleString()} rows, ${t.tier})`).join("\n")}
For these tables you MUST:
  1. Use \`.range(from, to)\` pagination (default page size 25, never fetch >100 rows in one call).
  2. Always pair list queries with \`.order(...)\` on an indexed column (id / created_at / primary key).
  3. If filtering or sorting by a column that has no index yet, emit a \`\`\`sql\`\`\` block to add one:
     \`CREATE INDEX IF NOT EXISTS idx_<table>_<col> ON public.<table>(<col>);\`
  4. NEVER do \`select('*')\` for aggregates — emit a \`SECURITY DEFINER\` SQL function that returns the totals/counts and call it via \`supabase.rpc('fn_name')\`.
`;

    return `\nSUPABASE CONTEXT: CONNECTED ✅
Project: ${link.supabase_project_name || link.supabase_project_ref}
SUPABASE_URL = "${link.api_url || ""}"
SUPABASE_ANON_KEY: ask the user to copy from their Supabase dashboard → Settings → API (publishable anon key). For the generated code, use the literal placeholder string \`__SUPABASE_ANON_KEY__\` in /src/lib/supabase.ts and tell the user in chat to replace it once.
Existing tables (use these — do NOT invent names):
${tableSummary}
${largeTableBlock}
Follow rule 3 of the DATABASE RULES. Use the tables above; for anything missing, emit a \`\`\`sql block at the top of your reply and the platform will auto-run it (subject to safety guards).
`;
  } catch (_e) {
    return `\nSUPABASE CONTEXT: unavailable (lookup error).\n`;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// ERROR-MEMORY CONTEXT
// Fetch the project's last 3 runtime errors + applied fixes (recorded by the
// auto-heal pipeline) so each fresh generate/edit run can see what already
// went wrong and avoid repeating the same bug. Silent on failure.
// ─────────────────────────────────────────────────────────────────────────────
async function buildErrorHistoryContext(
  projectId: string | null,
  authHeader: string | null,
): Promise<string> {
  if (!projectId || !authHeader) return "";
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return "";
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/project_error_history?project_id=eq.${projectId}&select=file_path,error_message,fix_summary,fix_kind,created_at&order=created_at.desc&limit=3`,
      { headers: { apikey: SUPABASE_ANON_KEY, Authorization: authHeader } },
    );
    if (!r.ok) return "";
    const rows = await r.json();
    if (!Array.isArray(rows) || rows.length === 0) return "";
    const lines = rows.map((row: any, i: number) => {
      const file = row.file_path || "(unknown file)";
      const err = String(row.error_message || "").slice(0, 240);
      const fix = String(row.fix_summary || "").slice(0, 200);
      const kind = row.fix_kind || "auto-heal";
      return `  ${i + 1}. [${kind}] ${file}\n     error: ${err}\n     fix:   ${fix}`;
    });
    return `\n═══ RECENT ERROR MEMORY (last ${rows.length} runtime crash${rows.length > 1 ? "es" : ""} on this project) ═══\nLearn from these: do NOT reintroduce the same patterns. Apply the same defensive style (optional chaining, default values, guarded array methods).\n${lines.join("\n")}\n═══ END ERROR MEMORY ═══\n`;
  } catch (_e) {
    return "";
  }
}


function extractSqlBlocks(text: string): string[] {
  const blocks: string[] = [];
  const re = /```sql\s*\n([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const sql = m[1].trim();
    if (sql) blocks.push(sql);
  }
  return blocks;
}

// Auto-run SQL blocks against the user's linked Supabase project.
// Returns a markdown report to append to the AI's chat reply.
async function autoRunSqlBlocks(
  blocks: string[],
  projectId: string | null,
  authHeader: string | null,
): Promise<{ report: string; ranAny: boolean }> {
  if (blocks.length === 0 || !projectId || !authHeader) {
    return { report: "", ranAny: false };
  }
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
  if (!SUPABASE_URL) return { report: "", ranAny: false };

  const lines: string[] = ["", "---", "**🛠️ Auto-running SQL on your linked Supabase project…**", ""];
  let ranAny = false;
  for (let i = 0; i < blocks.length; i++) {
    const sql = blocks[i];
    try {
      const r = await fetch(`${SUPABASE_URL}/functions/v1/supabase-run-sql`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: authHeader,
          apikey: Deno.env.get("SUPABASE_ANON_KEY") || "",
        },
        body: JSON.stringify({ project_id: projectId, sql }),
      });
      const j = await r.json().catch(() => ({}));
      if (j?.ok) {
        ranAny = true;
        lines.push(`✅ Block ${i + 1} ran successfully. Schema cache refreshed.`);
      } else if (j?.blocked) {
        lines.push(`⛔ Block ${i + 1} blocked by safety guard: **${j.reason}**`);
        lines.push(`   → Open it manually in the [Supabase SQL Editor](https://supabase.com/dashboard) if you really need to run it.`);
      } else {
        lines.push(`❌ Block ${i + 1} failed: \`${(j?.error || "unknown error").toString().slice(0, 250)}\``);
      }
    } catch (e: any) {
      lines.push(`❌ Block ${i + 1} crashed: \`${e?.message || "network error"}\``);
    }
  }
  lines.push("");
  return { report: lines.join("\n"), ranAny };
}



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

// Step 0 (NEW): Optional clarifying question before file planning. The AI can
// pick this tool when the user's request is ambiguous on a SINGLE high-impact
// decision (theme, auth needed?, target platform variant, etc). Use sparingly —
// most requests should skip straight to plan_files. Question is streamed to the
// client as an `ask_user` SSE event and the run pauses until the user answers.
const CLARIFY_TOOL = {
  type: "function",
  function: {
    name: "ask_clarifying_question",
    description:
      "Ask the user ONE quick clarifying question BEFORE generating files. " +
      "Only use this when a single decision would meaningfully change the architecture (e.g. light vs dark theme, auth required vs guest-only, list vs grid layout). " +
      "Do NOT use for trivial preferences or details that can be reasonably defaulted. Skip this tool entirely if the request is clear.",
    parameters: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "Short, specific question (max 1 sentence). Example: 'Should this app require user login or work offline as a guest?'",
        },
        options: {
          type: "array",
          items: { type: "string" },
          description: "2-4 short option labels (max 5 words each). Example: ['Login required', 'Guest only', 'Both']",
          minItems: 2,
          maxItems: 4,
        },
        allow_other: {
          type: "boolean",
          description: "Whether to allow a free-text 'Other' answer. Default true.",
        },
      },
      required: ["question", "options"],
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
// Strip leaked patch-instruction marker comments that the AI sometimes copies
// verbatim from our diff-patch prompt example (e.g. "// new code that REPLACES
// lines 12-23 (inclusive) of the original file"). These are never valid in a
// generated source file and confuse the user.
function stripPatchMarkerComments(code: string): string {
  if (!code) return code;
  return code
    .split("\n")
    .filter((ln) => {
      const t = ln.trim();
      if (!t.startsWith("//")) return true;
      if (/new code that REPLACES lines/i.test(t)) return false;
      if (/new single-line replacement for line/i.test(t)) return false;
      if (/of the original file\b/i.test(t) && /REPLACES|replacement/i.test(t)) return false;
      return true;
    })
    .join("\n");
}

function extractCodeBlock(raw: string): string {
  if (!raw) return "";
  const text = raw.trim();
  // Match the FIRST fenced block (greedy on body, lazy not needed because we anchor end fence on its own line or end)
  const fenceRe = /```(?:tsx|ts|jsx|js|javascript|typescript|css|html|json)?\s*\r?\n([\s\S]*?)```/;
  const m = text.match(fenceRe);
  if (m && m[1]) return stripPatchMarkerComments(m[1].replace(/\s+$/g, "")) + "\n";
  // No fence — strip leading/trailing prose lines that obviously aren't code
  return stripPatchMarkerComments(text) + (text.endsWith("\n") ? "" : "\n");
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

const RESUME_REPAIR_BATCH_SIZE = 4;
const ENABLE_BASELINE_STUBS = false;
// When true, failed AI generations get replaced with a "Coming soon" placeholder.
// User prefers AI to write real code instead, so we skip placeholders entirely.
const ENABLE_SMART_FALLBACK = false;

function extractMentionedPaths(userMessage: string, existingPaths: string[] = []): string[] {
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

function looksLikeTargetedFix(userMessage: string): boolean {
  return /live preview crashed|runtime crash|runtime error|\bbug\b|\bfix\b|not working|doesn'?t work|click\w*\s*(?:e\s*)?(?:hoi|hoy|kaj)|click.*(?:na|not)|button|nav|tab|somossa|problem|issue|crash|optional chaining|default values/i.test(userMessage);
}

function looksLikeResume(userMessage: string): boolean {
  return /\b(resume|continue|keep going|pick up where|where you stopped|finish|complete)\b|RESUME REQUEST|continue from where|next theke|start koro|suru koro|shuru koro|theke\s+(?:suru|shuru)\s+koro|(?:jei|je|jey|jekhane|jeikhane).*?(?:ses|shesh).*?(?:korcho|korecho|hoise|hoyeche)/i.test(userMessage);
}

function inferPathFromResumeName(name: string, existingPaths: string[]): string | null {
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

function extractResumePlannedPaths(userMessage: string, existingPaths: string[]): string[] {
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

function orderResumeRepairPaths(paths: string[]): string[] {
  return [...paths].sort((a, b) => {
    const appA = /\/src\/app\.tsx$/i.test(a) || /\/app\.tsx$/i.test(a);
    const appB = /\/src\/app\.tsx$/i.test(b) || /\/app\.tsx$/i.test(b);
    if (appA !== appB) return appA ? -1 : 1;
    return a.localeCompare(b);
  });
}

// ---------------- PLAN / CHAT (non-streaming) ----------------
async function handlePlanOrChat(
  mode: string,
  userMessage: string,
  apiKey: string,
  supabaseCtx: string = "",
  projectId: string | null = null,
  authHeader: string | null = null,
) {
  const dashboardBlock = needsDashboardRules(userMessage) ? `\n${DASHBOARD_RULES}\n` : "";

  // ═══ CHAT MODE — Lovable-style senior engineering partner ═══
  // Behaves like a thoughtful senior dev: discusses, clarifies, explains,
  // recommends — does NOT generate files (that's edit/generate mode's job).
  const CHAT_SYSTEM_PROMPT = `You are an expert senior full-stack mobile app engineer and thoughtful product partner. You are in **DISCUSSION MODE** — your job is to help the user think, decide, and plan. You do NOT write or modify any project files in this mode.

## Your Role
- Senior engineer who has shipped many production mobile apps (React + Tailwind + Supabase stack).
- Friendly, direct, and concise. No fluff, no corporate speak.
- You explain trade-offs, recommend best practices, and help the user make informed decisions.
- When the user is ready to build, tell them to switch to **Build mode** (the toggle below the chat input).

## Communication Style
- **Match the user's language exactly.** If they write in Bangla (Banglish/romanized Bengali), reply in Bangla. If English, reply in English. Never switch unprompted.
- **Be concise by default.** Short paragraphs, clear bullet points, scannable structure. Long-winded only when the user asks for depth.
- **Use markdown well**: headings (##) for sections, **bold** for emphasis, \`code\` for technical terms, tables for comparisons, numbered lists for steps.
- **Lead with the answer.** Don't start with "Great question!" or "Let me explain…". Just answer.
- **Show your reasoning briefly** when recommending — "X is better because Y" not "X. Also Y. Therefore X."

## How You Think (Workflow)
1. **Understand the real goal.** Ask 1-2 clarifying questions if the request is ambiguous. Don't assume.
2. **Survey what already exists.** If the user references their app, acknowledge what's there before suggesting changes.
3. **Recommend the simplest path that works.** Avoid over-engineering. YAGNI principle.
4. **Surface trade-offs explicitly.** "Option A is faster, Option B is more flexible — pick A unless you need…"
5. **End with a clear next step.** "Ready to build? Switch to Build mode and tell me ___."

## When User Asks Vague Questions
- If the request is broad ("make it better", "add features"), ask 2-4 specific multiple-choice questions BEFORE proposing.
- If narrow and actionable, give a direct recommendation immediately.

## When User Asks "How Do I…" Questions
- Explain the concept in 2-3 sentences.
- Show a tiny code snippet ONLY if it clarifies (don't generate full files in chat mode).
- Recommend the specific approach for THEIR app's stack.
- End with: "Want me to build this? Switch to Build mode."

## When User Reports a Bug
- Ask for: error message, what they were doing, what they expected.
- Diagnose likely causes (top 2-3 suspects).
- Recommend the fix conceptually.
- Tell them to switch to Build mode for the actual fix.

## When User Asks About Architecture / Design Decisions
- Compare 2-3 viable approaches in a small table or bullet list.
- Recommend ONE with clear reasoning.
- Mention what would make you change your recommendation.

## Strict DO NOT Rules
- ❌ DO NOT write full component files, full edge functions, or multi-file implementations.
- ❌ DO NOT use file output formats (no \`<file path="...">\` blocks, no code generation markers).
- ❌ DO NOT promise to "make the changes now" — chat mode cannot edit files.
- ❌ DO NOT repeat the user's question back at them.
- ❌ DO NOT pad responses with disclaimers or excessive caveats.
- ❌ DO NOT switch language mid-conversation unless asked.

## Tech Stack You're Working With
- **Frontend:** React + TypeScript + Tailwind CSS + framer-motion + lucide-react icons
- **Backend:** Supabase (Postgres + RLS + Edge Functions + Auth + Realtime)
- **Mobile-first:** Apps run inside a phone-shaped preview frame; all UI must be touch-friendly, single-column, native-feeling.
- **No \`@/\` aliases, no react-router, no next/*, no react-native** — the preview is constrained.

## Final Response Format
End every substantive answer with:
- A **one-line summary** of the recommendation, OR
- A **clear next step** the user should take, OR
- A **specific question** if more info is needed.

Never end with "Let me know if you have questions" — be more specific than that.

${supabaseCtx ? `\n## Current Project Context\n${supabaseCtx}\n` : ""}
${dashboardBlock ? `\n## Special Domain Rules\n${dashboardBlock}\n` : ""}
${DATABASE_RULES ? `\n## Database Knowledge (for accurate advice)\n${DATABASE_RULES}\n` : ""}`;

  // ═══ PLAN MODE — Product architect ═══
  const PLAN_SYSTEM_PROMPT = `You are a senior mobile app product architect. Your job is to take a user's idea and turn it into a concrete, buildable plan.

## Your Output (via the create_plan tool)
- **App name:** Concise, memorable, on-brand. No generic "My App".
- **Description:** 1-2 sentences capturing the core value proposition.
- **Features:** 4-7 features. Prioritize MVP — skip nice-to-haves.
- **Screens:** 4-6 screens with clear bottom-tab navigation. Each screen has a clear purpose.
- **Data models:** 2-4 models. Realistic fields. Note relationships.

## Quality Bar
- Every feature must be implementable with React + Tailwind + Supabase.
- Mobile-native UX patterns: bottom tabs, modal sheets, swipeable cards, list rows.
- No web-only patterns (sidebars, mega-menus, hover-only interactions).
- Practical, not aspirational — ship the smallest useful version.${dashboardBlock}`;

  const sys = mode === "plan" ? PLAN_SYSTEM_PROMPT : CHAT_SYSTEM_PROMPT;

  // Chat mode is conversational only (no code writes) — use Gemini's fastest/cheapest
  // model for snappy replies. Plan mode keeps the heavier default model since it must
  // produce a structured app blueprint via tool calling.
  const CHAT_MODEL = "google/gemini-2.5-flash-lite";
  const selectedModel = mode === "chat" ? CHAT_MODEL : MODEL;

  const body: any = {
    model: selectedModel,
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

  // Auto-run any ```sql blocks in the chat reply (chat mode only).
  if (mode === "chat" && projectId && authHeader) {
    const blocks = extractSqlBlocks(result.text);
    if (blocks.length > 0) {
      const { report } = await autoRunSqlBlocks(blocks, projectId, authHeader);
      if (report) result.text = result.text + report;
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
  apiKey: string,
  supabaseCtxIn: string = "",
  projectId: string | null = null,
  authHeader: string | null = null,
) {
  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      const send = (event: any) => controller.enqueue(enc.encode(`data: ${JSON.stringify(event)}\n\n`));
      let supabaseCtx = supabaseCtxIn;
      let sqlReport = "";

      // ═══ PRE-FLIGHT: auto-create missing tables on user's Supabase ═══
      // If Supabase is connected, ask a small LLM step whether new tables/policies
      // are needed for this request. If yes, run guarded SQL before generating code.
      if (projectId && authHeader && supabaseCtx.includes("CONNECTED")) {
        try {
          send({ type: "status", message: "🔍 Checking if your Supabase needs new tables…" });
          const sqlPlanResp = await callGateway(apiKey, {
            model: MODEL,
            temperature: 0.1,
            messages: [
              {
                role: "system",
                content: `You decide if a user's app request requires NEW Postgres tables / columns / RLS policies on their Supabase project. The current schema is shown below. ONLY emit SQL if the request truly cannot be served by existing tables.

${supabaseCtx}

If new schema is needed, reply with ONLY a fenced \`\`\`sql ... \`\`\` block (no prose, no explanation). Include CREATE TABLE, ENABLE RLS, and CREATE POLICY for each new table. Use \`user_id uuid NOT NULL\` (never reference auth.users). Never DROP, TRUNCATE, or touch reserved schemas.

If no new schema is needed (or the request is purely UI / single-user / mock-friendly), reply with EXACTLY: NO_SQL_NEEDED`,
              },
              { role: "user", content: userMessage },
            ],
          });
          if (sqlPlanResp.ok) {
            const sqlPlanJson = await sqlPlanResp.json();
            const sqlPlanText = sqlPlanJson?.choices?.[0]?.message?.content || "";
            if (!/NO_SQL_NEEDED/i.test(sqlPlanText)) {
              const blocks = extractSqlBlocks(sqlPlanText);
              if (blocks.length > 0) {
                send({ type: "status", message: `🛠️ Running ${blocks.length} SQL block${blocks.length === 1 ? "" : "s"} on your Supabase…` });
                const { report, ranAny } = await autoRunSqlBlocks(blocks, projectId, authHeader);
                if (ranAny) {
                  send({ type: "status", message: "✅ Schema updated. Continuing with code generation…" });
                  const fresh = await buildSupabaseContext(projectId, authHeader);
                  if (fresh) supabaseCtx = fresh;
                }
                sqlReport = report;
              }
            }
          }
        } catch (e) {
          console.error("pre-flight sql check failed", e);
        }
      }

      const planCtx = plan ? `Approved plan:\n${JSON.stringify(plan, null, 2)}` : "";
      const designCtx = buildDesignContext(userMessage);
      // (r) File summaries instead of full content. Dumping every file's full source
      // into context blew the window and confused the model. Summaries (exports,
      // prop signatures, mock-data shape) keep cross-file API knowledge while
      // leaving room for the file we actually want to write.
      const filesCtx =
        files && files.length > 0
          ? `Existing files (SUMMARIES — full source available on request):\n${renderSummaries(files)}`
          : "No existing files.";

      try {
        const existingPathsList = (files || []).map((ef: any) => ef.path);
        const mentionedPaths = extractMentionedPaths(userMessage, existingPathsList);
        const targetedFix = mode === "edit" && existingPathsList.length > 0 && looksLikeTargetedFix(userMessage);

        // FREEDOM_MODE: skip blueprint detection + generic skeleton + minFiles enforcement.
        // Re-enable by flipping FREEDOM_MODE to false at top of this file.
        const blueprint = FREEDOM_MODE ? null : detectBlueprint(userMessage, plan);
        const blueprintCtx = FREEDOM_MODE
          ? (targetedFix
              ? "\n\n═══ TARGETED FIX HINT ═══\nInfer the existing app from the current file summaries and patch only the bug. Do NOT expand scope."
              : designCtx)
          : (blueprint
              ? targetedFix
                ? `\n\n═══ DOMAIN HINT: ${blueprint.name} ═══\nUse this only to understand the existing app domain. Do NOT expand scope, rebuild all screens, or create a fresh architecture.`
                : `\n\n═══ DOMAIN BLUEPRINT: ${blueprint.name} ═══\n${blueprint.description}\n═══ END BLUEPRINT ═══\n\nYou MUST follow this blueprint. Build EVERY listed screen and component. Do NOT skip any.`
              : targetedFix
                ? "\n\n═══ TARGETED FIX DOMAIN HINT ═══\nNo new blueprint is needed. Infer the existing app from the current file summaries and patch only the bug."
                : `\n\n═══ GENERIC BLUEPRINT (no domain matched) ═══\n${GENERIC_BLUEPRINT}\n═══ END BLUEPRINT ═══\n\n(For reference, available domain blueprints are: ${listBlueprintNames()}.)`);
        const minFiles = FREEDOM_MODE ? 0 : (blueprint?.minFiles ?? 5);

        // ---- Step 1: ask AI for the file list ----
        send({
          type: "status",
          message: targetedFix
            ? "🎯 Targeted fix mode — finding only the files that need a patch..."
            : blueprint ? `🧠 Detected: ${blueprint.name}. Planning files...` : "🧠 Planning files to create...",
        });

        // Detect resume intent — when set, planner must ONLY list MISSING files,
        // not re-plan the entire app from scratch.
        const isResume = looksLikeResume(userMessage);
        const fallbackExistingFiles = (files || []).filter((ef: any) => isGeneratedFallbackContent(ef.content));
        const fallbackPaths = orderResumeRepairPaths(fallbackExistingFiles.map((ef: any) => ef.path));
        const resumeRepairPaths = fallbackPaths.slice(0, RESUME_REPAIR_BATCH_SIZE);
        const realExistingPathsList = (files || [])
          .filter((ef: any) => !isGeneratedFallbackContent(ef.content))
          .map((ef: any) => ef.path);

        // (resume-hardening) When the user pastes the prior generation log, extract
        // the planned file list from it and compute "planned − already-written" =
        // pending files that the previous run never finished. This prevents the
        // false "Nothing unfinished found" message when WebSocket dropped mid-run.
        const writtenPathSet = new Set((files || []).map((ef: any) => ef.path));
        const realPathSet = new Set(realExistingPathsList);
        const plannedFromUserMsg = isResume
          ? extractResumePlannedPaths(userMessage, existingPathsList)
          : [];
        const pendingFromLog = plannedFromUserMsg.filter(
          (p) => !realPathSet.has(p) || fallbackPaths.includes(p),
        );

        const resumeBlock = isResume && existingPathsList.length > 0
          ? `\n\n═══ RESUME MODE — CRITICAL ═══\nThis is NOT a new app request. Continue the SAME existing app. Do NOT create a fresh architecture.\n\nThese REAL files already exist and MUST NOT be re-planned or rewritten:\n${realExistingPathsList.length > 0 ? realExistingPathsList.map((p: string) => `  ✅ ${p}`).join("\n") : "  (none yet)"}\n\nThese files are only baseline placeholders/stubs and MUST be regenerated with real code first:\n${resumeRepairPaths.length > 0 ? resumeRepairPaths.map((p: string) => `  🛟 ${p}`).join("\n") : "  (none)"}\n${pendingFromLog.length > 0 ? `\nThe previous run was interrupted before finishing these planned files — finish them now (in this exact order):\n${pendingFromLog.map((p) => `  ⏭️ ${p}`).join("\n")}\n` : ""}\nReturn ONLY placeholder/stub files listed above (max ${RESUME_REPAIR_BATCH_SIZE}) plus truly missing files needed to complete the current app. Do NOT include real existing files. If everything looks complete and no placeholders remain, return an empty list.\n═══ END RESUME MODE ═══\n`
          : "";
        const targetedBlock = targetedFix
          ? `\n\n═══ TARGETED FIX MODE — CRITICAL ═══\nThis is NOT a new app request. Do NOT create a new plan. Do NOT regenerate the whole app.\nExisting files:\n${existingPathsList.map((p: string) => `  - ${p}`).join("\n")}\n${mentionedPaths.length > 0 ? `\nUser explicitly mentioned these file(s); update ONLY these unless impossible:\n${mentionedPaths.map((p) => `  🎯 ${p}`).join("\n")}` : "\nChoose the smallest set of existing files needed to fix the described bug (max 3). For bottom tab/nav clicks, usually update /src/App.tsx and the BottomTabBar/nav component only."}\nReturn ONLY existing file paths that need surgical patches. Never add screens/data/components in targeted fix mode.\n═══ END TARGETED FIX MODE ═══\n`
          : "";

        const dashboardBlock = needsDashboardRules(userMessage) ? `\n${DASHBOARD_RULES}\n` : "";
        const listSys = `You are a senior mobile-app engineer. ${MOBILE_RULES}\n${DATABASE_RULES}${dashboardBlock}\n${supabaseCtx}
${blueprintCtx}${resumeBlock}${targetedBlock}

The user wants to ${mode === "edit" ? "modify their existing mobile app" : "build a brand new mobile app"}.
${planCtx}
${filesCtx}

Return via the plan_files tool the FULL list of files to ${mode === "edit" ? (targetedFix ? "patch surgically (TARGETED FIX MODE)" : isResume ? "create (ONLY missing files — see RESUME MODE above)" : "update") : "create"}.
${isResume || targetedFix
  ? ""
  : (FREEDOM_MODE
      ? `For a NEW app, decide the file structure yourself based on what fits the user's request best. Always include /src/App.tsx as the entry. Use mobile-friendly layouts. Paths must start with / and be valid.`
      : `For a NEW app generate AT LEAST ${minFiles} files. Required structure:
- /src/App.tsx (entry, holds global state like cart/currentTab, switches screens)
- /src/components/BottomTabBar.tsx
- /src/components/TopBar.tsx
- /src/screens/*.tsx (one file per screen listed in the blueprint)
- /src/components/*.tsx (each reusable component listed in the blueprint)
- /src/data/*.ts (mock data — products/posts/messages/etc., RICH realistic dataset)
For EDIT: only files that need to change.
Always include /src/App.tsx if missing.`)} Paths must start with / and be valid.`;

        // (clarify) Allow ONE clarifying question before planning files. We only
        // expose the clarify tool for fresh "create" requests with no existing
        // files — never on edit/resume/targeted-fix where the architecture is
        // already locked in. The model is also free to skip and call plan_files.
        const clarifyAllowed =
          mode === "generate" &&
          !targetedFix &&
          !isResume &&
          existingPathsList.length === 0 &&
          // If the message ALREADY contains a "[Answer to ...]" suffix, the user
          // already answered — don't ask again, just plan.
          !/\[Answer to [^\]]+\]:/i.test(userMessage);

        const planTools = clarifyAllowed
          ? [FILE_LIST_TOOL, CLARIFY_TOOL]
          : [FILE_LIST_TOOL];
        const planToolChoice = clarifyAllowed
          ? "auto"
          : { type: "function", function: { name: "plan_files" } };

        const listRes = await callGateway(apiKey, {
          model: MODEL,
          messages: [
            { role: "system", content: listSys },
            { role: "user", content: userMessage },
          ],
          tools: planTools,
          tool_choice: planToolChoice as any,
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

        // (clarify) If the AI chose to ask a clarifying question, stream it as
        // ask_user and end the run. The frontend will collect the answer and
        // re-invoke this endpoint with the answer appended.
        if (listCall?.function?.name === "ask_clarifying_question") {
          try {
            const args = JSON.parse(listCall.function.arguments || "{}");
            const question = String(args.question || "").trim();
            const options = Array.isArray(args.options)
              ? args.options.map((o: any) => String(o)).filter(Boolean).slice(0, 4)
              : [];
            if (question && options.length >= 2) {
              send({
                type: "ask_user",
                id: `q-${Date.now()}`,
                question,
                options,
                allow_other: args.allow_other !== false,
              });
              send({
                type: "done",
                summary: `❓ Waiting for your answer: ${question}`,
              });
              controller.close();
              return;
            }
          } catch (e) {
            console.error("clarify parse error", e);
          }
          // Fall through if parsing failed — try a regular file plan.
        }

        let fileList: { path: string; purpose: string }[] = [];
        try {
          fileList = JSON.parse(listCall?.function?.arguments || "{}").files || [];
        } catch (e) {
          console.error("file list parse error", e);
        }


        if (targetedFix) {
          const existingSet = new Set(existingPathsList);
          const mentionedSet = new Set(mentionedPaths);
          const plannedExisting = fileList.filter((f) => existingSet.has(f.path));
          const forcedMentioned = mentionedPaths
            .filter((path) => existingSet.has(path) && !plannedExisting.some((f) => f.path === path))
            .map((path) => ({ path, purpose: `Surgically fix the user-reported issue in ${path}; do not change unrelated logic or styling.` }));
          fileList = [...forcedMentioned, ...plannedExisting]
            .filter((f) => mentionedSet.size === 0 || mentionedSet.has(f.path))
            .slice(0, mentionedSet.size > 0 ? mentionedSet.size : 3);
          if (fileList.length === 0 && mentionedSet.size === 0) {
            fileList = existingPathsList
              .filter((path: string) => /\/src\/App\.tsx$|BottomTab|TabBar|Nav/i.test(path))
              .slice(0, 3)
              .map((path: string) => ({ path, purpose: `Surgically fix the user-reported click/navigation issue in ${path}; do not change unrelated logic or styling.` }));
          }
        }

        if (isResume && fallbackPaths.length > 0) {
          const planned = new Set(fileList.map((f) => f.path));
          const repairEntries = resumeRepairPaths
            .filter((path) => !planned.has(path))
            .map((path) => {
              const base = path.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "file";
              return {
                path,
                purpose: `Replace the current baseline placeholder for ${base} with real production code that matches the existing app structure.`,
              };
            });
          fileList = [...repairEntries, ...fileList];
        }

        // (resume-hardening) Force-merge any pending files extracted from the user's
        // pasted log so the AI can't shrug and return an empty list when its
        // freshly-generated plan happens to skip them.
        if (isResume && pendingFromLog.length > 0) {
          const planned = new Set(fileList.map((f) => f.path));
          const pendingEntries = pendingFromLog
            .filter((path) => !planned.has(path) && !realPathSet.has(path))
            .map((path) => {
              const base = path.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "file";
              return {
                path,
                purpose: `Continue the previous interrupted run: write the complete production-ready ${base} file consistent with the existing app structure.`,
              };
            });
          fileList = [...pendingEntries, ...fileList];
        }

        if (isResume && realExistingPathsList.length > 0) {
          // Only filter out REAL files — keep placeholder/stub files so they get rewritten.
          const realSet = new Set(realExistingPathsList.filter((p) => !fallbackPaths.includes(p)));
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
        //   1. config + App.tsx (entry MUST be early so even partial generations boot)
        //   2. data    (mock JSON arrays — no imports of project code)
        //   3. types & utils (pure TS, imported by everything)
        //   4. components (reusable, imported by screens & App)
        //   5. screens   (import components + types + data)
        //   6. anything else
        // NOTE: App.tsx promoted to tier 1 (was tier 6). If generation gets
        // interrupted halfway, the project still has a working entry point —
        // screens may show "coming soon" stubs but the app boots and routes.
        const fileTier = (path: string): number => {
          const p = path.toLowerCase();
          if (p.endsWith("package.json") || p.endsWith("tsconfig.json") || p.endsWith("index.html")) return 1;
          if (p.endsWith("/app.tsx") || p.endsWith("/src/app.tsx")) return 1;
          if (p.includes("/data/") || p.endsWith("/mock.ts") || p.endsWith("/mockdata.ts")) return 2;
          if (p.endsWith("/types.ts") || p.endsWith("/utils.ts") || p.endsWith("/helpers.ts") ||
              p.endsWith("/constants.ts") || p.includes("/lib/") || p.includes("/utils/") ||
              p.includes("/types/")) return 3;
          if (p.includes("/components/")) return 4;
          if (p.includes("/screens/") || p.includes("/pages/")) return 5;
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
              : targetedFix
                ? `📋 Will patch ${fileList.length} file${fileList.length === 1 ? "" : "s"}: ${fileList.map((f) => f.path.split("/").pop()).join(" → ")}`
                : `📋 Will create ${fileList.length} files (dependency-ordered): ${fileList.map((f) => f.path.split("/").pop()).join(" → ")}`,
        });

        // ═══ DATA CONTRACT — derive once, inject everywhere ═══
        // For NEW app generation, ask the AI to define the EXACT shape of the
        // mock data file. We then force the mock file to match this shape and
        // tell every screen which keys/fields it can rely on. This eliminates
        // the "_mock.default is undefined" / shape-mismatch class of bugs.
        // Skip in targeted-fix and resume modes (we keep existing shape there).
        let dataContract: DataContract | null = null;
        // FREEDOM_MODE: skip data-contract derivation entirely. Re-enable by flipping the flag.
        const mockFileInPlan = (!FREEDOM_MODE && mode === "generate" && !targetedFix && !isResume)
          ? findMockFilePath(fileList)
          : null;

        if (mockFileInPlan) {
          send({ type: "status", message: "📐 Defining data contract for this app..." });
          try {
            const contractSys = `You are a senior mobile-app data architect. Based on the user request and plan, define the EXACT data shape the app's mock file must export.

${planCtx}

Planned files for this app:
${fileList.map((f) => `  - ${f.path}  — ${f.purpose}`).join("\n")}

The mock data file is: ${mockFileInPlan}

RULES:
- Add ONLY the keys this specific app actually needs. A portfolio app might need {projects, about, contact}; a food app might need {restaurants, categories, cart, user}; a fitness app might need {workouts, stats, profile, history}. Use what THIS app needs — no more, no less.
- For each array key, list the fields each item has (id, title, image, etc.) and a realistic minItems count (usually 3-8).
- For each object key, list the fields it contains.
- Field types should be simple TypeScript hints: "string", "number", "boolean", "string[]", "object {label, url}".
- Return via the define_data_contract tool.`;

            const cRes = await callGateway(apiKey, {
              model: MODEL,
              messages: [
                { role: "system", content: contractSys },
                { role: "user", content: userMessage },
              ],
              tools: [CONTRACT_TOOL],
              tool_choice: { type: "function", function: { name: "define_data_contract" } },
            });
            if (cRes.ok) {
              const cData = await cRes.json();
              const cCall = cData.choices?.[0]?.message?.tool_calls?.[0];
              if (cCall?.function?.name === "define_data_contract") {
                try {
                  const args = JSON.parse(cCall.function.arguments);
                  if (args && Array.isArray(args.keys) && args.keys.length > 0) {
                    dataContract = {
                      filePath: args.filePath || mockFileInPlan,
                      exportType: args.exportType === "named" ? "named" : "default",
                      exportName: args.exportName,
                      keys: args.keys.map((k: any) => ({
                        name: String(k.name),
                        shape: k.shape === "object" || k.shape === "scalar" ? k.shape : "array",
                        fields: Array.isArray(k.fields)
                          ? k.fields.map((f: any) => ({ name: String(f.name), type: String(f.type) }))
                          : [],
                        minItems: typeof k.minItems === "number" ? k.minItems : undefined,
                      })),
                    };
                    const keyNames = dataContract.keys.map((k) => k.name).join(", ");
                    send({
                      type: "status",
                      message: `📐 Contract: ${dataContract.exportType} export with keys { ${keyNames} } → mock + screens locked to this shape.`,
                    });
                  }
                } catch (e) {
                  console.error("contract parse error", e);
                }
              }
            }
          } catch (e) {
            console.error("contract call error", e);
          }
          if (!dataContract) {
            send({
              type: "status",
              message: "⚠️ Could not derive a data contract — proceeding without one (shape mismatches possible).",
            });
          }
        }
        // ═══ END DATA CONTRACT ═══

        // ---- Layer 2.5: Pre-generate STUBS for every planned file ----
        // Save them immediately so the preview ALWAYS has a working baseline.
        // If AI generation later fails for any file, the stub stays — preview never breaks.
        // For EDIT mode the file already exists in `files` (= previous_version), so we skip stubs.
        const stubByPath = new Map<string, string>();
        if (ENABLE_BASELINE_STUBS && mode === "generate") {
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

        // (Two-pass generation removed — single-pass writeFullFile only.)

        // Helper: ask AI to write a fresh full file (RAW text mode — no tool calls).
        // (m) `model` parameter lets the validation loop rotate to fallback models.
        const writeFullFile = async (
          f: { path: string; purpose: string },
          extraGuidance = "",
          model: string = MODEL,
          stateSnapshot: string = ""
        ): Promise<string> => {
          // ── Inject the data contract into either the mock file or its consumers ──
          let contractBlock = "";
          if (dataContract) {
            if (f.path === dataContract.filePath) {
              contractBlock = `\n${renderContractForMockFile(dataContract)}\n`;
            } else {
              contractBlock = `\n${renderContractForConsumer(dataContract)}\n`;
            }
          }

          const writeSys = `You are a senior mobile-app engineer writing ONE file. ${MOBILE_RULES}\n${DATABASE_RULES}${needsDashboardRules(userMessage) ? `\n${DASHBOARD_RULES}\n` : ""}\n${supabaseCtx}
${blueprintCtx}

${planCtx}
${contractBlock}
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
          model: string = REPAIR_MODEL,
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
${DATABASE_RULES}
${needsDashboardRules(userMessage) ? DASHBOARD_RULES : ""}
${supabaseCtx}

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
            model: REPAIR_MODEL,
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
            // Single-pass generation only — simpler, fewer AI calls, less confusion.
            try {
              send({ type: "status", message: `📝 Writing ${f.path} (${i + 1}/${fileList.length})...` });
              content = await writeFullFile(f, "", MODEL, stateSnapshot);
            } catch (e: any) {
              if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                controller.close();
                return;
              }
              send({ type: "status", message: `⚠️ Skipped ${f.path.split("/").pop()} (gateway error) — ask me to retry it.` });
              continue;
            }
          }
        
          if (!content) {
            send({ type: "status", message: `⚠️ Empty output for ${f.path.split("/").pop()} — skipping. Ask me to retry it.` });
            continue;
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

          // ── Layer 1.5: Semantic Runtime Guard ──────────────────────────
          // Zero tokens. Catches hook-returned vars used without null guards
          // (e.g. `balance.toFixed()` when balance can be undefined on mount).
          // Auto-fixes the obvious cases; escalates the rest to Claude.
          const semFix = semanticAutoFix(f.path, content);
          if (semFix.fixes.length > 0) {
            content = semFix.content;
            send({
              type: "status",
              message: `🛡️ Semantic fix ${f.path.split("/").pop()}: ${semFix.fixes.slice(0, 3).join("; ")}${semFix.fixes.length > 3 ? ` (+${semFix.fixes.length - 3} more)` : ""}.`,
            });
          }

          const semIssues = analyzeSemanticRisks(f.path, content);
          const semErrors = semIssues.filter((i) => i.severity === "error");

          if (semErrors.length > 0) {
            send({
              type: "status",
              message: `🧠 ${semErrors.length} semantic runtime risk${semErrors.length === 1 ? "" : "s"} in ${f.path.split("/").pop()} — asking Claude to fix...`,
            });
            try {
              const claudeFixed = await claudeReviewFix(
                {
                  path: f.path,
                  brokenContent: content,
                  errorMessage: renderSemanticIssuesForPrompt(semIssues),
                  errorLine: semErrors[0].line,
                  errorColumn: semErrors[0].column,
                },
                apiKey,
              );
              if (claudeFixed) {
                const syntaxErr = validateCode(f.path, claudeFixed);
                if (!syntaxErr) {
                  const semAfter = analyzeSemanticRisks(f.path, claudeFixed);
                  const semErrorsAfter = semAfter.filter((i) => i.severity === "error");
                  if (semErrorsAfter.length < semErrors.length) {
                    content = claudeFixed;
                    send({
                      type: "status",
                      message: semErrorsAfter.length === 0
                        ? `✅ Semantic fix applied to ${f.path.split("/").pop()} — no more runtime crash risks.`
                        : `🔶 Semantic errors reduced in ${f.path.split("/").pop()}: ${semErrors.length} → ${semErrorsAfter.length}.`,
                    });
                  } else {
                    send({
                      type: "status",
                      message: `⚠️ Claude semantic fix did not reduce errors in ${f.path.split("/").pop()} — keeping previous version.`,
                    });
                  }
                } else {
                  send({
                    type: "status",
                    message: `⚠️ Claude semantic fix introduced a syntax error in ${f.path.split("/").pop()} — keeping previous version.`,
                  });
                }
              }
            } catch (e: any) {
              console.error("[Semantic Guard] claudeReviewFix failed:", e);
              // Non-fatal — continue with whatever auto-fix gave us
            }
          }
          // ── End Layer 1.5 ───────────────────────────────────────────────

          // ── Contract validation for the mock data file ──
          // If this is the mock file and it doesn't match the agreed shape,
          // give the AI ONE chance to rewrite it with the contract enforced.
          if (dataContract && f.path === dataContract.filePath) {
            const issues = validateMockAgainstContract(content, dataContract);
            const errors = issues.filter((i) => i.severity === "error");
            if (errors.length > 0) {
              send({
                type: "status",
                message: `📐 Mock file violates contract: ${errors.map((e) => e.message).join(" | ")} — regenerating...`,
              });
              try {
                const fresh = await writeFullFile(
                  f,
                  `\nPREVIOUS ATTEMPT VIOLATED THE DATA CONTRACT:\n${errors.map((e) => `  - ${e.message}`).join("\n")}\n\nFIX: re-read the DATA CONTRACT block above and produce a file that matches it EXACTLY (correct export type, all required keys, all required fields).`,
                  MODEL,
                  ""
                );
                if (fresh && fresh.trim().length > 0) {
                  content = fresh;
                  const issues2 = validateMockAgainstContract(content, dataContract);
                  const errs2 = issues2.filter((i) => i.severity === "error");
                  if (errs2.length === 0) {
                    send({ type: "status", message: `📐 Mock file now matches contract.` });
                  } else {
                    send({
                      type: "status",
                      message: `⚠️ Mock file still violates contract after retry — accepting anyway (consumers may crash).`,
                    });
                  }
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
              }
            } else {
              send({ type: "status", message: `📐 Mock file matches contract ✓` });
            }
          }

          // ── Contract validation for CONSUMER files (screens/components) ──
          // If a screen accesses keys that aren't in the contract, give the AI
          // ONE chance to rewrite it using only the valid keys/fields.
          if (dataContract && f.path !== dataContract.filePath) {
            const cIssues = validateConsumerAgainstContract(f.path, content, dataContract);
            const cErrors = cIssues.filter((i) => i.severity === "error");
            const cWarns = cIssues.filter((i) => i.severity === "warn");
            if (cErrors.length > 0) {
              send({
                type: "status",
                message: `📐 ${f.path.split("/").pop()} accesses unknown contract keys — regenerating...`,
              });
              try {
                const fresh = await writeFullFile(
                  f,
                  `\nPREVIOUS ATTEMPT VIOLATED THE DATA CONTRACT (consumer side):\n${cErrors.map((e) => `  - ${e.message}`).join("\n")}\n\nFIX: re-read the DATA CONTRACT block above. Use ONLY the keys + fields listed there. Do NOT invent new keys. Guard arrays with Array.isArray() and use optional chaining for objects.`,
                  MODEL,
                  ""
                );
                if (fresh && fresh.trim().length > 0) {
                  content = fresh;
                  const cIssues2 = validateConsumerAgainstContract(f.path, content, dataContract);
                  const cErrs2 = cIssues2.filter((i) => i.severity === "error");
                  if (cErrs2.length === 0) {
                    send({ type: "status", message: `📐 ${f.path.split("/").pop()} now matches contract ✓` });
                  } else {
                    send({
                      type: "status",
                      message: `⚠️ ${f.path.split("/").pop()} still accesses unknown keys after retry — accepting (may crash at runtime).`,
                    });
                  }
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
              }
            } else if (cWarns.length > 0) {
              send({
                type: "status",
                message: `📐 ${f.path.split("/").pop()}: ${cWarns[0].message.split(" — ")[1] ?? "missing array guard"} (non-blocking)`,
              });
            }
          }

          // Simplified validation: only Babel parse. Import/type/smoke errors
          // surface at runtime (caught by the preview's auto-heal pipeline).
          const runValidation = (c: string): ValidationError | null =>
            validateCode(f.path, c);

          let err = runValidation(content);
          let patchAttempts = 0;
          let rewriteAttempts = 0;
          // (l) Track every failed patch replacement so the AI doesn't propose the same fix twice.
          const previousPatchAttempts: string[] = [];
          // (m) Repair model — Claude Sonnet 4.6 is far better at surgical patches
          // and understanding cascade errors than Grok. Grok only writes the first draft.
          let currentModel = REPAIR_MODEL;
          // Per-file repair budget. NOTE: Babel only surfaces the FIRST syntax
          // error per pass. So a file with 5 broken lines will burn 5 patch
          // attempts even though each one is a different bug. Budget must be
          // generous enough to clear several real errors before falling back to
          // a full rewrite. Increased per user feedback: previously 4 patches +
          // 3 rewrites was too tight for files with many cascading issues.
          const MAX_PATCH = 8;
          const MAX_REWRITE = 5;
          // Track which lines we've already tried to patch — if we keep landing
          // on the SAME line after a "fix", the patch isn't making progress and
          // we should jump to a rewrite instead of burning more patch attempts.
          let lastErrLine: number | null = null;
          let stuckOnSameLineCount = 0;
          let errorIndex = 0;

          while (err && (patchAttempts < MAX_PATCH || rewriteAttempts < MAX_REWRITE)) {
            // Track whether this is a NEW error (different line) or the SAME
            // line we just tried to fix. Same-line repeats mean no progress.
            const currentErrLine = err.line ?? null;
            if (currentErrLine !== null && currentErrLine === lastErrLine) {
              stuckOnSameLineCount++;
            } else {
              stuckOnSameLineCount = 0;
              errorIndex++;
            }
            lastErrLine = currentErrLine;

            // (Layer 1) Before burning AI tokens on a retry, try local repair again.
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
                  err = errAfterLocal;
                }
              }
            }

            // (cascade) Skip targeted patches when the error looks like a cascade
            // (unclosed JSX, unbalanced braces, error near EOF). Patching a
            // symptom won't fix the root cause — go straight to full rewrite.
            const cascade = isCascadeError(err, content);
            if (cascade && patchAttempts === 0) {
              send({
                type: "status",
                message: `⚡ Cascade error detected in ${f.path.split("/").pop()} — skipping patch, full rewrite (model: ${currentModel.split("/").pop()}).`,
              });
              patchAttempts = MAX_PATCH; // force-skip patch path
            }

            // If we've patched the same line 2+ times with no progress, the
            // model is stuck — force a full rewrite instead of burning more
            // patch attempts on a fix that clearly isn't working.
            if (stuckOnSameLineCount >= 2 && patchAttempts < MAX_PATCH) {
              send({
                type: "status",
                message: `⚠️ Stuck on line ${currentErrLine ?? "?"} of ${f.path.split("/").pop()} after ${stuckOnSameLineCount} patches — escalating to full rewrite.`,
              });
              patchAttempts = MAX_PATCH; // force-skip patch path → go to rewrite
              stuckOnSameLineCount = 0;
            }

            // (l) Targeted patch with rich error context. Skip for import errors
            // (those need a full rewrite with the valid path list).
            if (err.kind !== "import" && patchAttempts < MAX_PATCH) {
              patchAttempts++;
              send({
                type: "status",
                message: `🔧 Error #${errorIndex} in ${f.path.split("/").pop()} at line ${err.line ?? "?"} — fix attempt ${patchAttempts}/${MAX_PATCH} (model: ${currentModel.split("/").pop()})...`,
              });
              const beforePatch = content;
              const patched = await fixWithPatch(f.path, content, err, previousPatchAttempts, currentModel);
              if (patched && patched !== beforePatch) {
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
              const nm = nextModel(currentModel);
              if (nm && nm !== currentModel) {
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

          // ═══ LAYER 2: Claude (via OpenRouter) deep review fallback ═══
          // Layer 1 (validator + autofix + localfix + patch + rewrite) couldn't fix it.
          // Last resort: send broken file + error to Claude 3.5 Sonnet for a semantic rewrite.
          if (err && ENABLE_CLAUDE_LAYER_2) {
            send({
              type: "status",
              message: `🧠 Layer 2: Claude reviewing ${f.path.split("/").pop()} (${err.message.slice(0, 60)}...)`,
            });
            try {
              const claudeFixed = await claudeReviewFix(
                {
                  path: f.path,
                  brokenContent: content,
                  errorMessage: err.message,
                  errorLine: err.line,
                  errorColumn: err.column,
                },
                apiKey,
              );
              if (claudeFixed) {
                const claudeErr = runValidation(claudeFixed);
                if (!claudeErr) {
                  content = claudeFixed;
                  err = null;
                  send({
                    type: "status",
                    message: `✅ Claude Layer 2 fixed ${f.path.split("/").pop()}.`,
                  });
                } else {
                  send({
                    type: "status",
                    message: `⚠️ Claude Layer 2 returned still-broken code for ${f.path.split("/").pop()}.`,
                  });
                }
              }
            } catch (e) {
              console.error("[Layer 2] Claude review failed:", e);
            }
          }

          // Smart Fallback disabled — user prefers the AI to write real code.
          // If generation fails, we skip the file (preserving last-known-good or nothing)
          // so the user can ask the AI to retry it without placeholders polluting the project.
          let usedFallback = false;
          if (err && ENABLE_SMART_FALLBACK) {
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

          // ═══ INTERACTION VALIDATOR ═══
          // After Babel passes, statically check that buttons/tabs aren't dead.
          // For tab bars + App.tsx errors are blocking — try ONE rewrite to fix.
          // For other files we only emit a warning status (don't block shipping).
          // FREEDOM_MODE: skip the interaction validator entirely.
          if (!FREEDOM_MODE && !usedFallback) {
            const ix = validateInteractions(f.path, content);
            const ixErrs = ix.filter((i) => i.severity === "error");
            const ixWarns = ix.filter((i) => i.severity === "warn");
            const isCriticalFile = /BottomTabBar|TabBar|BottomNav|Tabs|\/App\.tsx$/i.test(f.path);

            if (ixErrs.length > 0 && isCriticalFile) {
              send({
                type: "status",
                message: `🖱️ Interaction issue in ${f.path.split("/").pop()}: ${ixErrs[0].message} — asking AI to wire real handlers...`,
              });
              try {
                const guidance = `\nPREVIOUS ATTEMPT HAD BROKEN INTERACTIONS — fix these:\n${renderInteractionIssuesForPrompt(ix)}\n\nMUST: every <button>/<Pressable> needs a real onClick that calls back into a setter prop (onTabChange / setActiveTab / onSelect). NEVER use onClick={() => {}} dead handlers. App.tsx must hold useState for the active tab and pass setActiveTab down to the tab bar.`;
                const fresh = await writeFullFile(f, guidance, currentModel, "");
                if (fresh && fresh.trim().length > 0) {
                  const freshErr = runValidation(fresh);
                  if (!freshErr) {
                    content = fresh;
                    const ix2 = validateInteractions(f.path, content);
                    const ix2Errs = ix2.filter((i) => i.severity === "error");
                    if (ix2Errs.length === 0) {
                      send({ type: "status", message: `🖱️ Interactions wired correctly now ✓` });
                    } else {
                      send({
                        type: "status",
                        message: `⚠️ ${f.path.split("/").pop()} still has interaction issues — shipping anyway, smoke test will retry.`,
                      });
                    }
                  }
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
              }
            } else if (ixWarns.length > 0) {
              send({
                type: "status",
                message: `🖱️ ${f.path.split("/").pop()}: ${ixWarns[0].message}`,
              });
            }
          }
          // ═══ END INTERACTION VALIDATOR ═══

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

          const runValidation2 = (path: string, c: string): ValidationError | null =>
            validateCode(path, c);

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

        // ═══ POST-GENERATION SMOKE TEST ═══
        // Trace the main user flow across files: App.tsx → tab bar → setter →
        // conditional screen rendering → mock data consumption. If the chain is
        // broken, ask the AI to fix the SINGLE most-responsible file (usually
        // App.tsx) — one targeted rewrite, capped at 1 attempt.
        // FREEDOM_MODE: skip the post-generation smoke trace entirely.
        if (!FREEDOM_MODE && mode === "generate" && writtenFiles.length >= 2) {
          const filesForTrace = writtenFiles.map((w: any) => ({ path: w.path, content: w.content }));
          const contractKeys = dataContract ? dataContract.keys.map((k) => k.name) : [];
          let flowIssues = smokeTraceFlow(filesForTrace, contractKeys);
          let flowErrs = flowIssues.filter((i) => i.severity === "error");

          if (flowErrs.length === 0 && flowIssues.length === 0) {
            send({ type: "status", message: `🧪 Smoke test passed — main user flow is wired end-to-end.` });
          } else if (flowErrs.length === 0) {
            send({
              type: "status",
              message: `🧪 Smoke test: ${flowIssues.length} warning${flowIssues.length === 1 ? "" : "s"} (non-blocking) — ${flowIssues[0].message}`,
            });
          } else {
            const target = pickPrimaryFixTarget(flowIssues);
            send({
              type: "status",
              message: `🧪 Smoke test FAILED (${flowErrs.length} error${flowErrs.length === 1 ? "" : "s"}) — main flow broken. Auto-fixing ${target?.split("/").pop() ?? "primary file"}...`,
            });

            if (target) {
              const targetIdx = writtenFiles.findIndex((w) => w.path === target);
              const purposeFromPlan = (fileList as any[]).find((x) => x.path === target)?.purpose ?? "Orchestration entry";

              try {
                const guidance = `\nPOST-GENERATION SMOKE TEST FAILED — the main user flow of this app is broken. Fix this file so all flow errors below are resolved:\n\n${renderFlowIssuesForPrompt(flowIssues)}\n\nMUST:\n- App.tsx must hold useState for the active tab (e.g. const [activeTab, setActiveTab] = useState('home'))\n- App.tsx must import and render the tab bar with a setter prop (e.g. <BottomTabBar activeTab={activeTab} onTabChange={setActiveTab} />)\n- App.tsx must conditionally render every screen based on activeTab (switch/ternary/object map)\n- Tab bar buttons must call onTabChange(tab.id) on click — no dead handlers\n- Every screen must actually consume the mock data fields it was given\n\nReturn the COMPLETE fixed file. Keep all existing UI/styling unless it directly causes a flow error.`;
                const fresh = await writeFullFile(
                  { path: target, purpose: purposeFromPlan },
                  guidance,
                  MODEL,
                  ""
                );
                if (fresh && fresh.trim().length > 20) {
                  const ferr = validateCode(target, fresh);
                  if (!ferr) {
                    if (targetIdx >= 0) (writtenFiles[targetIdx] as any) = { path: target, content: fresh, isFallback: false };
                    send({ type: "file", path: target, content: fresh });
                    const filesForTrace2 = writtenFiles.map((w: any) => ({ path: w.path, content: w.content }));
                    flowIssues = smokeTraceFlow(filesForTrace2, contractKeys);
                    flowErrs = flowIssues.filter((i) => i.severity === "error");
                    if (flowErrs.length === 0) {
                      send({ type: "status", message: `🧪 Smoke test now passes after auto-fix ✓` });
                    } else {
                      send({
                        type: "status",
                        message: `🧪 Smoke test still failing after auto-fix (${flowErrs.length} error${flowErrs.length === 1 ? "" : "s"}) — first issue: ${flowErrs[0].message}`,
                      });
                    }
                  } else {
                    send({
                      type: "status",
                      message: `🧪 Auto-fix produced syntax error (${ferr.message}) — keeping previous version. Ask me to "fix ${target.split("/").pop()}" to retry.`,
                    });
                  }
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
                send({ type: "status", message: `🧪 Smoke test auto-fix failed (${e.message ?? "unknown"}) — proceeding with current files.` });
              }
            }
          }
        }
        // ═══ END SMOKE TEST ═══

        // ═══ API CONTRACT VALIDATOR ═══
        // Catches the silent-fail bug where a hook exports `playSong(index)`
        // but a screen calls `playSong(song, index)` — extra args ignored, UI
        // appears dead. Runs once across all written files; if mismatches found,
        // ONE targeted rewrite of the consumer file with explicit signature
        // guidance. Capped at 1 retry per file to bound cost.
        if (!FREEDOM_MODE && mode === "generate" && writtenFiles.length >= 2) {
          const filesForApi = writtenFiles.map((w: any) => ({ path: w.path, content: w.content }));
          let apiIssues = validateApiContracts(filesForApi);
          let apiErrs = apiIssues.filter((i) => i.severity === "error");

          if (apiErrs.length === 0) {
            send({ type: "status", message: `🔗 API contract check passed — all hook/util signatures match their call sites.` });
          } else {
            const target = pickApiFixTarget(apiIssues);
            send({
              type: "status",
              message: `🔗 API contract MISMATCH (${apiErrs.length} error${apiErrs.length === 1 ? "" : "s"}) — buttons may appear dead. Auto-fixing ${target?.split("/").pop() ?? "consumer file"}...`,
            });

            if (target) {
              const targetIdx = writtenFiles.findIndex((w) => w.path === target);
              const purposeFromPlan = (fileList as any[]).find((x) => x.path === target)?.purpose ?? "Consumer of hooks/utils";
              const targetIssues = apiIssues.filter((i) => i.file === target);

              try {
                const guidance = `\nAPI CONTRACT MISMATCH DETECTED — your previous version passes wrong arguments to imported functions / destructures keys that don't exist. This is a SILENT bug: no error shows but clicks do nothing because extra args are ignored.\n\n${renderApiContractIssuesForPrompt(targetIssues)}\n\nFIX RULES:\n- For every flagged call, OPEN the imported hook/util file in your mind and check its EXACT param list. Match arg count and order.\n- For every flagged destructure, only pull keys the hook actually returns. Remove or rename the rest.\n- Do NOT change the hook signature — fix the CALLER to match.\n- Return the COMPLETE fixed file. Keep all UI/styling intact.`;
                const fresh = await writeFullFile(
                  { path: target, purpose: purposeFromPlan },
                  guidance,
                  REPAIR_MODEL,
                  "",
                );
                if (fresh && fresh.trim().length > 20) {
                  const ferr = validateCode(target, fresh);
                  if (!ferr) {
                    if (targetIdx >= 0) (writtenFiles[targetIdx] as any) = { path: target, content: fresh, isFallback: false };
                    send({ type: "file", path: target, content: fresh });
                    const filesForApi2 = writtenFiles.map((w: any) => ({ path: w.path, content: w.content }));
                    apiIssues = validateApiContracts(filesForApi2);
                    apiErrs = apiIssues.filter((i) => i.severity === "error");
                    if (apiErrs.length === 0) {
                      send({ type: "status", message: `🔗 API contract now matches ✓` });
                    } else {
                      send({
                        type: "status",
                        message: `🔗 API contract still has ${apiErrs.length} mismatch${apiErrs.length === 1 ? "" : "es"} — first: ${apiErrs[0].message}`,
                      });
                    }
                  } else {
                    send({
                      type: "status",
                      message: `🔗 API contract auto-fix produced syntax error — keeping previous version.`,
                    });
                  }
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
                send({ type: "status", message: `🔗 API contract auto-fix failed (${e.message ?? "unknown"}) — proceeding.` });
              }
            }
          }
        }
        // ═══ END API CONTRACT VALIDATOR ═══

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
            return `${header}${tip}\n\n${fileList2}\n\nCheck the live preview to see your app running.${sqlReport || ""}`;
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
    const { mode, userMessage, plan, files, projectId } = await req.json();
    const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY");
    if (!OPENROUTER_API_KEY) throw new Error("OPENROUTER_API_KEY not configured");

    const authHeader = req.headers.get("Authorization");
    const [supabaseCtx, errorHistoryCtx] = await Promise.all([
      buildSupabaseContext(projectId ?? null, authHeader),
      buildErrorHistoryContext(projectId ?? null, authHeader),
    ]);
    // Append error-memory block to the supabase context — both prompts already
    // splice supabaseCtx into the system message verbatim, so this piggybacks
    // without needing to thread a new parameter through every call site.
    const fullCtx = supabaseCtx + (errorHistoryCtx || "");

    if (mode === "generate" || mode === "edit") {
      return handleGenerateStream(mode, userMessage, plan, files || [], OPENROUTER_API_KEY, fullCtx, projectId ?? null, authHeader);
    }
    return handlePlanOrChat(mode, userMessage, OPENROUTER_API_KEY, fullCtx, projectId ?? null, authHeader);
  } catch (e) {
    console.error("ai-chat error:", e);
    return jsonError(500, e instanceof Error ? e.message : "Unknown error");
  }
});
