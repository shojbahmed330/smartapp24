// Auto-extracted from agent/index.ts during the modularization refactor.
// Each tool returns a partial tool map; tools/index.ts merges them.
import { tool } from "npm:ai@5.0.26";
import { z } from "npm:zod@3.23.8";
import type { DaytonaSandbox } from "../../_shared/daytona.ts";
import type { ToolCtx } from "../shared.ts";

export function makeSearchTools(sandbox: DaytonaSandbox, ctx: ToolCtx, cwd: string) {
  return {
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
  };
}
