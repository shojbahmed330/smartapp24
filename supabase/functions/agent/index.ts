// New agent orchestrator — Claude (via AI SDK) + Daytona sandbox.
// Replaces legacy ai-agent / ai-agent-v2 / heal-claude / plan-chat / visual-review.

import { createClient } from "npm:@supabase/supabase-js@2";
import { streamText, tool, stepCountIs, convertToModelMessages, type UIMessage } from "npm:ai@5.0.26";
import { createAnthropic } from "npm:@ai-sdk/anthropic@2.0.0";
import { createOpenAI } from "npm:@ai-sdk/openai@2.0.0";
import { z } from "npm:zod@3.23.8";
import { corsHeaders } from "../_shared/cors.ts";
import { createSandbox, wrapSandbox, getSandboxInfo, startSandbox, waitUntilToolboxReady, isToolboxNotReadyError, type DaytonaSandbox } from "../_shared/daytona.ts";
import { PICKER_RUNTIME_JS } from "../_shared/pickerRuntime.ts";
import { buildBrowserTools } from "../_shared/browserTools.ts";
import { buildDynamicContext } from "../_shared/contextBuilder.ts";
import { SYSTEM_PROMPT } from "../_shared/systemPrompt.ts";
import { pickModel, extractLastUserText } from "../_shared/modelRouter.ts";
import { computeDepImpact } from "../_shared/depGraph.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY") || "";
const DAYTONA_SNAPSHOT = Deno.env.get("DAYTONA_SNAPSHOT") || ""; // e.g. "lovable-base-v1"

