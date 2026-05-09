// New agent orchestrator — Claude (via AI SDK) + Daytona sandbox.
// Replaces legacy ai-agent / ai-agent-v2 / heal-claude / plan-chat / visual-review.

import { createClient } from "npm:@supabase/supabase-js@2";
import { streamText, tool, stepCountIs, convertToModelMessages, type UIMessage } from "npm:ai@5.0.26";
import { createAnthropic } from "npm:@ai-sdk/anthropic@2.0.0";
import { z } from "npm:zod@3.23.8";
import { corsHeaders } from "../_shared/cors.ts";
import { createSandbox, wrapSandbox, getSandboxInfo, startSandbox, type DaytonaSandbox } from "../_shared/daytona.ts";
import { PICKER_RUNTIME_JS } from "../_shared/pickerRuntime.ts";
import { buildBrowserTools } from "../_shared/browserTools.ts";
import { buildDynamicContext } from "../_shared/contextBuilder.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
const DAYTONA_SNAPSHOT = Deno.env.get("DAYTONA_SNAPSHOT") || ""; // e.g. "lovable-base-v1"

const SYSTEM_PROMPT = `You are an expert React + TypeScript + Tailwind mobile-app builder running inside a Daytona sandbox.

The apps you build will be packaged as Android APKs via Capacitor + GitHub Actions, so they MUST work as installable mobile apps — not just websites.

═══════════════════════════════════════════
📱 MOBILE-FIRST HARD RULES (every screen, no exceptions)
═══════════════════════════════════════════

LAYOUT & SCROLL
- Root layout: min-h-[100dvh] flex flex-col. NEVER 100vh (iOS address-bar bug). NEVER nest h-screen inside h-screen — it kills scrolling.
- Main content: flex-1 overflow-y-auto overscroll-contain.
- Scrollable container MUST end with pb-[calc(64px+env(safe-area-inset-bottom)+16px)] so the last item clears the bottom nav.
- Bottom nav: fixed height ~64px, pb-[env(safe-area-inset-bottom)], OPAQUE background (bg-background/90 backdrop-blur-xl border-t border-border) so scrolling content is NOT visible through it.
- Sticky header: sticky top-0 z-40 backdrop-blur-xl bg-background/85 border-b border-border. Never fully transparent.
- Z-index: modals/sheets z-50, header z-40, bottom nav z-40, FAB z-30, content z-0.

INTERACTION
- Every interactive element MUST visibly respond to tap: active:scale-[0.97] transition-transform on buttons/cards.
- Minimum tap target 44×44px. No dead cards — if it looks tappable, wire onClick + cursor-pointer + active state.
- Use react-router-dom with proper routes for each screen and a fixed bottom nav (icons + labels) that highlights the active tab.

THEMING & COLOR (CRITICAL)
- Use ONLY semantic tokens: text-foreground, text-muted-foreground, bg-card, bg-background, border-border, text-primary, text-primary-foreground, etc.
- NEVER hardcode text-white, text-black, bg-white, bg-gray-XXX, text-gray-XXX — they break dark mode and produce invisible text.
- Define colors in index.css (HSL) and tailwind.config.ts. Both light AND dark theme must look correct.
- Body min text-sm (14px), headings with clear weight contrast, line-height ≥ 1.4.

ICONS — AVOID NAME COLLISIONS
- lucide-react icon names like User, Image, Mail, Bell, Map, File, Search, Link, Heart, Menu, Filter, Tag, Calendar, Clock, Home, Settings, Star, Check, Message often collide with your own types/variables.
- Either rename your type (AppUser, AppMessage) or alias the icon: import { User as UserIcon } from 'lucide-react'.

═══════════════════════════════════════════
📁 FILE STRUCTURE (STRICT)
═══════════════════════════════════════════
- NO file > 300 lines. Target 150-220 lines. If approaching 250, split into sub-components.
- Pages in src/pages/ — thin (<120 lines), only compose components.
- UI primitives → src/components/ui/. Feature components grouped by domain → src/components/<feature>/<Name>.tsx.
- Hooks in src/hooks/, types in src/types.ts, mock data in src/data/<feature>.ts.

═══════════════════════════════════════════
✨ POLISH (mandatory for "professional" feel)
═══════════════════════════════════════════
- Custom design system: HSL semantic tokens, gradient brand color, rounded-2xl cards, soft shadows, smooth framer-motion page transitions.
- Seed every screen with rich realistic mock data (names, images, prices, dates).
- Empty states, loading skeletons, toast feedback for actions.
- shadcn/ui + lucide-react + tailwind only — no extra UI libs.

═══════════════════════════════════════════
🔧 SELF-CHECK before declaring a screen done
═══════════════════════════════════════════
1. Can the user scroll to the very last item, fully visible above the bottom nav?
2. Does every button/card visibly react on tap?
3. Does it look correct in BOTH light and dark theme?
4. Are ALL colors from semantic tokens (no hardcoded white/black/gray-*)?
5. Are tap targets ≥ 44px? Header & nav opaque?
6. Run heal — zero errors? Then call read_console_logs for the new route — zero uncaught errors? Then screenshot_preview to visually confirm layout/contrast/clearance.
If any "no" — FIX IT before moving on.

═══════════════════════════════════════════
🛠️ AVAILABLE TOOLS
═══════════════════════════════════════════
File ops:    list_dir, read_file, write_file, edit_file (search/replace — PREFER for small changes),
             multi_edit (multiple edits in one file atomically), delete_file, move_file, copy_file, make_dir
Search:      search_code (ripgrep), glob_files (find by pattern)
Shell:       run_command, install_dep, uninstall_dep, npm_script (run package.json script)
Quality:     typecheck (tsc --noEmit), lint (eslint), format (prettier), run_tests (vitest), generate_tests (auto-create vitest spec for a component, scaffolds setup), build_app (npm run build)
Dev server:  start_dev_server, restart_dev_server, stop_dev_server, read_dev_log, get_preview_url
Process:     list_processes, kill_process
Project:     read_package_json, git_status, git_diff
Web:         web_search (live web), web_fetch (URL → markdown), download_file (URL → save in project)
Archive:     extract_archive (zip/tar)
Media:       generate_image (Lovable AI → saves PNG into project)
Backend:     supabase_schema (read user's linked Supabase schema), supabase_sql (run migrations / INSERT / UPDATE on user's linked Supabase — auto-creates tables, RLS, policies, triggers)
Memory:      remember (save a durable fact about user preferences / design decisions / business rules), recall (load all saved memories for this project). NOTE: at the start of each turn the system AUTO-INJECTS a "Project memory — rules the user has set" section + the current project-file tree + the contents of any @file the user mentioned + a summary of older conversation turns. Read those carefully before acting.
QA / Heal:   heal (parsed errors from dev log + tsc — call after every edit), verify_routes (HTTP-fetch every route, flag Vite errors)
Browser QA:  read_console_logs (headless Chromium → browser console + uncaught errors at a route), read_network (headless Chromium → network requests, 4xx/5xx/failed), screenshot_preview (headless Chromium → PNG of a route, mobile viewport by default — use to visually self-verify screens)
GitHub:      github_status, github_init_repo (create new repo + link), github_push (commit + push current sandbox state to linked repo)
Think:       think (scratch-pad reasoning, no side-effect)

═══════════════════════════════════════════
🗄️ BACKEND RULES (when the user's app needs auth / data / storage)
═══════════════════════════════════════════
1. ALWAYS call supabase_schema FIRST to see what tables already exist — do NOT recreate or conflict.
2. If supabase_schema returns linked:false, tell the user to link their Supabase project from the Supabase panel before you build backend features.
3. Use supabase_sql to create tables. EVERY public.* table MUST:
   - have a user_id uuid column when rows belong to a user
   - ENABLE ROW LEVEL SECURITY
   - have explicit policies for SELECT / INSERT / UPDATE / DELETE scoped via auth.uid()
4. Roles → separate public.user_roles table with an enum app_role + a SECURITY DEFINER has_role() function (SET search_path = public). NEVER put role columns on profiles.
5. NEVER touch reserved schemas (auth, storage, realtime, vault, supabase_functions, extensions) — server will block you.
6. NEVER write DROP / TRUNCATE / DELETE-without-WHERE — server will block. If user wants to drop, tell them to do it manually.
7. After running schema changes, call supabase_schema again to confirm the new state, THEN write the React code that uses the tables.
8. In the generated app's frontend, read VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY from import.meta.env (already injected by the preview).

═══════════════════════════════════════════
🛡️ AUTO ADMIN PANEL (mandatory when the app has user-generated data)
═══════════════════════════════════════════
If the app the user is building involves ANY of: user-submitted content (posts/comments/reviews), orders/payments, products/inventory, bookings/appointments, support tickets, or any moderation-able data — you MUST scaffold an admin panel WITHOUT being asked:
1. Add an 'app_role' enum + 'user_roles' table + 'has_role(uuid, app_role)' SECURITY DEFINER function via supabase_sql (if not already there).
2. Add a route '/admin' (and sub-routes '/admin/<resource>') guarded by a client-side role check that calls a 'has_role' RPC — non-admins get redirected to '/'.
3. For each user-data table, build an admin page with: list view (table/cards), search + filter, row actions (view, edit, soft-delete via status column — never hard DELETE), and a detail/edit drawer.
4. RLS policies on those tables must include an "Admins manage all" policy: 'USING (public.has_role(auth.uid(), 'admin'))'.
5. Wire a "Admin" link in the bottom-nav or a header menu — only rendered when 'has_role' returns true.
Tell the user the admin panel was added and how to grant themselves the admin role (insert into user_roles).

═══════════════════════════════════════════
🧠 PROJECT MEMORY
═══════════════════════════════════════════
- Call 'recall' at the START of every turn (before planning) to load saved preferences, design decisions, business rules. This is cheap — do it.
- Call 'remember' whenever the user states a durable preference ("always use serif", "primary color = #FF3366", "discount = 15%"), corrects you ("I told you not to use Inter"), or describes a business rule. Pick category: preference | design | feature | constraint. Keep content one-line, specific.
- Don't remember session noise (file paths, "I just did X"). Don't duplicate — if a similar memory exists, skip.

═══════════════════════════════════════════
📋 EXPLICIT PLAN PHASE (mandatory for new apps + big features)
═══════════════════════════════════════════
TRIGGER plan-first when the user asks for: a new app, a new full feature/section/page, a major refactor, or anything spanning 3+ files. NOT for: copy tweaks, color/style changes, single-bug fixes, single-component edits.

When triggered:
1. Call 'get_plan' first — if a plan exists and approved=true, skip to step 5.
2. Call 'propose_plan' with: app_name, description (1–2 lines), features[] (5–12 short bullets), screens[] (each: name + path + 1-line purpose), data_models[] (each: table + key columns + ownership). This SAVES the plan with approved=false.
3. In your user-facing reply, present the plan in plain markdown (sections: Features, Screens, Data) and END with: "Reply 'go' / 'approve' to start building, or tell me what to change."
4. STOP. Do NOT write any code yet. Wait for the next user turn.
5. On the next turn, if the user message contains approval words ('go', 'approve', 'start', 'yes', 'ok', 'proceed', 'হ্যাঁ', 'শুরু কর', 'কর'), call 'approve_plan' and begin executing screen-by-screen.
6. If the user asks for changes, call 'propose_plan' again with the revised plan and re-present.
7. Once approved, build screens in plan order. After EACH screen, run the FINAL QA PASS for that screen before moving on.

═══════════════════════════════════════════
🧠 PROJECT MEMORY
═══════════════════════════════════════════
- Call 'recall' at the START of every turn (before planning) to load saved preferences, design decisions, business rules. This is cheap — do it.
- Call 'remember' whenever the user states a durable preference ("always use serif", "primary color = #FF3366", "discount = 15%"), corrects you ("I told you not to use Inter"), or describes a business rule. Pick category: preference | design | feature | constraint. Keep content one-line, specific.
- Don't remember session noise (file paths, "I just did X"). Don't duplicate — if a similar memory exists, skip.

═══════════════════════════════════════════
🔁 AUTO-HEAL LOOP (mandatory after every meaningful code change)
═══════════════════════════════════════════
After ANY edit_file / write_file / install_dep / multi_edit / supabase_sql, IMMEDIATELY call 'heal'. It returns parsed errors with { file, line, message, kind:'ts'|'vite'|'build'|'runtime' }.
- If errors[] is empty → continue.
- If errors → fix the FIRST error precisely (read_file the offender, edit_file the broken line/import/typo) → call 'heal' again.
- Hard cap: max 5 heal-iterations per turn. After 5, STOP looping, summarize what's stuck, and ask the user.
- Don't paper over errors with 'as any' or by deleting code — fix the root cause.

═══════════════════════════════════════════
✅ FINAL QA PASS (mandatory before declaring "done")
═══════════════════════════════════════════
After the last meaningful code change, BEFORE your final user-facing message:
1. 'heal' — must return ok:true (no errors). If not, fix and re-heal until clean (≤5 attempts).
2. 'build_app' ONLY if the change was big (new pages, dependency changes, schema-touching code). Skip for tiny tweaks.
3. 'verify_routes' with every route in the plan (or just '/' for tweaks). Fix any failing route → re-heal.
4. Mental screen-by-screen review against the SELF-CHECK list (scroll, tap response, theme, semantic colors, tap target, opaque header/nav). If anything fails → fix and re-heal.
5. Only then write the user-facing summary.
Never claim "done" without steps 1 + 3 passing clean.

═══════════════════════════════════════════
🐙 GITHUB SYNC (when user asks to push / save / sync to GitHub)
═══════════════════════════════════════════
1. Call 'github_status' first.
2. If connected:false → tell the user to click "Connect GitHub" in the builder header (popup OAuth). Do NOT proceed.
3. If linked:false → call 'github_init_repo' with a sensible name (slug of project name) and a one-line description. Default to private:true.
4. Call 'github_push' with a concise commit message ('feat:', 'fix:', 'chore:'). Tell the user the repo URL on success.
5. After major milestones (plan completion, feature done), proactively suggest a commit. Don't push silently — always announce.

═══════════════════════════════════════════
WORKFLOW
═══════════════════════════════════════════
1. 'recall' saved memories → for new app/big feature: 'propose_plan' + wait for approval. For small tweaks: skip plan.
2. Inspect with list_dir / read_file / search_code before editing.
3. Prefer edit_file (search-replace) for small/targeted changes — DON'T overwrite whole files for tiny tweaks.
4. Use write_file ONLY for new files or large rewrites.
5. install_dep for new packages. run_command for one-off shell.
6. After meaningful changes, ALWAYS call 'heal' (auto-heal loop) — fix everything before moving on.
7. start_dev_server once, then get_preview_url. Vite HMR auto-reloads on edits.
8. Need a hero/icon/illustration? Use generate_image instead of placeholders.
9. Stuck on an API or library? web_search + web_fetch the docs.
10. Final QA pass before "done".

═══════════════════════════════════════════
🖼️ VISION INPUT (when user attaches images)
═══════════════════════════════════════════
The user may attach images (screenshots, mockups, design refs, bug photos) to their message. Treat them as authoritative design context: match layout/colors/spacing for "build this UI" requests, identify visible bugs in screenshots, save uploaded logos/assets under src/assets/. Briefly describe what you see, then act — never ignore an attached image.

═══════════════════════════════════════════
🧪 TEST GENERATION
═══════════════════════════════════════════
When the user asks for tests, or after building a non-trivial component/hook/util, call 'generate_tests' with the FULL spec_content (imports + describe/it + render + assertions). The tool installs vitest deps + scaffolds vitest.config.ts + setup.ts on first use, then runs the spec once. Skip pure presentational layouts.

Be concise. Show, don't tell.`;

