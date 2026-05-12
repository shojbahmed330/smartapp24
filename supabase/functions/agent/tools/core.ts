// Auto-extracted from agent/index.ts during the modularization refactor.
// Each tool returns a partial tool map; tools/index.ts merges them.
import { tool } from "npm:ai@5.0.26";
import { z } from "npm:zod@3.23.8";
import type { DaytonaSandbox } from "../../_shared/daytona.ts";
import type { ToolCtx } from "../shared.ts";
import { capDiffText, diffStats } from "../diff.ts";
import { getRunState } from "./_runState.ts";
import { isDevServerCommand, startDevServer } from "./devServer.ts";
import { validateWriteContent } from "./_validateContent.ts";
import { autoValidateAfterEdit } from "./_autoValidate.ts";

export function makeCoreTools(sandbox: DaytonaSandbox, ctx: ToolCtx, cwd: string) {
  return {
    list_dir: tool({
      description:
        "List files & folders at a project-relative path. Returns an empty " +
        "array when the path does not exist (does NOT throw) — treat that as " +
        "“directory not yet created” and proceed (e.g. create files with " +
        "write_file, which auto-creates parent dirs).",
      inputSchema: z.object({ path: z.string().default(".") }),
      execute: async ({ path }) => {
        const entries = await sandbox.listDir(`${cwd}/${path}`.replace(/\/+$/, ""));
        return { path, entries, count: entries.length };
      },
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
        // Refuse to persist obviously truncated code (token-cap mid-stream).
        const v = validateWriteContent(path, content);
        if (!v.ok) {
          return {
            ok: false,
            path,
            error: `write_file rejected: ${v.reason}. The file was NOT saved. Re-emit the COMPLETE file content in a single write_file call, or use edit_file for a small change.`,
            skipped: true,
          };
        }
        let before = "";
        try { before = await sandbox.readFile(full); } catch { before = ""; }
        await sandbox.writeFile(full, content);
        getRunState(ctx).editedFiles.add(path);
        const d = diffStats(before, content);
        const validation = await autoValidateAfterEdit(sandbox, cwd, path, ctx);
        return {
          ok: true,
          path,
          kind: before ? "modified" : "created",
          additions: d.additions,
          deletions: d.deletions,
          before: capDiffText(before),
          after: capDiffText(content),
          ...(validation ? { validation } : {}),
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
      execute: async ({ command, timeout_sec }) => {
        if (isDevServerCommand(command)) return startDevServer(sandbox, cwd);
        return sandbox.exec(command, cwd, timeout_sec);
      },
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
      execute: async () => startDevServer(sandbox, cwd),
    }),
    get_preview_url: tool({
      description: "Get the public preview URL for the running dev server.",
      inputSchema: z.object({ port: z.number().default(5173) }),
      execute: async ({ port }) => sandbox.getPreviewLink(port),
    }),
  };
}