// SYSTEM_PROMPT now lives in ../_shared/systemPrompt.ts (kept under file-modularity rules).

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
    const info = await getSandboxInfo(id);
    if (info) {
      await ensureRunning(id);
      try {
        await waitUntilToolboxReady(id, 45);
      } catch (err) {
        if (!isToolboxNotReadyError(err)) throw err;
        console.warn(`[agent] stale Daytona toolbox ${id}; recreating for project ${projectId}`);
        await supabase.from("daytona_workspaces").delete().eq("project_id", projectId);
      }
      const stillExisting = await supabase
        .from("daytona_workspaces")
        .select("workspace_id")
        .eq("project_id", projectId)
        .maybeSingle();
      if (!stillExisting.data?.workspace_id) {
        return getOrCreateSandbox(supabase, projectId, userId);
      }
      await supabase.from("daytona_workspaces")
        .update({ last_used_at: new Date().toISOString() })
        .eq("project_id", projectId);
      return await wrapSandbox(id);
    }

    // The workspace row can outlive the external sandbox if the user deletes or
    // archives it in Daytona. Drop the stale pointer and create a fresh sandbox.
    console.warn(`[agent] stale Daytona workspace ${id}; recreating for project ${projectId}`);
    await supabase.from("daytona_workspaces").delete().eq("project_id", projectId);
  }

  const sandbox = await createSandbox({
    ...(DAYTONA_SNAPSHOT ? { snapshot: DAYTONA_SNAPSHOT } : { language: "typescript" }),
    isPublic: true,
    label: projectId,
    envVars: { NODE_ENV: "development" },
    autoStopInterval: 60,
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
      description:
        "Run a production build (vite build) and return STRUCTURED diagnostics: { ok, errors:[{file,line,col,message,kind}], output_tail }. " +
        "MANDATORY before declaring a non-trivial change done. If errors[] is non-empty, fix them with edit_file/write_file then call build_app again. " +
        "Hard cap: 3 build retries per turn — after that, summarize and ask the user.",
      inputSchema: z.object({}),
      execute: async () => {
        const r = await sandbox.exec("npm run build 2>&1 | tail -n 300", cwd, 600);
        const out = String((r as any).stdout ?? (r as any).result ?? "");
        const errors: Array<{ file?: string; line?: number; col?: number; message: string; kind: string; raw: string }> = [];

        // Vite/Rollup: "src/foo.tsx (12:5): Cannot find name 'Foo'"
        const viteRe = /(?:^|\n)(?:\[vite[^\]]*\]\s*)?([^\s:()]+\.[tj]sx?)[\s:()]*(?:\((\d+)[,:](\d+)\))?[^\n]*?:\s*(.+)/gi;
        for (const m of out.matchAll(viteRe)) {
          const msg = (m[4] ?? "").trim();
          if (!msg || msg.length < 4) continue;
          if (/^node_modules\//.test(m[1])) continue;
          errors.push({ file: m[1], line: m[2] ? +m[2] : undefined, col: m[3] ? +m[3] : undefined, message: msg.slice(0, 300), kind: "build", raw: m[0].slice(0, 400) });
        }
        // Rollup "Could not resolve" / "is not exported by"
        const resolveRe = /(?:Could not resolve|is not exported by|Module not found)[^\n]+/g;
        for (const m of out.matchAll(resolveRe)) {
          errors.push({ message: m[0].trim().slice(0, 300), kind: "resolve", raw: m[0].slice(0, 400) });
        }
        // TypeScript errors (when build pipes tsc)
        const tscRe = /^(.+?)\((\d+),(\d+)\):\s+error\s+TS\d+:\s+(.+)$/gm;
        for (const m of out.matchAll(tscRe)) {
          errors.push({ file: m[1], line: +m[2], col: +m[3], message: m[4], kind: "ts", raw: m[0] });
        }

        // Detect overall failure even if no parsed line matched
        const failed = /(?:error during build|build failed|✘|exit\s+(?:code\s+)?[1-9])/i.test(out)
          || errors.length > 0;

        // Dedupe
        const seen = new Set<string>();
        const unique = errors.filter((e) => {
          const k = `${e.kind}|${e.file ?? ""}|${e.line ?? ""}|${e.message.slice(0, 80)}`;
          if (seen.has(k)) return false;
          seen.add(k); return true;
        });

        return {
          ok: !failed && unique.length === 0,
          errors: unique,
          output_tail: out.slice(-2000),
          hint: !failed
            ? "Build succeeded. Safe to declare done."
            : unique.length > 0
              ? `Build failed with ${unique.length} parsed error(s). Fix the files above, then call build_app again.`
              : "Build failed but no errors could be parsed — read output_tail manually and diagnose.",
        };
      },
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
        "Server BLOCKS forbidden ops (touching auth/storage/realtime/vault, ALTER USER/ROLE, GRANT to system roles, " +
        "CREATE EXTENSION/USER/ROLE/DATABASE). " +
        "DESTRUCTIVE ops (DROP, TRUNCATE, DELETE/UPDATE without WHERE) return { requires_confirmation: true } — " +
        "the user must approve in the UI before they actually run. Tell the user clearly what will be lost and wait. " +
        "ALWAYS: enable RLS on every public.* table you create, and add policies that scope rows to auth.uid(). " +
        "Store roles in a separate user_roles table — NEVER on profiles. After success, schema cache auto-refreshes — " +
        "call supabase_schema again if you need updated info. Returns { ok, blocked?, requires_confirmation?, reason?, error?, result? }.",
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

    // ── High-level structured Supabase migrations ────────────────
    // These wrap supabase_sql with hard-coded safe templates so the model
    // can't forget RLS, search_path, or timestamps. PREFER these over
    // hand-written SQL for the common cases.
    supabase_create_table: tool({
      description:
        "Create a public.<name> table the SAFE way: auto-adds id (uuid PK), created_at, updated_at, " +
        "auto-attaches an updated_at trigger, ENABLES RLS, and (when owned_by_user=true) adds user_id + the four owner policies. " +
        "Use this instead of raw supabase_sql for new tables. Skip id/created_at/updated_at/user_id in columns — added automatically.",
      inputSchema: z.object({
        name: z.string().regex(/^[a-z_][a-z0-9_]*$/, "snake_case only"),
        owned_by_user: z.boolean().default(true),
        columns: z.array(z.object({
          name: z.string().regex(/^[a-z_][a-z0-9_]*$/),
          type: z.string().describe("Postgres type, e.g. text, integer, boolean, jsonb, numeric(10,2), timestamptz"),
          nullable: z.boolean().default(true),
          default: z.string().optional().describe("Raw SQL default, e.g. \"'pending'\" or 'false'"),
          unique: z.boolean().default(false),
        })).min(1),
        public_read: z.boolean().default(false),
      }),
      execute: async ({ name, owned_by_user, columns, public_read }) => {
        const cols = columns.map((c) => {
          const parts = [`  ${c.name} ${c.type}`];
          if (!c.nullable) parts.push("NOT NULL");
          if (c.default !== undefined) parts.push(`DEFAULT ${c.default}`);
          if (c.unique) parts.push("UNIQUE");
          return parts.join(" ");
        }).join(",\n");

        const userIdLine = owned_by_user
          ? `  user_id uuid NOT NULL DEFAULT auth.uid(),\n`
          : "";

        const ownerPolicies = owned_by_user ? `
CREATE POLICY "${name}_owner_select" ON public.${name}
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "${name}_owner_insert" ON public.${name}
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "${name}_owner_update" ON public.${name}
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "${name}_owner_delete" ON public.${name}
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
` : "";

        const publicReadPolicy = public_read ? `
CREATE POLICY "${name}_public_read" ON public.${name}
  FOR SELECT TO anon, authenticated USING (true);
` : "";

        const sql = `
CREATE TABLE IF NOT EXISTS public.${name} (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
${userIdLine}${cols},
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.${name} ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;

DROP TRIGGER IF EXISTS ${name}_set_updated_at ON public.${name};
CREATE TRIGGER ${name}_set_updated_at
  BEFORE UPDATE ON public.${name}
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
${ownerPolicies}${publicReadPolicy}`.trim();

        const r = await fetch(`${SUPABASE_URL}/functions/v1/supabase-run-sql`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${ctx.userToken}` },
          body: JSON.stringify({ project_id: ctx.projectId, sql }),
        });
        const text = await r.text();
        try { const j = JSON.parse(text); return { ...j, sql_used: sql }; }
        catch { return { ok: false, error: text.slice(0, 500), sql_used: sql }; }
      },
    }),
    supabase_add_policy: tool({
      description:
        "Add an RLS policy to an existing public.<table> via named template. " +
        "template = 'owner_all' (4 owner policies), 'public_read' (anon SELECT), 'admin_all' (uses public.has_role), or 'custom'.",
      inputSchema: z.object({
        table: z.string().regex(/^[a-z_][a-z0-9_]*$/),
        template: z.enum(["owner_all", "public_read", "admin_all", "custom"]),
        custom_name: z.string().optional(),
        custom_op: z.enum(["SELECT","INSERT","UPDATE","DELETE","ALL"]).optional(),
        custom_using: z.string().optional(),
        custom_check: z.string().optional(),
      }),
      execute: async ({ table, template, custom_name, custom_op, custom_using, custom_check }) => {
        let sql = "";
        if (template === "owner_all") {
          sql = `
CREATE POLICY "${table}_owner_select" ON public.${table} FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "${table}_owner_insert" ON public.${table} FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "${table}_owner_update" ON public.${table} FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "${table}_owner_delete" ON public.${table} FOR DELETE TO authenticated USING (auth.uid() = user_id);
`.trim();
        } else if (template === "public_read") {
          sql = `CREATE POLICY "${table}_public_read" ON public.${table} FOR SELECT TO anon, authenticated USING (true);`;
        } else if (template === "admin_all") {
          sql = `CREATE POLICY "${table}_admin_all" ON public.${table} FOR ALL TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));`;
        } else {
          if (!custom_name || !custom_op) return { ok: false, error: "custom requires custom_name + custom_op" };
          const usingPart = custom_using ? `USING (${custom_using})` : "";
          const checkPart = custom_check ? `WITH CHECK (${custom_check})` : "";
          sql = `CREATE POLICY "${custom_name}" ON public.${table} FOR ${custom_op} TO authenticated ${usingPart} ${checkPart};`.trim();
        }
        const r = await fetch(`${SUPABASE_URL}/functions/v1/supabase-run-sql`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${ctx.userToken}` },
          body: JSON.stringify({ project_id: ctx.projectId, sql }),
        });
        const text = await r.text();
        try { const j = JSON.parse(text); return { ...j, sql_used: sql }; }
        catch { return { ok: false, error: text.slice(0, 500), sql_used: sql }; }
      },
    }),
    supabase_setup_auth: tool({
      description:
        "One-shot scaffold for user auth: creates public.profiles, public.user_roles + app_role enum, " +
        "SECURITY DEFINER public.has_role(uuid, app_role), and a handle_new_user trigger that auto-creates profile + default 'user' role on signup. " +
        "Idempotent. Call BEFORE any feature that depends on user identity.",
      inputSchema: z.object({}).optional(),
      execute: async () => {
        const sql = `
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY "profiles_self_select" ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "profiles_self_update" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "profiles_self_insert" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY "user_roles_self_select" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role
  );
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)))
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'user')
  ON CONFLICT (user_id, role) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
`.trim();
        const r = await fetch(`${SUPABASE_URL}/functions/v1/supabase-run-sql`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${ctx.userToken}` },
          body: JSON.stringify({ project_id: ctx.projectId, sql }),
        });
        const text = await r.text();
        try { const j = JSON.parse(text); return { ...j, sql_used: sql }; }
        catch { return { ok: false, error: text.slice(0, 500), sql_used: sql }; }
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
        category: z.enum(["preference", "design", "feature", "constraint", "lesson", "bug"]).default("preference"),
        weight: z.number().int().min(1).max(10).default(1).describe("Higher = more important. Corrections = 5+, lessons from bugs = 3+."),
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
    record_lesson: tool({
      description:
        "Project Knowledge Base — save a one-line LESSON after fixing a non-trivial bug, build error or runtime crash so future turns avoid the same mistake. " +
        "Use AFTER heal/build_app finally goes ok:true following ≥2 failed iterations on the same root cause. " +
        "Format: 'When X, do Y because Z' or 'Avoid X — causes Y. Use Y instead.' One specific actionable rule. " +
        "DO NOT use for: trivial typos, one-shot fixes, things already in the system prompt. " +
        "Lessons are auto-injected into every future turn for this project.",
      inputSchema: z.object({
        lesson: z.string().min(10).max(400).describe("One-line actionable rule. Specific to this project's stack/patterns."),
        kind: z.enum(["bug", "lesson"]).default("lesson"),
        weight: z.number().int().min(1).max(10).default(3),
      }),
      execute: async ({ lesson, kind, weight }) => {
        // Dedupe near-identical lessons (case-insensitive prefix match)
        const probe = lesson.slice(0, 60).toLowerCase();
        const { data: existing } = await ctx.supabase
          .from("project_memory")
          .select("id, content")
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId)
          .in("category", ["lesson", "bug"])
          .limit(50);
        const dup = (existing ?? []).find((m: any) => String(m.content).toLowerCase().startsWith(probe));
        if (dup) return { ok: true, deduped: true, existing_id: dup.id };
        const { error } = await ctx.supabase.from("project_memory").insert({
          project_id: ctx.projectId,
          user_id: ctx.userId,
          content: lesson,
          category: kind,
          weight,
          source: "agent_lesson",
        });
        if (error) return { ok: false, error: error.message };
        return { ok: true, saved: { lesson, kind, weight } };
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
          // Accept either ["title","description"] or [{name,type,nullable,default}, ...]
          // — models often send richer column objects. Normalized below before persist.
          columns: z.array(z.union([
            z.string().max(120),
            z.object({
              name: z.string().max(80),
              type: z.string().max(40).optional(),
              nullable: z.boolean().optional(),
              default: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
            }).passthrough(),
          ])).max(30),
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
    dep_graph_impact: tool({
      description:
        "Per-file dependency-aware planner. Given a list of files you intend to edit/rename/delete, returns the importer files that will likely break. " +
        "Call BEFORE renaming exported symbols, deleting files, changing prop signatures of shared components, or refactoring hooks/types. " +
        "Returns { changed, direct_importers, transitive, exported_symbols, hint }. " +
        "If importers exist, INCLUDE them in your edit batch (multi_edit) — don't ship a half-broken refactor. " +
        "Note: dynamic imports (import('...')) are not detected.",
      inputSchema: z.object({
        changed_paths: z.array(z.string().min(1)).min(1).max(20).describe("Project-relative paths, e.g. ['src/components/Button.tsx']"),
        max_results: z.number().int().min(1).max(100).default(30),
        transitive_depth: z.number().int().min(1).max(4).default(2),
      }),
      execute: async ({ changed_paths, max_results, transitive_depth }) => {
        try {
          const r = await computeDepImpact(sandbox, cwd, changed_paths, {
            maxResults: max_results,
            transitiveDepth: transitive_depth,
          });
          return { ok: true, ...r };
        } catch (e) {
          return { ok: false, error: String((e as Error).message ?? e) };
        }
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
    // ── Auth scaffolding (frontend) ──────────────────────────────
    scaffold_auth_pages: tool({
      description:
        "One-shot scaffold of complete frontend auth: writes Login.tsx, Register.tsx, ForgotPassword.tsx, ResetPassword.tsx, " +
        "useAuth hook, ProtectedRoute, and a client-side supabase setup file. Uses semantic tokens, mobile-first layout, " +
        "Zod validation, react-hook-form, and onAuthStateChange BEFORE getSession. " +
        "Call this AFTER supabase_setup_auth. The agent must still wire routes in router.tsx and run heal+build_app afterward.",
      inputSchema: z.object({
        with_google: z.boolean().default(false).describe("Add Google OAuth button on Login + Register."),
        base_dir: z.string().default("src").describe("Project root (default 'src')."),
      }),
      execute: async ({ with_google, base_dir }) => {
        const written: string[] = [];
        const w = async (rel: string, content: string) => {
          await sandbox.writeFile(`${cwd}/${base_dir}/${rel}`, content);
          written.push(`${base_dir}/${rel}`);
        };

        await w("hooks/useAuth.tsx", `import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

interface AuthCtx { session: Session | null; user: User | null; loading: boolean; signOut: () => Promise<void>; }
const Ctx = createContext<AuthCtx>({ session: null, user: null, loading: true, signOut: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Listener FIRST, then getSession — required order.
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, s) => {
      setSession(s);
      setLoading(false);
    });
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    return () => sub.subscription.unsubscribe();
  }, []);

  const signOut = async () => { await supabase.auth.signOut(); };
  return <Ctx.Provider value={{ session, user: session?.user ?? null, loading, signOut }}>{children}</Ctx.Provider>;
}
export const useAuth = () => useContext(Ctx);
`);

        await w("components/auth/ProtectedRoute.tsx", `import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="min-h-[100dvh] flex items-center justify-center text-muted-foreground">Loading…</div>;
  if (!session) return <Navigate to="/login" state={{ from: loc }} replace />;
  return <>{children}</>;
}
`);

        const googleBtn = with_google ? `
        <Button type="button" variant="outline" className="w-full active:scale-[0.97]"
          onClick={() => supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } })}>
          Continue with Google
        </Button>` : "";

        await w("pages/auth/Login.tsx", `import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