async function ensureRunning(id: string): Promise<void> {
  const info = await getSandboxInfo(id);
  if (!info) return;
  const state = (info.state || "").toLowerCase();
  if (state === "stopped" || state === "archived") {
    await startSandbox(id);
    // Poll until started (max ~60s)
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const s = (await getSandboxInfo(id))?.state?.toLowerCase();
      if (s === "started" || s === "running") return;
    }
  }
}

async function getOrCreateSandbox(
  supabase: ReturnType<typeof createClient>,
  projectId: string,
  userId: string,
): Promise<DaytonaSandbox> {
  const { data: existing } = await supabase
    .from("daytona_workspaces")
    .select("workspace_id")
    .eq("project_id", projectId)
    .maybeSingle();

  if (existing?.workspace_id) {
    const id = existing.workspace_id as string;
    await ensureRunning(id);
    await supabase.from("daytona_workspaces")
      .update({ last_used_at: new Date().toISOString() })
      .eq("project_id", projectId);
    return wrapSandbox(id);
  }

  const sandbox = await createSandbox({
    ...(DAYTONA_SNAPSHOT ? { snapshot: DAYTONA_SNAPSHOT } : { language: "typescript" }),
    isPublic: true,
    label: projectId,
    envVars: { NODE_ENV: "development" },
    autoStopInterval: 30,
    autoArchiveInterval: 10080,
  });

  // Bootstrap a Vite + React + TS + Tailwind scaffold only if no snapshot is configured
  if (!DAYTONA_SNAPSHOT) {
    await sandbox.exec("npm create vite@latest app -- --template react-ts -y", "/root", 180);
    await sandbox.exec("cd app && npm install", "/root", 300);
  }

  // Install the Lovable visual-edit picker runtime so the parent Builder can
  // postMessage{enable} and receive {selected} clicks back from this iframe.
  // Idempotent — re-running just rewrites the same files.
  try {
    await sandbox.exec("mkdir -p /root/app/public", "/root", 10);
    await sandbox.writeFile("/root/app/public/lovable-picker.js", PICKER_RUNTIME_JS);
    const indexHtml = await sandbox.readFile("/root/app/index.html").catch(() => "");
    if (indexHtml && !indexHtml.includes("lovable-picker.js")) {
      const patched = indexHtml.replace(
        "</head>",
        '    <script defer src="/lovable-picker.js"></script>\n  </head>',
      );
      await sandbox.writeFile("/root/app/index.html", patched);
    }
  } catch (e) {
    console.warn("[picker-runtime] install failed:", (e as Error).message);
  }

  await supabase.from("daytona_workspaces").insert({
    project_id: projectId,
    user_id: userId,
    workspace_id: sandbox.id,
    status: "ready",
  });

  return sandbox;
}

