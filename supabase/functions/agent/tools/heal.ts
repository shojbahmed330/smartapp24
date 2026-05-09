// Auto-extracted from agent/index.ts during the modularization refactor.
// Each tool returns a partial tool map; tools/index.ts merges them.
import { tool } from "npm:ai@5.0.26";
import { z } from "npm:zod@3.23.8";
import type { DaytonaSandbox } from "../../_shared/daytona.ts";
import type { ToolCtx } from "../shared.ts";
import { computeDepImpact } from "../../_shared/depGraph.ts";

export function makeHealTools(sandbox: DaytonaSandbox, ctx: ToolCtx, cwd: string) {
  return {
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
  };
}