const Schema = z.object({ email: z.string().email().max(255), password: z.string().min(6).max(128) });

export default function Login() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const nav = useNavigate();

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Schema.safeParse({ email, password });
    if (!parsed.success) { toast.error(parsed.error.issues[0].message); return; }
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    nav("/", { replace: true });
  };

  return (
    <main className="min-h-[100dvh] flex flex-col bg-background px-6 pt-[env(safe-area-inset-top)]">
      <header className="pt-12 pb-8"><h1 className="text-3xl font-bold text-foreground">Welcome back</h1>
        <p className="text-muted-foreground mt-1">Sign in to continue</p></header>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div><Label>Email</Label><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div><Label>Password</Label><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        <Link to="/forgot-password" className="text-sm text-primary self-end -mt-2">Forgot password?</Link>
        <Button type="submit" disabled={loading} className="w-full active:scale-[0.97]">{loading ? "Signing in…" : "Sign in"}</Button>${googleBtn}
        <p className="text-center text-sm text-muted-foreground mt-2">No account? <Link to="/register" className="text-primary font-medium">Register</Link></p>
      </form>
    </main>
  );
}
`);

        await w("pages/auth/Register.tsx", `import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

const Schema = z.object({
  display_name: z.string().trim().min(2).max(60),
  email: z.string().email().max(255),
  password: z.string().min(6).max(128),
});

