// Auto-extracted from agent/index.ts during the modularization refactor.
// Each tool returns a partial tool map; tools/index.ts merges them.
import { tool } from "npm:ai@5.0.26";
import { z } from "npm:zod@3.23.8";
import type { DaytonaSandbox } from "../../_shared/daytona.ts";
import type { ToolCtx } from "../shared.ts";

export function makeOpsTools(sandbox: DaytonaSandbox, ctx: ToolCtx, cwd: string) {
  return {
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

  };
}