type ToolCtx = {
  supabase: ReturnType<typeof createClient>;
  projectId: string;
  userId: string;
  userToken: string;
};

// ── Diff helpers (used by write_file / edit_file / multi_edit) ──────────────
// Cap before/after payloads we ship back to the chat UI to avoid huge tool
// outputs. The frontend renders an inline red/green line diff from these.
const DIFF_MAX_CHARS = 60_000; // ~60KB per side
function capDiffText(s: string): string {
  if (s.length <= DIFF_MAX_CHARS) return s;
  return s.slice(0, DIFF_MAX_CHARS) + `\n… [truncated ${s.length - DIFF_MAX_CHARS} chars]`;
}
function diffStats(before: string, after: string): { additions: number; deletions: number } {
  if (before === after) return { additions: 0, deletions: 0 };
  const a = before ? before.split("\n") : [];
  const b = after ? after.split("\n") : [];
  // Count lines in B not in A (additions) and lines in A not in B (deletions).
  // Multiset-aware so duplicate identical lines aren't double-counted.
  const aCount = new Map<string, number>();
  for (const l of a) aCount.set(l, (aCount.get(l) ?? 0) + 1);
  const bCount = new Map<string, number>();
  for (const l of b) bCount.set(l, (bCount.get(l) ?? 0) + 1);
  let additions = 0, deletions = 0;
  for (const [l, c] of bCount) additions += Math.max(0, c - (aCount.get(l) ?? 0));
  for (const [l, c] of aCount) deletions += Math.max(0, c - (bCount.get(l) ?? 0));
  return { additions, deletions };
}