export default function Register() {
  const [display_name, setName] = useState(""); const [email, setEmail] = useState("");
  const [password, setPassword] = useState(""); const [loading, setLoading] = useState(false);
  const nav = useNavigate();

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Schema.safeParse({ display_name, email, password });
    if (!parsed.success) { toast.error(parsed.error.issues[0].message); return; }
    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email, password,
      options: { emailRedirectTo: window.location.origin, data: { display_name } },
    });
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Check your email to confirm your account.");
    nav("/login", { replace: true });
  };

  return (
    <main className="min-h-[100dvh] flex flex-col bg-background px-6 pt-[env(safe-area-inset-top)]">
      <header className="pt-12 pb-8"><h1 className="text-3xl font-bold text-foreground">Create account</h1>
        <p className="text-muted-foreground mt-1">Start in 30 seconds</p></header>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div><Label>Display name</Label><Input value={display_name} onChange={(e) => setName(e.target.value)} required /></div>
        <div><Label>Email</Label><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div><Label>Password</Label><Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        <Button type="submit" disabled={loading} className="w-full active:scale-[0.97]">{loading ? "Creating…" : "Create account"}</Button>${googleBtn}
        <p className="text-center text-sm text-muted-foreground mt-2">Have an account? <Link to="/login" className="text-primary font-medium">Sign in</Link></p>
      </form>
    </main>
  );
}
`);

        await w("pages/auth/ForgotPassword.tsx", `import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function ForgotPassword() {
  const [email, setEmail] = useState(""); const [sent, setSent] = useState(false); const [loading, setLoading] = useState(false);
  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: \`\${window.location.origin}/reset-password\`,
    });
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    setSent(true);
  };
  return (
    <main className="min-h-[100dvh] flex flex-col bg-background px-6 pt-[env(safe-area-inset-top)]">
      <header className="pt-12 pb-8"><h1 className="text-3xl font-bold text-foreground">Reset password</h1>
        <p className="text-muted-foreground mt-1">We'll email you a reset link</p></header>
      {sent ? (
        <div className="rounded-2xl bg-card p-4 text-card-foreground">Check your inbox for the reset link.</div>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div><Label>Email</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
          <Button type="submit" disabled={loading} className="active:scale-[0.97]">{loading ? "Sending…" : "Send reset link"}</Button>
        </form>
      )}
      <Link to="/login" className="text-primary mt-4 self-center">Back to login</Link>
    </main>
  );
}
`);

        await w("pages/auth/ResetPassword.tsx", `import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function ResetPassword() {
  const [password, setPassword] = useState(""); const [loading, setLoading] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const nav = useNavigate();

  useEffect(() => {
    // Supabase emits PASSWORD_RECOVERY when user lands via email link.
    const { data: sub } = supabase.auth.onAuthStateChange((evt) => {
      if (evt === "PASSWORD_RECOVERY") setRecovery(true);
    });
    if (window.location.hash.includes("type=recovery")) setRecovery(true);
    return () => sub.subscription.unsubscribe();
  }, []);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) { toast.error("Password must be ≥6 chars"); return; }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Password updated"); nav("/login", { replace: true });
  };

  return (
    <main className="min-h-[100dvh] flex flex-col bg-background px-6 pt-[env(safe-area-inset-top)]">
      <header className="pt-12 pb-8"><h1 className="text-3xl font-bold text-foreground">Set new password</h1></header>
      {recovery ? (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div><Label>New password</Label><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
          <Button type="submit" disabled={loading} className="active:scale-[0.97]">{loading ? "Updating…" : "Update password"}</Button>
        </form>
      ) : (
        <div className="text-muted-foreground">This page only works from a password-reset email link.</div>
      )}
    </main>
  );
}
`);

        return {
          ok: true,
          written,
          next_steps: [
            "Wrap the app in <AuthProvider> in main.tsx.",
            "Add routes in your router: /login, /register, /forgot-password, /reset-password (all PUBLIC).",
            "Wrap protected pages with <ProtectedRoute>.",
            "Run heal then build_app to verify.",
          ],
        };
      },
    }),

    // ── Edge function scaffold ───────────────────────────────────
    scaffold_edge_function: tool({
      description:
        "Generate a production-ready Supabase Edge Function under supabase/functions/<name>/index.ts in the sandbox repo, " +
        "with CORS handling, JWT validation (when require_auth=true), and Zod input validation. " +
        "Provide handler_code as the body of the POST handler — it has access to `body` (validated), `user` (when require_auth), and `supabase` (service-role client). " +
        "Lovable Cloud auto-deploys on push.",
      inputSchema: z.object({
        name: z.string().regex(/^[a-z][a-z0-9-]*$/, "kebab-case"),
        require_auth: z.boolean().default(true),
        input_schema: z.string().default("z.object({})").describe("Zod schema literal, e.g. z.object({ message: z.string().min(1) })"),
        handler_code: z.string().min(10).describe("Body of the POST handler. Must return a Response."),
      }),
      execute: async ({ name, require_auth, input_schema, handler_code }) => {
        const authBlock = require_auth ? `
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\\s+/i, "");
  if (!token) return new Response(JSON.stringify({ error: "auth required" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  const { data: u, error: ue } = await supabase.auth.getUser(token);
  if (ue || !u.user) return new Response(JSON.stringify({ error: "invalid token" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  const user = u.user;` : `  const user = null;`;

        const code = `import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const InputSchema = ${input_schema};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  try {
${authBlock}

    const raw = await req.json().catch(() => ({}));
    const parsed = InputSchema.safeParse(raw);
    if (!parsed.success) {
      return new Response(JSON.stringify({ error: parsed.error.flatten() }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const body = parsed.data;

    // ─── handler ──────────────────────────────────────────────
${handler_code.split("\n").map((l) => "    " + l).join("\n")}
    // ──────────────────────────────────────────────────────────
  } catch (err) {
    console.error("${name} error:", err);
    return new Response(JSON.stringify({ error: (err as Error).message ?? "internal error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
`;
        const path = `supabase/functions/${name}/index.ts`;
        await sandbox.writeFile(`${cwd}/${path}`, code);
        return { ok: true, path, hint: "Lovable Cloud auto-deploys on next push. Call this function from the frontend with supabase.functions.invoke('" + name + "', { body: {...} })." };
      },
    }),

    // ── E2E smoke test ───────────────────────────────────────────
    e2e_smoke_test: tool({
      description:
        "Run a quick HTTP smoke test against the running dev server: fetches each route, reports HTTP status + first H1 text + presence of any console.error in the HTML. " +
        "Use AFTER build_app passes for any non-trivial change. Returns { ok, results:[{path,status,title,issues}] }.",
      inputSchema: z.object({
        paths: z.array(z.string()).default(["/"]).describe("Routes to probe, e.g. ['/', '/login', '/dashboard']"),
      }),
      execute: async ({ paths }) => {
        // Ensure dev server running
        const ps = await sandbox.exec("pgrep -f 'vite' >/dev/null && echo Y || echo N", cwd, 5);
        const running = String((ps as any).stdout ?? (ps as any).result ?? "").trim() === "Y";
        if (!running) {
          await sandbox.exec("nohup npm run dev -- --host 0.0.0.0 --port 5173 > /tmp/dev.log 2>&1 &", cwd, 10);
          // wait for readiness
          for (let i = 0; i < 20; i++) {
            const r = await sandbox.exec("curl -fsS -o /dev/null -w '%{http_code}' http://localhost:5173 2>/dev/null || echo 000", cwd, 5);
            if (String((r as any).stdout ?? (r as any).result ?? "").trim() === "200") break;
            await new Promise((res) => setTimeout(res, 1500));
          }
        }

        const results: Array<{ path: string; status: number; title?: string; issues: string[] }> = [];
        for (const p of paths) {
          const safe = p.replace(/'/g, "");
          const r = await sandbox.exec(`curl -fsS -o /tmp/__page.html -w '%{http_code}' 'http://localhost:5173${safe}' 2>/dev/null || echo 000`, cwd, 30);
          const status = parseInt(String((r as any).stdout ?? (r as any).result ?? "000").trim(), 10) || 0;
          const html = await sandbox.readFile("/tmp/__page.html").catch(() => "");
          const titleMatch = html.match(/<h1[^>]*>([^<]{1,120})<\/h1>/i);
          const issues: string[] = [];
          if (status !== 200) issues.push(`HTTP ${status}`);
          if (/Uncaught|TypeError|ReferenceError|SyntaxError/.test(html)) issues.push("Error keyword in HTML");
          if (html.length < 300) issues.push("Empty/blank HTML");
          results.push({ path: p, status, title: titleMatch?.[1]?.trim(), issues });
        }
        const ok = results.every((r) => r.status === 200 && r.issues.length === 0);
        return { ok, results, hint: ok ? "All routes respond healthy." : "Fix routes flagged with issues, then run heal + build_app + e2e_smoke_test again." };
      },
    }),

    think: tool({
      description:
        "Internal scratch-pad for planning — no side-effects. Use to outline a multi-step plan before executing tools.",
      inputSchema: z.object({ thought: z.string() }),
      execute: async ({ thought }) => ({ ok: true, noted: thought.slice(0, 400) }),
    }),
    ...buildBrowserTools(sandbox, cwd, ctx.projectId),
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

    const body = await req.json() as { projectId: string; messages: UIMessage[]; model?: string; mode?: string };
    const { projectId, messages } = body;
    let modelOverride = body.model || req.headers.get("x-agent-model") || null;
    // Blocklist: models that emit OpenAI Harmony channel tokens
    // (e.g. "<|channel|>commentary") and break tool-calling because the
    // tokens leak into toolName. Fall back to the default router.
    const HARMONY_BLOCKED = /(^|\/)(gpt-oss|openai\/gpt-oss)/i;
    if (modelOverride && HARMONY_BLOCKED.test(modelOverride)) {
      console.warn(`[agent] blocked harmony-format model override: ${modelOverride}`);
      modelOverride = null;
    }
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

    // ── Pre-flight credit check: need at least 1 credit to start a run ──
    const { data: creditRow } = await supabase
      .from("user_credits")
      .select("balance")
      .eq("user_id", userId)
      .maybeSingle();
    const balance = creditRow?.balance ?? 0;
    if (balance < 1) {
      return new Response(
        JSON.stringify({
          error: "insufficient_credits",
          message: "You're out of credits. Top up to keep building.",
          balance,
        }),
        { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const sandbox = await getOrCreateSandbox(supabase, projectId, userId);
    const tools = buildTools(sandbox, { supabase, projectId, userId, userToken: token });

    const anthropicProvider = ANTHROPIC_API_KEY ? createAnthropic({ apiKey: ANTHROPIC_API_KEY }) : null;
    const openrouterProvider = OPENROUTER_API_KEY ? createOpenAI({
      apiKey: OPENROUTER_API_KEY,
      baseURL: "https://openrouter.ai/api/v1",
    }) : null;

    // Build dynamic per-turn context: project tree + memory rules + @file
    // mentions + sliding-window summary of older messages.
    const dynCtx = await buildDynamicContext({
      sandbox, supabase, projectId, userId, messages,
    });

    const modelMessages = convertToModelMessages(dynCtx.messages);
    // ── Provider resolution ────────────────────────────────────
    // Rules:
    //  - No model override → use Anthropic (default, production).
    //  - Model override that contains "/" (e.g. "nvidia/nemotron-...:free",
    //    "deepseek/deepseek-chat-v3.1:free") → route to OpenRouter as-is.
    //  - Explicit "x-provider" header / body.provider wins over heuristics.
    //  - Prefix "openrouter/<id>" forces OpenRouter and the prefix is stripped.
    const explicitProvider = (req.headers.get("x-provider") || (body as any).provider || "").toLowerCase().trim();
    const looksLikeOpenRouterId = !!modelOverride && modelOverride.includes("/");
    const useProvider: "anthropic" | "openrouter" =
      explicitProvider === "openrouter" ? "openrouter"
      : explicitProvider === "anthropic" ? "anthropic"
      : modelOverride?.startsWith("openrouter/") ? "openrouter"
      : looksLikeOpenRouterId ? "openrouter"
      : anthropicProvider && ANTHROPIC_API_KEY ? "anthropic"
      : openrouterProvider && OPENROUTER_API_KEY ? "openrouter"
      : "anthropic";

    // For OpenRouter we keep the full ID (incl. ":free" suffix). Only strip
    // the synthetic "openrouter/" prefix if the user typed it.
    const cleanModelOverride = modelOverride
      ? (useProvider === "openrouter"
          ? modelOverride.replace(/^openrouter\//, "")
          : modelOverride)
      : modelOverride;

    // Mark the last message with cache_control so Anthropic caches the
    // system + tools + prior conversation prefix (prompt caching).
    // Only applied when using the Anthropic provider directly.
    if (useProvider === "anthropic" && modelMessages.length > 0) {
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
    let creditCost = 0;

    // ── Live progress meter (#12) ─────────────────────────────
    // Per-step token accumulators + tool timeline are written into the
    // assistant message metadata on every onStepFinish so the chat realtime
    // pipeline pushes them to the UI as the run streams.
    let cumIn = 0;
    let cumOut = 0;
    const toolTimeline: Array<{ name: string; status: "started" | "ok" | "fail"; t: number; ms?: number; summary?: string }> = [];
    const toolStartedAt = new Map<string, number>();

    const estimateCost = (inTok: number, outTok: number, steps: number, model: string): number => {
      const m = (model || "").toLowerCase();
      let inRate = 1, outRate = 4;
      if (m.includes("sonnet") || m.includes("opus")) { inRate = 3; outRate = 15; }
      else if (m.includes("haiku") || m.includes("flash")) { inRate = 0.25; outRate = 1.25; }
      else if (m.includes("gpt-5") || m.includes("gemini-2.5-pro") || (m.includes("gemini") && m.includes("pro"))) { inRate = 1.25; outRate = 5; }
      const cost = (inTok / 1000) * inRate + (outTok / 1000) * outRate + steps * 0.5;
      return Math.max(1, Math.ceil(cost));
    };

    const persistAssistant = async (status: "running" | "complete" | "failed") => {
      try {
        const textOut = accumulatedSteps
          .flatMap((s: any) => Array.isArray(s.content) ? s.content : [])
          .filter((c: any) => c?.type === "text")
          .map((c: any) => c.text)
          .join("");
        const liveEstimated = estimateCost(cumIn, cumOut, totalSteps, route?.modelId ?? "");
        await supabase.from("chat_messages").upsert({
          id: assistantMessageId,
          project_id: projectId,
          user_id: userId,
          role: "assistant",
          content: textOut,
          parts: accumulatedSteps,
          run_id: runId,
          status,
          metadata: {
            model: route.modelId,
            tier: route.tier,
            reason: route.reason,
            tokens_in: cumIn,
            tokens_out: cumOut,
            steps: totalSteps,
            estimated_credits: liveEstimated,
            tool_timeline: toolTimeline.slice(-25),
            ...(creditCost > 0 ? { credit_cost: creditCost } : {}),
          },
        }, { onConflict: "id" });
      } catch (err) { console.error("[agent] persist assistant failed:", err); }
    };

    const route = pickModel({
      lastUserText: extractLastUserText(messages as any[]),
      messageCount: messages.length,
      override: cleanModelOverride,
      mode: body.mode,
    });

    // Map internal model IDs to OpenRouter IDs when needed
    const openRouterModelMap: Record<string, string> = {
      "claude-haiku-4-5-20251001": "anthropic/claude-3-5-haiku-20241022",
      "claude-sonnet-4-5-20250929": "anthropic/claude-3-5-sonnet-20241022",
    };
    const effectiveModelId = useProvider === "openrouter"
      ? (cleanModelOverride || openRouterModelMap[route.modelId] || route.modelId)
      : (cleanModelOverride || route.modelId);

    console.log(`[agent] provider=${useProvider} model=${effectiveModelId} tier=${route.tier} reason=${route.reason}`);

    // ── Loop safety: hard step cap + consecutive tool-failure cap ──
    // Prevents credit drain when the model gets stuck retrying the same
    // failing tool call (e.g. edit_file with a missing search string).
    const MAX_STEPS = 40;
    const MAX_CONSECUTIVE_FAILURES = 6;
    let consecutiveFailures = 0;
    let totalSteps = 0;

    const providerInstance = useProvider === "openrouter" ? openrouterProvider : anthropicProvider;
    if (!providerInstance) {
      return new Response(JSON.stringify({ error: `Provider ${useProvider} not configured. Add ${useProvider === "openrouter" ? "OPENROUTER_API_KEY" : "ANTHROPIC_API_KEY"} secret.` }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // AI SDK v5's OpenAI provider defaults to the Responses API. OpenRouter's
    // Responses-compatible endpoint is still inconsistent for tool-heavy agent
    // turns (especially free/test models), returning "Invalid Responses API request".
    // Force OpenRouter traffic through Chat Completions, which is the broadly
    // supported OpenAI-compatible surface for these models.
    const languageModel = useProvider === "openrouter"
      ? (openrouterProvider as any).chat(effectiveModelId)
      : anthropicProvider!(effectiveModelId);

    const systemMsg: any = {
      role: "system",
      content: SYSTEM_PROMPT,
    };
    if (useProvider === "anthropic") {
      systemMsg.providerOptions = { anthropic: { cacheControl: { type: "ephemeral" } } };
    }

    const result = streamText({
      model: languageModel,
      messages: [
        systemMsg,
        ...(dynCtx.contextSystem
          ? [{ role: "system" as const, content: dynCtx.contextSystem } as any]
          : []),
        ...modelMessages,
      ],
      tools,
      stopWhen: ({ steps }: any) => {
        if (steps.length >= MAX_STEPS) {
          console.warn(`[agent] stop: hit MAX_STEPS=${MAX_STEPS}`);
          return true;
        }
        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          console.warn(`[agent] stop: ${consecutiveFailures} consecutive tool failures`);
          return true;
        }
        return false;
      },
      onStepFinish: async (step: any) => {
        totalSteps++;
        const response = step?.response ?? {};
        // Per-step usage (AI SDK v5 surfaces it on the step). Accumulate.
        const sUsage = step?.usage ?? {};
        cumIn += Number(sUsage?.inputTokens ?? sUsage?.promptTokens ?? 0) || 0;
        cumOut += Number(sUsage?.outputTokens ?? sUsage?.completionTokens ?? 0) || 0;

        const msgs = (response.messages ?? []) as any[];
        const toolCalls: any[] = [];
        const toolResults: any[] = [];
        for (const m of msgs) {
          const content = Array.isArray(m?.content) ? m.content : [];
          for (const c of content) {
            if (c?.type === "tool-call") toolCalls.push(c);
            else if (c?.type === "tool-result") toolResults.push(c);
          }
        }
        // Live tool timeline
        const now = Date.now();
        for (const tc of toolCalls) {
          const id = tc.toolCallId ?? tc.id ?? `${tc.toolName}-${now}`;
          if (!toolStartedAt.has(id)) {
            toolStartedAt.set(id, now);
            toolTimeline.push({ name: tc.toolName ?? "tool", status: "started", t: now });
          }
        }
        for (const tr of toolResults) {
          const id = tr.toolCallId ?? tr.id;
          const startedAt = id ? toolStartedAt.get(id) : undefined;
          const ms = startedAt ? now - startedAt : undefined;
          const out = tr?.output ?? tr?.result;
          const ok = !(out && typeof out === "object" && "ok" in out && out.ok === false);
          let summary: string | undefined;
          if (out && typeof out === "object") {
            if ("error" in out && out.error) summary = String(out.error).slice(0, 120);
            else if ("hint" in out && out.hint) summary = String(out.hint).slice(0, 120);
            else if (Array.isArray(out.errors) && out.errors.length) summary = `${out.errors.length} error(s)`;
          }
          toolTimeline.push({ name: tr.toolName ?? "tool", status: ok ? "ok" : "fail", t: now, ms, summary });
        }
        // Failure counter (unchanged behavior)
        if (toolResults.length > 0) {
          const allFailed = toolResults.every((t) => {
            const out = t?.output ?? t?.result;
            if (!out) return false;
            if (typeof out === "object" && "ok" in out) return out.ok === false;
            return false;
          });
          if (allFailed) consecutiveFailures += toolResults.length;
          else consecutiveFailures = 0;
        }
        accumulatedSteps.length = 0;
        accumulatedSteps.push(...msgs);
        await persistAssistant("running");
      },
      onFinish: async ({ response, usage }: any) => {
        accumulatedSteps.length = 0;
        accumulatedSteps.push(...(response.messages as any[]));
        console.log(`[agent] done steps=${totalSteps} usage=`, usage);

        // ── Token-based credit deduction ──
        try {
          const inTok = Number(usage?.inputTokens ?? usage?.promptTokens ?? 0);
          const outTok = Number(usage?.outputTokens ?? usage?.completionTokens ?? 0);
          const userClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
            global: { headers: { Authorization: `Bearer ${token}` } },
          });
          const { data: rpcData, error: rpcErr } = await userClient.rpc(
            "consume_run_credits",
            {
              _input_tokens: inTok,
              _output_tokens: outTok,
              _tool_iterations: totalSteps,
              _model: route.modelId,
              _reason: `agent run · ${route.tier}`,
            },
          );
          if (rpcErr) {
            console.error("[agent] consume_run_credits failed:", rpcErr);
          } else if (rpcData && typeof rpcData === "object") {
            creditCost = Number((rpcData as any).cost ?? 0);
            console.log(`[agent] charged ${creditCost} credits (in=${inTok} out=${outTok} steps=${totalSteps})`);
          }
        } catch (e) {
          console.error("[agent] credit deduction error:", e);
        }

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