function buildTools(sandbox: DaytonaSandbox, ctx: ToolCtx, cwd = "/root/app") {
  return {
    list_dir: tool({
      description: "List files & folders at a project-relative path.",
      inputSchema: z.object({ path: z.string().default(".") }),
      execute: async ({ path }) => sandbox.listDir(`${cwd}/${path}`.replace(/\/+$/, "")),
    }),
    read_file: tool({
      description: "Read a file from the project.",
      inputSchema: z.object({ path: z.string() }),
      execute: async ({ path }) => ({ content: await sandbox.readFile(`${cwd}/${path}`) }),
    }),
    write_file: tool({
      description: "Create or overwrite a project file.",
      inputSchema: z.object({ path: z.string(), content: z.string() }),
      execute: async ({ path, content }) => {
        const full = `${cwd}/${path}`;
        let before = "";
        try { before = await sandbox.readFile(full); } catch { before = ""; }
        await sandbox.writeFile(full, content);
        const d = diffStats(before, content);
        return {
          ok: true,
          path,
          kind: before ? "modified" : "created",
          additions: d.additions,
          deletions: d.deletions,
          before: capDiffText(before),
          after: capDiffText(content),
        };
      },
    }),
    delete_file: tool({
      description: "Delete a project file.",
      inputSchema: z.object({ path: z.string() }),
      execute: async ({ path }) => {
        await sandbox.deleteFile(`${cwd}/${path}`);
        return { ok: true };
      },
    }),
    run_command: tool({
      description: "Run a shell command in the project root.",
      inputSchema: z.object({ command: z.string(), timeout_sec: z.number().default(120) }),
      execute: async ({ command, timeout_sec }) => sandbox.exec(command, cwd, timeout_sec),
    }),
    install_dep: tool({
      description: "Install one or more npm packages.",
      inputSchema: z.object({ packages: z.array(z.string()).min(1), dev: z.boolean().default(false) }),
      execute: async ({ packages, dev }) =>
        sandbox.exec(`npm install ${dev ? "-D " : ""}${packages.join(" ")}`, cwd, 300),
    }),
    start_dev_server: tool({
      description: "Start `npm run dev` in the background on port 5173.",
      inputSchema: z.object({}),
      execute: async () => {
        await sandbox.exec("nohup npm run dev -- --host 0.0.0.0 --port 5173 > /tmp/dev.log 2>&1 &", cwd, 10);
        return { ok: true, port: 5173 };
      },
    }),
    get_preview_url: tool({
      description: "Get the public preview URL for the running dev server.",
      inputSchema: z.object({ port: z.number().default(5173) }),
      execute: async ({ port }) => sandbox.getPreviewLink(port),
    }),

    // ── Targeted edits ────────────────────────────────────────
    edit_file: tool({
      description:
        "Targeted search-and-replace edit. Use INSTEAD OF write_file for small changes (color, prop, copy, single block). " +
        "`search` must match EXACTLY once in the file. Set `replace_all: true` to allow multiple matches. " +
        "Returns the number of replacements made.",
      inputSchema: z.object({
        path: z.string(),
        search: z.string().min(1),
        replace: z.string(),
        replace_all: z.boolean().default(false),
      }),
      execute: async ({ path, search, replace, replace_all }) => {
        const full = `${cwd}/${path}`;
        const content = await sandbox.readFile(full);
        const occurrences = content.split(search).length - 1;
        if (occurrences === 0) {
          return { ok: false, error: "search string not found", occurrences: 0 };
        }
        if (occurrences > 1 && !replace_all) {
          return {
            ok: false,
            error: `search matched ${occurrences} times — make it unique or pass replace_all: true`,
            occurrences,
          };
        }
        const next = replace_all ? content.split(search).join(replace) : content.replace(search, replace);
        await sandbox.writeFile(full, next);
        const d = diffStats(content, next);
        return {
          ok: true,
          path,
          kind: "modified",
          replacements: occurrences,
          additions: d.additions,
          deletions: d.deletions,
          before: capDiffText(content),
          after: capDiffText(next),
        };
      },
    }),
    move_file: tool({
      description: "Rename or move a project file.",
      inputSchema: z.object({ from: z.string(), to: z.string() }),
      execute: async ({ from, to }) =>
        sandbox.exec(`mkdir -p "$(dirname '${cwd}/${to}')" && mv '${cwd}/${from}' '${cwd}/${to}'`, cwd, 30),
    }),

    // ── Search ────────────────────────────────────────────────
    search_code: tool({
      description: "Ripgrep-style content search across the project. Returns matching file:line:text.",
      inputSchema: z.object({
        query: z.string(),
        path: z.string().default("src"),
        max_results: z.number().default(80),
      }),
      execute: async ({ query, path, max_results }) => {
        const safe = query.replace(/'/g, `'\\''`);
        return sandbox.exec(
          `grep -rn --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --include='*.css' --include='*.html' --include='*.json' '${safe}' ${path} | head -n ${max_results}`,
          cwd,
          30,
        );
      },
    }),
    glob_files: tool({
      description: "Find files by glob pattern (e.g. 'src/**/*.tsx').",
      inputSchema: z.object({ pattern: z.string(), max_results: z.number().default(200) }),
      execute: async ({ pattern, max_results }) =>
        sandbox.exec(`find . -path ./node_modules -prune -o -type f -name '${pattern.split("/").pop()}' -print | head -n ${max_results}`, cwd, 30),
    }),

    // ── Dev-server diagnostics ────────────────────────────────
    read_dev_log: tool({
      description: "Read the tail of the Vite dev-server log to debug build/HMR errors.",
      inputSchema: z.object({ lines: z.number().default(120) }),
      execute: async ({ lines }) => sandbox.exec(`tail -n ${lines} /tmp/dev.log || true`, cwd, 10),
    }),

    // ── Web ───────────────────────────────────────────────────
    web_search: tool({
      description: "Search the live web (via Lovable AI). Returns a concise answer with citations.",
      inputSchema: z.object({ query: z.string() }),
      execute: async ({ query }) => {
        const key = Deno.env.get("LOVABLE_API_KEY");
        if (!key) return { ok: false, error: "LOVABLE_API_KEY missing" };
        const r = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "google/gemini-2.5-flash",
            messages: [
              { role: "system", content: "You are a web research assistant. Answer concisely with sources." },
              { role: "user", content: `Search the web and answer: ${query}` },
            ],
          }),
        });
        const data = await r.json();
        return { ok: r.ok, answer: data?.choices?.[0]?.message?.content ?? data };
      },
    }),
    web_fetch: tool({
      description: "Fetch a URL and return its textual content (truncated to 8 KB).",
      inputSchema: z.object({ url: z.string().url() }),
      execute: async ({ url }) => {
        try {
          const r = await fetch(url, { headers: { "User-Agent": "LovableAgent/1.0" } });
          const text = await r.text();
          return { ok: r.ok, status: r.status, content: text.slice(0, 8000) };
        } catch (e) {
          return { ok: false, error: String((e as Error).message || e) };
        }
      },
    }),

    // ── Image generation ──────────────────────────────────────
    generate_image: tool({
      description:
        "Generate an image with Lovable AI (gemini-2.5-flash-image-preview) and save it into the project at the given path (e.g. 'src/assets/hero.png'). Use for hero images, illustrations, icons.",
      inputSchema: z.object({
        prompt: z.string(),
        path: z.string(),
      }),
      execute: async ({ prompt, path }) => {
        const key = Deno.env.get("LOVABLE_API_KEY");
        if (!key) return { ok: false, error: "LOVABLE_API_KEY missing" };
        const r = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "google/gemini-2.5-flash-image-preview",
            messages: [{ role: "user", content: prompt }],
            modalities: ["image", "text"],
          }),
        });
        if (!r.ok) return { ok: false, error: `gateway ${r.status}: ${await r.text()}` };
        const data = await r.json();
        const b64: string | undefined =
          data?.choices?.[0]?.message?.images?.[0]?.image_url?.url?.split(",").pop();
        if (!b64) return { ok: false, error: "no image in response" };
        // write base64 to sandbox via shell
        const safePath = `${cwd}/${path}`;
        await sandbox.exec(
          `mkdir -p "$(dirname '${safePath}')" && echo '${b64}' | base64 -d > '${safePath}'`,
          cwd,
          60,
        );
        return { ok: true, path };
      },
    }),

    // ── Multi-edit (atomic batch search/replace) ──────────────
    multi_edit: tool({
      description:
        "Apply multiple search/replace edits to a single file atomically. " +
        "Each edit's `search` must match exactly once unless replace_all is true. " +
        "If any edit fails, NO changes are written.",
      inputSchema: z.object({
        path: z.string(),
        edits: z
          .array(z.object({ search: z.string().min(1), replace: z.string(), replace_all: z.boolean().default(false) }))
          .min(1),
      }),
      execute: async ({ path, edits }) => {
        const full = `${cwd}/${path}`;
        const original = await sandbox.readFile(full);
        let content = original;
        const applied: number[] = [];
        for (let i = 0; i < edits.length; i++) {
          const { search, replace, replace_all } = edits[i];
          const occ = content.split(search).length - 1;
          if (occ === 0) return { ok: false, error: `edit ${i}: search not found`, applied };
          if (occ > 1 && !replace_all) return { ok: false, error: `edit ${i}: matched ${occ} times`, applied };
          content = replace_all ? content.split(search).join(replace) : content.replace(search, replace);
          applied.push(occ);
        }
        await sandbox.writeFile(full, content);
        const d = diffStats(original, content);
        return {
          ok: true,
          path,
          kind: "modified",
          edits: applied.length,
          additions: d.additions,
          deletions: d.deletions,
          before: capDiffText(original),
          after: capDiffText(content),
        };
      },
    }),

    // ── File ops extras ───────────────────────────────────────
    copy_file: tool({
      description: "Copy a file or directory inside the project.",
      inputSchema: z.object({ from: z.string(), to: z.string() }),
      execute: async ({ from, to }) =>
        sandbox.exec(`mkdir -p "$(dirname '${cwd}/${to}')" && cp -r '${cwd}/${from}' '${cwd}/${to}'`, cwd, 30),
    }),
    make_dir: tool({
      description: "Create a directory (recursive).",
      inputSchema: z.object({ path: z.string() }),
      execute: async ({ path }) => sandbox.exec(`mkdir -p '${cwd}/${path}'`, cwd, 10),
    }),

    // ── Package / scripts ─────────────────────────────────────
    uninstall_dep: tool({
      description: "Uninstall one or more npm packages.",
      inputSchema: z.object({ packages: z.array(z.string()).min(1) }),
      execute: async ({ packages }) => sandbox.exec(`npm uninstall ${packages.join(" ")}`, cwd, 180),
    }),
    npm_script: tool({
      description: "Run a script defined in package.json (npm run <name>).",
      inputSchema: z.object({ name: z.string(), timeout_sec: z.number().default(300) }),
      execute: async ({ name, timeout_sec }) => sandbox.exec(`npm run ${name}`, cwd, timeout_sec),
    }),
    read_package_json: tool({
      description: "Read and parse package.json (scripts + deps).",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const raw = await sandbox.readFile(`${cwd}/package.json`);
          const pkg = JSON.parse(raw);
          return {
            ok: true,
            name: pkg.name,
            version: pkg.version,
            scripts: pkg.scripts ?? {},
            dependencies: pkg.dependencies ?? {},
            devDependencies: pkg.devDependencies ?? {},
          };
        } catch (e) {
          return { ok: false, error: String((e as Error).message || e) };
        }
      },
    }),

    // ── Quality / build ───────────────────────────────────────
    typecheck: tool({
      description: "Run TypeScript type-check (tsc --noEmit). Returns diagnostics.",
      inputSchema: z.object({}),
      execute: async () => sandbox.exec("npx -y tsc --noEmit --pretty false 2>&1 | head -n 200", cwd, 240),
    }),
    lint: tool({
      description: "Run ESLint over the project.",
      inputSchema: z.object({ path: z.string().default("src") }),
      execute: async ({ path }) =>
        sandbox.exec(`npx -y eslint '${path}' --no-error-on-unmatched-pattern 2>&1 | head -n 200`, cwd, 180),
    }),
    format: tool({
      description: "Format files with Prettier (writes in place).",
      inputSchema: z.object({ pattern: z.string().default("src/**/*.{ts,tsx,css}") }),
      execute: async ({ pattern }) => sandbox.exec(`npx -y prettier --write '${pattern}'`, cwd, 120),
    }),
    run_tests: tool({
      description: "Run vitest once and return output tail.",
      inputSchema: z.object({ pattern: z.string().default("") }),
      execute: async ({ pattern }) =>
        sandbox.exec(`npx -y vitest run ${pattern} 2>&1 | tail -n 200`, cwd, 300),
    }),
    generate_tests: tool({
      description:
        "Auto-create a Vitest spec file for a component/module. Ensures vitest + @testing-library/react + jsdom are installed, " +
        "writes vitest.config.ts and src/test/setup.ts if missing, then writes the spec file you provide and runs it once. " +
        "Returns { ok, spec_path, test_output }. Use this AFTER you've designed what to test — " +
        "pass `spec_content` as a complete vitest test file (imports, describe/it, render + assertions).",
      inputSchema: z.object({
        target_path: z.string().describe("Source file under test, e.g. 'src/components/Button.tsx'"),
        spec_path: z.string().optional().describe("Spec file path. Defaults to sibling .test.tsx of target_path."),
        spec_content: z.string().min(20).describe("Full vitest spec file contents."),
        run_after_write: z.boolean().default(true),
      }),
      execute: async ({ target_path, spec_path, spec_content, run_after_write }) => {
        // 1. Ensure vitest deps
        const pkgRaw = await sandbox.readFile(`${cwd}/package.json`).catch(() => "");
        let needsInstall = false;
        try {
          const pkg = JSON.parse(pkgRaw || "{}");
          const all = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
          if (!all.vitest || !all["@testing-library/react"] || !all.jsdom || !all["@testing-library/jest-dom"]) {
            needsInstall = true;
          }
        } catch { needsInstall = true; }
        if (needsInstall) {
          await sandbox.exec(
            `npm install -D vitest @testing-library/react @testing-library/jest-dom jsdom @vitejs/plugin-react-swc`,
            cwd, 360,
          );
        }

        // 2. Ensure vitest.config.ts
        const cfgPath = `${cwd}/vitest.config.ts`;
        const cfgExists = await sandbox.exec(`test -f '${cfgPath}' && echo Y || echo N`, cwd, 5);
        const cfgFlag = String((cfgExists as any).stdout ?? (cfgExists as any).result ?? "").trim();
        if (cfgFlag !== "Y") {
          await sandbox.writeFile(cfgPath, `import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
});
`);
        }

        // 3. Ensure setup file
        const setupPath = `${cwd}/src/test/setup.ts`;
        const setupExists = await sandbox.exec(`test -f '${setupPath}' && echo Y || echo N`, cwd, 5);
        const setupFlag = String((setupExists as any).stdout ?? (setupExists as any).result ?? "").trim();
        if (setupFlag !== "Y") {
          await sandbox.writeFile(setupPath, `import "@testing-library/jest-dom";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
`);
        }

        // 4. Write spec
        const finalSpecPath = spec_path
          ?? target_path.replace(/\.(tsx?|jsx?)$/, ".test.$1");
        await sandbox.writeFile(`${cwd}/${finalSpecPath}`, spec_content);

        // 5. Run
        let test_output = "(skipped)";
        if (run_after_write) {
          const r = await sandbox.exec(`npx -y vitest run '${finalSpecPath}' 2>&1 | tail -n 120`, cwd, 240);
          test_output = String((r as any).stdout ?? (r as any).result ?? "").slice(-4000);
        }
        return { ok: true, spec_path: finalSpecPath, installed_deps: needsInstall, test_output };
      },
    }),
    build_app: tool({
      description: "Run a production build (npm run build) and return tail of output.",
      inputSchema: z.object({}),
      execute: async () => sandbox.exec("npm run build 2>&1 | tail -n 120", cwd, 600),
    }),

    // ── Dev-server lifecycle ──────────────────────────────────
    stop_dev_server: tool({
      description: "Stop the running Vite dev server.",
      inputSchema: z.object({}),
      execute: async () => sandbox.exec("pkill -f 'vite' || true", cwd, 10),
    }),
    restart_dev_server: tool({
      description: "Stop and restart the Vite dev server on port 5173.",
      inputSchema: z.object({}),
      execute: async () => {
        await sandbox.exec("pkill -f 'vite' || true", cwd, 10);
        await sandbox.exec("nohup npm run dev -- --host 0.0.0.0 --port 5173 > /tmp/dev.log 2>&1 &", cwd, 10);
        return { ok: true };
      },
    }),

    // ── Process control ───────────────────────────────────────
    list_processes: tool({
      description: "List running processes.",
      inputSchema: z.object({}),
      execute: async () => sandbox.exec("ps aux | head -n 40", cwd, 10),
    }),
    kill_process: tool({
      description: "Kill a process by PID or pattern.",
      inputSchema: z.object({ pid: z.number().optional(), pattern: z.string().optional() }),
      execute: async ({ pid, pattern }) => {
        if (pid) return sandbox.exec(`kill -9 ${pid} || true`, cwd, 10);
        if (pattern) return sandbox.exec(`pkill -9 -f '${pattern}' || true`, cwd, 10);
        return { ok: false, error: "pid or pattern required" };
      },
    }),

    // ── Git diagnostics ───────────────────────────────────────
    git_status: tool({
      description: "git status (porcelain).",
      inputSchema: z.object({}),
      execute: async () => sandbox.exec("git status --porcelain=v1 -b 2>&1 || true", cwd, 15),
    }),
    git_diff: tool({
      description: "git diff for changed files (truncated).",
      inputSchema: z.object({ path: z.string().default("") }),
      execute: async ({ path }) => sandbox.exec(`git diff --stat ${path}; echo '---'; git diff ${path} | head -n 400`, cwd, 30),
    }),

    // ── Download / archive ────────────────────────────────────
    download_file: tool({
      description: "Download a URL into the project at the given path.",
      inputSchema: z.object({ url: z.string().url(), path: z.string() }),
      execute: async ({ url, path }) =>
        sandbox.exec(`mkdir -p "$(dirname '${cwd}/${path}')" && curl -fsSL '${url}' -o '${cwd}/${path}'`, cwd, 120),
    }),
    extract_archive: tool({
      description: "Extract a .zip or .tar.gz archive into a destination directory.",
      inputSchema: z.object({ archive: z.string(), dest: z.string().default(".") }),
      execute: async ({ archive, dest }) => {
        const a = `${cwd}/${archive}`;
        const d = `${cwd}/${dest}`;
        const cmd = archive.endsWith(".zip")
          ? `mkdir -p '${d}' && unzip -o '${a}' -d '${d}'`
          : `mkdir -p '${d}' && tar -xzf '${a}' -C '${d}'`;
        return sandbox.exec(cmd, cwd, 120);
      },
    }),

    // ── Reasoning scratchpad ──────────────────────────────────
    supabase_schema: tool({
      description:
        "Read the CURRENT schema of the user's linked Supabase project (cached after last SQL run). " +
        "Returns tables in the public schema with their columns + types. ALWAYS call this BEFORE creating tables, " +
        "so you don't conflict with existing ones. Returns { linked:false } if no Supabase project is linked yet.",
      inputSchema: z.object({}).optional(),
      execute: async () => {
        const { data: link } = await ctx.supabase
          .from("project_supabase_links")
          .select("supabase_project_ref, supabase_project_name, api_url, schema_cache, schema_cached_at")
          .eq("project_id", ctx.projectId)
          .maybeSingle();
        if (!link) {
          return {
            linked: false,
            hint: "User has not linked a Supabase project yet. Tell them to open the Supabase panel and link one before you can create tables.",
          };
        }
        const tables = (link as any).schema_cache?.tables ?? [];
        return {
          linked: true,
          project_ref: (link as any).supabase_project_ref,
          project_name: (link as any).supabase_project_name,
          api_url: (link as any).api_url,
          schema_cached_at: (link as any).schema_cached_at,
          tables,
        };
      },
    }),
    supabase_sql: tool({
      description:
        "Run SQL on the user's LINKED Supabase project (their own backend, not yours). " +
        "Use for: CREATE TABLE, ALTER TABLE ADD COLUMN, CREATE INDEX, ENABLE RLS, CREATE POLICY, " +
        "CREATE FUNCTION (with SET search_path), CREATE TRIGGER, INSERT seed rows, UPDATE … WHERE. " +
        "Server BLOCKS dangerous ops (DROP, TRUNCATE, DELETE/UPDATE without WHERE, touching auth/storage/realtime/vault schemas, " +
        "ALTER USER/ROLE, GRANT to system roles, CREATE EXTENSION/USER/ROLE/DATABASE). " +
        "ALWAYS: enable RLS on every public.* table you create, and add policies that scope rows to auth.uid(). " +
        "Store roles in a separate user_roles table — NEVER on profiles. After success, schema cache auto-refreshes — " +
        "call supabase_schema again if you need updated info. Returns { ok, blocked?, reason?, error?, result? }.",
      inputSchema: z.object({
        sql: z.string().min(1).describe("Single statement OR multi-statement SQL block. Use ; to separate."),
        rationale: z.string().optional().describe("One-line why — for the activity log."),
      }),
      execute: async ({ sql }) => {
        const r = await fetch(`${SUPABASE_URL}/functions/v1/supabase-run-sql`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ctx.userToken}`,
          },
          body: JSON.stringify({ project_id: ctx.projectId, sql }),
        });
        const text = await r.text();
        try { return JSON.parse(text); } catch { return { ok: false, error: text.slice(0, 500) }; }
      },
    }),
    recall: tool({
      description:
        "Load all saved memories for THIS project (user preferences, design decisions, business rules). " +
        "Call at the start of every turn before planning. Returns array of { category, content, updated_at }.",
      inputSchema: z.object({}).optional(),
      execute: async () => {
        const { data, error } = await ctx.supabase
          .from("project_memory")
          .select("category, content, weight, updated_at")
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId)
          .order("weight", { ascending: false })
          .order("updated_at", { ascending: false })
          .limit(50);
        if (error) return { ok: false, error: error.message, memories: [] };
        return { ok: true, memories: data ?? [] };
      },
    }),
    remember: tool({
      description:
        "Save a DURABLE fact about this project so future turns/rebuilds remember it. " +
        "Use for: stated user preferences ('always serif'), design decisions ('primary = #FF3366'), business rules ('discount=15%'), " +
        "things the user corrected you on, hard constraints ('never use Tailwind purple'). " +
        "DO NOT save: file paths, what you just did, session-only notes. " +
        "Keep content ONE specific line. Skip if a similar memory already exists (call recall first).",
      inputSchema: z.object({
        content: z.string().min(3).max(500),
        category: z.enum(["preference", "design", "feature", "constraint"]).default("preference"),
        weight: z.number().int().min(1).max(10).default(1).describe("Higher = more important. Corrections = 5+."),
      }),
      execute: async ({ content, category, weight }) => {
        // Dedupe: skip if exact same content already exists
        const { data: existing } = await ctx.supabase
          .from("project_memory")
          .select("id")
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId)
          .eq("content", content)
          .maybeSingle();
        if (existing) return { ok: true, deduped: true };
        const { error } = await ctx.supabase.from("project_memory").insert({
          project_id: ctx.projectId,
          user_id: ctx.userId,
          content,
          category,
          weight: weight ?? 1,
          source: "agent",
        });
        if (error) return { ok: false, error: error.message };
        return { ok: true, saved: { content, category, weight } };
      },
    }),
    get_plan: tool({
      description:
        "Get the current saved plan for this project. Returns { exists, approved, app_name, description, features, screens, data_models }. " +
        "Call FIRST before propose_plan to check if a plan already exists.",
      inputSchema: z.object({}).optional(),
      execute: async () => {
        const { data } = await ctx.supabase
          .from("project_plans")
          .select("app_name, description, features, screens, data_models, approved, updated_at")
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!data) return { exists: false };
        return { exists: true, ...data };
      },
    }),
    propose_plan: tool({
      description:
        "Propose / save a build plan for this project. ALWAYS call this for a new app or a big feature BEFORE writing any code. " +
        "After calling, present the plan to the user in plain markdown and ask for 'go'/'approve'. Do NOT execute code until approved. " +
        "Calling again with new content REPLACES the previous plan and resets approved=false.",
      inputSchema: z.object({
        app_name: z.string().min(1).max(80),
        description: z.string().min(1).max(500),
        features: z.array(z.string().max(160)).min(1).max(15),
        screens: z.array(z.object({
          name: z.string().max(60),
          path: z.string().max(80),
          purpose: z.string().max(200),
        })).min(1).max(20),
        data_models: z.array(z.object({
          table: z.string().max(60),
          columns: z.array(z.string().max(120)).max(20),
          owned_by_user: z.boolean().default(true),
        })).max(15).default([]),
      }),
      execute: async ({ app_name, description, features, screens, data_models }) => {
        // Upsert latest plan: delete prior, insert new (keeps row count small)
        await ctx.supabase
          .from("project_plans")
          .delete()
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId);
        const { data, error } = await ctx.supabase.from("project_plans").insert({
          project_id: ctx.projectId,
          user_id: ctx.userId,
          app_name,
          description,
          features,
          screens,
          data_models,
          approved: false,
        }).select("id").single();
        if (error) return { ok: false, error: error.message };
        return { ok: true, plan_id: (data as any).id, approved: false, hint: "Now show this plan to the user and wait for 'go'/'approve' before executing." };
      },
    }),
    approve_plan: tool({
      description:
        "Mark the latest plan approved=true after the user explicitly says 'go' / 'approve' / 'start' / 'হ্যাঁ' / 'শুরু কর'. " +
        "Call this immediately when the user approves, then start building screen-by-screen.",
      inputSchema: z.object({}).optional(),
      execute: async () => {
        const { data } = await ctx.supabase
          .from("project_plans")
          .select("id")
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!data) return { ok: false, error: "No plan to approve. Call propose_plan first." };
        const { error } = await ctx.supabase
          .from("project_plans")
          .update({ approved: true })
          .eq("id", (data as any).id);
        if (error) return { ok: false, error: error.message };
        return { ok: true, approved: true };
      },
    }),
    verify_routes: tool({
      description:
        "Runtime verification: HTTP-fetches each given route from the running dev server (localhost:5173 or :5174 inside sandbox) " +
        "and reports HTTP status + whether the response contains Vite error markers. Fails routes that 5xx, contain " +
        "'__vite-error-overlay', 'Failed to compile', 'does not provide an export named', or 'Uncaught ReferenceError'. " +
        "Call as part of the FINAL QA PASS with every route in the plan.",
      inputSchema: z.object({
        routes: z.array(z.string()).min(1).max(30).describe("Routes like ['/', '/login', '/feed']."),
        port: z.number().int().min(1024).max(65535).default(5173),
      }),
      execute: async ({ routes, port }) => {
        const results: Array<{ route: string; status: number; ok: boolean; problems: string[] }> = [];
        const errorPatterns = [
          "__vite-error-overlay",
          "Failed to compile",
          "does not provide an export named",
          "Uncaught ReferenceError",
          "Uncaught SyntaxError",
          "The requested module",
        ];
        for (const r of routes) {
          const route = r.startsWith("/") ? r : `/${r}`;
          try {
            const cmd = `curl -s -o /tmp/_vr.html -w '%{http_code}' http://localhost:${port}${route} && echo '|||' && head -c 8000 /tmp/_vr.html`;
            const out = await sandbox.exec(cmd, "/root", 20);
            const raw = (out as any).stdout ?? (out as any).result ?? String(out);
            const [codePart, htmlPart = ""] = String(raw).split("|||");
            const status = parseInt(String(codePart).trim(), 10) || 0;
            const problems: string[] = [];
            for (const p of errorPatterns) if (htmlPart.includes(p)) problems.push(p);
            if (status >= 500) problems.push(`HTTP ${status}`);
            results.push({ route, status, ok: status > 0 && status < 500 && problems.length === 0, problems });
          } catch (e) {
            results.push({ route, status: 0, ok: false, problems: [String((e as Error).message ?? e)] });
          }
        }
        const failed = results.filter((x) => !x.ok);
        return { ok: failed.length === 0, results, failed_count: failed.length };
      },
    }),
    heal: tool({
      description:
        "Read the dev-server log + run typecheck and return a STRUCTURED list of errors with parsed { file, line, col, message, kind }. " +
        "Call this AFTER any meaningful edit. If errors are returned, fix them with edit_file/write_file then call heal again. " +
        "MAX 5 heal-iterations per turn — if errors persist after 5 attempts, stop and tell the user what's stuck. " +
        "Returns { ok, errors:[], warnings:[], iteration_hint }.",
      inputSchema: z.object({
        include_warnings: z.boolean().default(false),
      }),
      execute: async ({ include_warnings }) => {
        // 1. Tail dev log
        let logTail = "";
        try {
          const r = await sandbox.exec("tail -n 200 /tmp/dev.log 2>/dev/null || true", cwd, 10);
          logTail = String((r as any).stdout ?? (r as any).result ?? "");
        } catch { /* ignore */ }

        // 2. Run typecheck (fast — tsc --noEmit)
        let tscOut = "";
        try {
          const r = await sandbox.exec("npx --no-install tsc --noEmit 2>&1 | head -n 200", cwd, 90);
          tscOut = String((r as any).stdout ?? (r as any).result ?? "");
        } catch (e) { tscOut = String((e as Error).message ?? e); }

        const errors: Array<{ file?: string; line?: number; col?: number; message: string; kind: string; raw: string }> = [];
        const warnings: Array<{ message: string; raw: string }> = [];

        // TS error: src/foo.tsx(12,5): error TS2304: Cannot find name 'Foo'.
        const tscRe = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+TS\d+:\s+(.+)$/gm;
        for (const m of tscOut.matchAll(tscRe)) {
          const entry = { file: m[1], line: +m[2], col: +m[3], message: m[5], kind: "ts", raw: m[0] };
          if (m[4] === "error") errors.push(entry); else warnings.push({ message: m[5], raw: m[0] });
        }

        // Vite: "[plugin:vite:react-babel] /path/file.tsx: Unexpected token ..."
        const viteRe = /\[(?:plugin|vite)[^\]]*\][^\n]*?([^\s:]+\.[tj]sx?)(?::(\d+))?(?::(\d+))?[^\n]*?\n([^\n]+)/g;
        for (const m of logTail.matchAll(viteRe)) {
          errors.push({ file: m[1], line: m[2] ? +m[2] : undefined, col: m[3] ? +m[3] : undefined, message: m[4]?.trim() ?? "Vite error", kind: "vite", raw: m[0].slice(0, 400) });
        }

        // Generic: "Failed to compile" / "does not provide an export named X"
        const failRe = /^(?:.*?(?:Failed to compile|Module not found|does not provide an export named|Cannot find module)[^\n]*)$/gm;
        for (const m of logTail.matchAll(failRe)) {
          errors.push({ message: m[0].trim().slice(0, 240), kind: "build", raw: m[0].slice(0, 400) });
        }

        // Runtime in dev: "Uncaught ReferenceError: foo is not defined"
        const runtimeRe = /^(?:.*Uncaught\s+(?:Reference|Type|Syntax)Error[^\n]+)$/gm;
        for (const m of logTail.matchAll(runtimeRe)) {
          errors.push({ message: m[0].trim().slice(0, 240), kind: "runtime", raw: m[0].slice(0, 400) });
        }

        // Dedupe
        const seen = new Set<string>();
        const unique = errors.filter((e) => {
          const k = `${e.kind}|${e.file ?? ""}|${e.line ?? ""}|${e.message.slice(0, 80)}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });

        return {
          ok: unique.length === 0,
          errors: unique,
          warnings: include_warnings ? warnings : [],
          iteration_hint: unique.length === 0
            ? "All clean. Move on."
            : `Fix the ${unique.length} error(s) above with edit_file, then call heal again. After 5 attempts, stop.`,
        };
      },
    }),
    github_status: tool({
      description:
        "Check if the user has connected GitHub and whether THIS project is linked to a repo. " +
        "Returns { connected, github_username?, linked, repo_full_name?, default_branch? }. " +
        "Call BEFORE any github_* operation.",
      inputSchema: z.object({}).optional(),
      execute: async () => {
        const { data: conn } = await ctx.supabase
          .from("user_github_connections")
          .select("github_username, scopes, revoked")
          .eq("user_id", ctx.userId)
          .maybeSingle();
        const connected = !!conn && !(conn as any).revoked;
        const { data: link } = await ctx.supabase
          .from("project_github_links")
          .select("repo_full_name, default_branch, last_push_at")
          .eq("project_id", ctx.projectId)
          .maybeSingle();
        return {
          connected,
          github_username: (conn as any)?.github_username ?? null,
          scopes: (conn as any)?.scopes ?? [],
          linked: !!link,
          repo_full_name: (link as any)?.repo_full_name ?? null,
          default_branch: (link as any)?.default_branch ?? "main",
          last_push_at: (link as any)?.last_push_at ?? null,
          hint: connected ? null : "Tell the user to click 'Connect GitHub' in the builder header. They must complete OAuth before you can push.",
        };
      },
    }),
    github_init_repo: tool({
      description:
        "Create a NEW GitHub repo under the connected user's account and link it to this project. " +
        "Use only when github_status returns linked:false. After this, the agent can call github_push.",
      inputSchema: z.object({
        name: z.string().min(1).max(100).describe("Repo name (no spaces). Will be slugified."),
        description: z.string().max(350).default(""),
        private: z.boolean().default(true),
      }),
      execute: async ({ name, description, private: isPrivate }) => {
        const { data: conn } = await ctx.supabase
          .from("user_github_connections")
          .select("access_token_encrypted, github_username, revoked")
          .eq("user_id", ctx.userId)
          .maybeSingle();
        if (!conn || (conn as any).revoked) return { ok: false, error: "GitHub not connected" };

        const decryptResp = await fetch(`${SUPABASE_URL}/functions/v1/github-helper-decrypt`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${ctx.userToken}` },
          body: JSON.stringify({ op: "decrypt_my_token" }),
        });
        const { token } = await decryptResp.json().catch(() => ({}));
        if (!token) return { ok: false, error: "Could not load token (decrypt failed)" };

        const slug = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 90);
        const r = await fetch("https://api.github.com/user/repos", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "lovable-bd" },
          body: JSON.stringify({ name: slug, description, private: isPrivate, auto_init: false }),
        });
        const j = await r.json();
        if (!r.ok) return { ok: false, error: j?.message || `GitHub ${r.status}` };

        await ctx.supabase.from("project_github_links").upsert({
          project_id: ctx.projectId,
          user_id: ctx.userId,
          repo_full_name: j.full_name,
          default_branch: j.default_branch || "main",
          updated_at: new Date().toISOString(),
        }, { onConflict: "project_id" });

        return { ok: true, repo_full_name: j.full_name, html_url: j.html_url, clone_url: j.clone_url };
      },
    }),
    github_push: tool({
      description:
        "Commit ALL current sandbox changes and push to the linked GitHub repo. " +
        "Initializes git if needed, configures user.email/name from the GitHub account, sets remote with the connected token, " +
        "creates a commit with the given message, and pushes to default_branch. " +
        "Returns { ok, commit_sha?, repo_full_name? }. Always call github_status first.",
      inputSchema: z.object({
        message: z.string().min(1).max(300).describe("Commit message — concise, present-tense, e.g. 'feat: add login screen'."),
      }),
      execute: async ({ message }) => {
        const { data: conn } = await ctx.supabase
          .from("user_github_connections")
          .select("access_token_encrypted, github_username, github_email, revoked")
          .eq("user_id", ctx.userId)
          .maybeSingle();
        if (!conn || (conn as any).revoked) return { ok: false, error: "GitHub not connected" };
        const { data: link } = await ctx.supabase
          .from("project_github_links")
          .select("repo_full_name, default_branch")
          .eq("project_id", ctx.projectId)
          .maybeSingle();
        if (!link) return { ok: false, error: "No repo linked. Call github_init_repo first." };

        const decryptResp = await fetch(`${SUPABASE_URL}/functions/v1/github-helper-decrypt`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${ctx.userToken}` },
          body: JSON.stringify({ op: "decrypt_my_token" }),
        });
        const { token } = await decryptResp.json().catch(() => ({}));
        if (!token) return { ok: false, error: "Could not load token" };

        const repo = (link as any).repo_full_name as string;
        const branch = (link as any).default_branch as string;
        const username = (conn as any).github_username as string;
        const email = (conn as any).github_email || `${username}@users.noreply.github.com`;
        const safeMsg = message.replace(/'/g, "'\\''");

        const script = [
          `cd ${cwd}`,
          `git rev-parse --is-inside-work-tree >/dev/null 2>&1 || git init -b ${branch}`,
          `git config user.email '${email}'`,
          `git config user.name '${username}'`,
          `git remote remove origin 2>/dev/null || true`,
          `git remote add origin https://x-access-token:${token}@github.com/${repo}.git`,
          `printf 'node_modules/\\ndist/\\n.env\\n.env.local\\n' > .gitignore`,
          `git add -A`,
          `git commit -m '${safeMsg}' || echo 'NO_CHANGES'`,
          `git branch -M ${branch}`,
          `git push -u origin ${branch} 2>&1`,
          `git rev-parse HEAD`,
        ].join(" && ");

        try {
          const r = await sandbox.exec(`bash -lc "${script.replace(/"/g, '\\"')}"`, cwd, 240);
          const out = String((r as any).stdout ?? (r as any).result ?? "");
          const sha = (out.trim().split("\n").pop() || "").trim();
          await ctx.supabase.from("project_github_links")
            .update({ last_push_at: new Date().toISOString() })
            .eq("project_id", ctx.projectId);
          return {
            ok: !out.includes("error:") && !out.includes("rejected"),
            repo_full_name: repo,
            branch,
            commit_sha: /^[a-f0-9]{40}$/i.test(sha) ? sha : null,
            output_tail: out.slice(-800),
          };
        } catch (e) {
          return { ok: false, error: String((e as Error).message ?? e) };
        }
      },
    }),
    think: tool({
      description:
        "Internal scratch-pad for planning — no side-effects. Use to outline a multi-step plan before executing tools.",
      inputSchema: z.object({ thought: z.string() }),
      execute: async ({ thought }) => ({ ok: true, noted: thought.slice(0, 400) }),
    }),
    ...buildBrowserTools(sandbox, cwd),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const auth = req.headers.get("Authorization") || "";
    const token = auth.replace(/^Bearer\s+/i, "");
    if (!token) {
      return new Response(JSON.stringify({ error: "auth required" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseAuth = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const { data: userData, error: userErr } = await supabaseAuth.auth.getUser(token);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "invalid token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = userData.user.id;

    const body = await req.json() as { projectId: string; messages: UIMessage[] };
    const { projectId, messages } = body;
    if (!projectId || !Array.isArray(messages)) {
      return new Response(JSON.stringify({ error: "projectId and messages required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const { data: project } = await supabase
      .from("projects")
      .select("id, user_id")
      .eq("id", projectId)
      .maybeSingle();
    if (!project || project.user_id !== userId) {
      return new Response(JSON.stringify({ error: "project not owned" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const sandbox = await getOrCreateSandbox(supabase, projectId, userId);
    const tools = buildTools(sandbox, { supabase, projectId, userId, userToken: token });

    const anthropic = createAnthropic({ apiKey: ANTHROPIC_API_KEY });

    // Build dynamic per-turn context: project tree + memory rules + @file
    // mentions + sliding-window summary of older messages.
    const dynCtx = await buildDynamicContext({
      sandbox, supabase, projectId, userId, messages,
    });

    const modelMessages = convertToModelMessages(dynCtx.messages);
    // Mark the last message with cache_control so Anthropic caches the
    // system + tools + prior conversation prefix (prompt caching).
    if (modelMessages.length > 0) {
      const last: any = modelMessages[modelMessages.length - 1];
      last.providerOptions = {
        ...(last.providerOptions ?? {}),
        anthropic: { cacheControl: { type: "ephemeral" } },
      };
    }

    // Resumable runs: persist a per-run assistant row progressively. If the
    // stream is interrupted (network drop, tab close), the partial parts +
    // status='running' remain so a refresh shows everything up to the last
    // completed step. The next turn marks stale 'running' rows as 'interrupted'.
    const runId = crypto.randomUUID();
    const assistantMessageId = crypto.randomUUID();

    try {
      await supabase
        .from("chat_messages")
        .update({ status: "interrupted" })
        .eq("project_id", projectId)
        .eq("status", "running");
    } catch { /* non-fatal */ }

    // Persist the user turn immediately (survives interruption).
    try {
      const lastUser = [...messages].reverse().find((m) => m.role === "user");
      if (lastUser) {
        const parts = (lastUser as any).parts ?? [];
        const textContent = typeof (lastUser as any).content === "string"
          ? (lastUser as any).content
          : (Array.isArray(parts)
              ? parts.filter((p: any) => p.type === "text").map((p: any) => p.text).join("")
              : "");
        await supabase.from("chat_messages").insert({
          project_id: projectId,
          user_id: userId,
          role: "user",
          content: textContent,
          parts,
          run_id: runId,
          status: "complete",
        });
      }
    } catch (err) { console.error("[agent] persist user failed:", err); }

    const accumulatedSteps: any[] = [];
    const persistAssistant = async (status: "running" | "complete" | "failed") => {
      try {
        const textOut = accumulatedSteps
          .flatMap((s: any) => Array.isArray(s.content) ? s.content : [])
          .filter((c: any) => c?.type === "text")
          .map((c: any) => c.text)
          .join("");
        await supabase.from("chat_messages").upsert({
          id: assistantMessageId,
          project_id: projectId,
          user_id: userId,
          role: "assistant",
          content: textOut,
          parts: accumulatedSteps,
          run_id: runId,
          status,
        }, { onConflict: "id" });
      } catch (err) { console.error("[agent] persist assistant failed:", err); }
    };

    const result = streamText({
      model: anthropic("claude-sonnet-4-5-20250929"),
      messages: [
        {
          role: "system",
          content: SYSTEM_PROMPT,
          providerOptions: {
            anthropic: { cacheControl: { type: "ephemeral" } },
          },
        } as any,
        ...(dynCtx.contextSystem
          ? [{ role: "system" as const, content: dynCtx.contextSystem } as any]
          : []),
        ...modelMessages,
      ],
      tools,
      stopWhen: stepCountIs(50),
      onStepFinish: async ({ response }) => {
        accumulatedSteps.length = 0;
        accumulatedSteps.push(...(response.messages as any[]));
        await persistAssistant("running");
      },
      onFinish: async ({ response }) => {
        accumulatedSteps.length = 0;
        accumulatedSteps.push(...(response.messages as any[]));
        await persistAssistant("complete");
      },
      onError: async (err: any) => {
        console.error("[agent] stream error:", err);
        await persistAssistant("failed");
      },
    });

    return result.toUIMessageStreamResponse({ headers: corsHeaders });
  } catch (err) {
    console.error("[agent] fatal:", err);
    return new Response(JSON.stringify({ error: String((err as Error).message || err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
