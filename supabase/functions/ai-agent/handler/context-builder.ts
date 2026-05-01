// ═══════════════════════════════════════════════════════════════════════════
// HANDLER — fresh-turn context block builder
// ───────────────────────────────────────────────────────────────────────────
// Builds the iter-0 context block injected into the first user message:
//   • project state hint (empty? scratch? edit?)
//   • file tree (compact summary, grouped for large projects)
//   • persistent memory (last 20 entries from project_memory)
//   • recent error/fix history with recurring-error detection
// Returns null memory/error sections silently on DB failure (non-fatal).
// ═══════════════════════════════════════════════════════════════════════════

import type { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export type FreshContext = {
  contextBlock: string;
  isEmptyProject: boolean;
  fileCount: number;
  hasAppEntry: boolean;
  autoBackend?: boolean;
};

export async function buildFreshContext(
  supabase: ReturnType<typeof createClient>,
  projectId: string,
): Promise<FreshContext> {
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
  const isEmptyProject = !hasAppEntry;

  // ── Build compact structure summary (max ~200 paths shown). For large
  // projects we group by top-level dir and show counts so the model still
  // gets shape awareness without 1000-line tree dumps.
  const structureSummary = (() => {
    if (fileCount === 0) return "";
    const sorted = [...allPaths].sort();
    if (sorted.length <= 200) {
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
      for (const p of paths.slice(0, 16)) lines.push(`    ${p}`);
      if (paths.length > 16) lines.push(`    … +${paths.length - 16} more`);
    }
    return lines.join("\n");
  })();

  // ── Inline the contents of the most-important files so the agent
  // doesn't need to spend a tool turn calling read_file for them.
  // Always inline: App.tsx, main.tsx, any types.ts, plus everything
  // under /data/ and /hooks/. Cap each file at 6KB and the total
  // inline budget at 60KB so the prompt doesn't explode for huge apps.
  let inlineFilesSection = "";
  if (fileCount > 0) {
    const isImportant = (p: string): boolean => {
      const norm = p.replace(/^\//, "");
      if (
        norm === "src/App.tsx" || norm === "App.tsx" ||
        norm === "src/main.tsx" || norm === "main.tsx" ||
        norm === "src/index.css" ||
        norm.endsWith("/types.ts") || norm === "src/types.ts" || norm === "types.ts"
      ) return true;
      if (norm.startsWith("src/data/") || norm.startsWith("data/")) return true;
      if (norm.startsWith("src/hooks/") || norm.startsWith("hooks/")) return true;
      return false;
    };
    const importantPaths = allPaths.filter(isImportant).sort();
    if (importantPaths.length > 0) {
      try {
        const { data: rows } = await supabase
          .from("project_files")
          .select("path, content")
          .eq("project_id", projectId)
          .in("path", importantPaths);
        if (rows && rows.length > 0) {
          const PER_FILE_CAP = 6_000;
          const TOTAL_BUDGET = 60_000;
          let used = 0;
          const blocks: string[] = [];
          for (const r of rows as any[]) {
            if (used >= TOTAL_BUDGET) {
              blocks.push(`  … +${(rows as any[]).length - blocks.length} more important file(s) elided (budget exhausted)`);
              break;
            }
            const raw = String(r.content ?? "");
            const slice = raw.length > PER_FILE_CAP
              ? raw.slice(0, PER_FILE_CAP) + `\n… [truncated — full file is ${raw.length} chars]`
              : raw;
            blocks.push(`### ${r.path}\n\`\`\`\n${slice}\n\`\`\``);
            used += slice.length;
          }
          inlineFilesSection =
            "Inlined source for key files (App entry, types, /data/, /hooks/) — you DO NOT need to read_file these:\n\n" +
            blocks.join("\n\n");
        }
      } catch (_) { /* non-fatal */ }
    }
  }

  // ── Persistent memory (so the agent remembers prior decisions —
  // design tokens, user preferences, project purpose — without the
  // user having to repeat them).
  let memorySummary = "";
  // Detected from the same memory rows: did the user opt in to auto-backend
  // provisioning? Looked up by content match so any of these spellings works:
  //   auto_backend=true | auto_backend: true | auto backend on | autoBackend=true
  let autoBackend = false;
  try {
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
      memorySummary = "Persistent project memory (from previous sessions):\n" + lines.join("\n");
      // Auto-backend detection — any memory row whose category OR content
      // mentions auto_backend/auto-backend with a truthy value flips this on.
      const AUTO_BACKEND_RE = /\bauto[_\- ]?backend\b[\s:=]*(true|on|yes|1|enabled?)\b/i;
      autoBackend = mem.some(
        (m: any) =>
          AUTO_BACKEND_RE.test(String(m.content ?? "")) ||
          AUTO_BACKEND_RE.test(String(m.category ?? "")),
      );
    }
  } catch (_) { /* non-fatal */ }

  // ── Recent error/fix history so the agent learns from past failures
  // without the user having to remind it. Detect "recurring" errors (same
  // error message ≥3 times) so the agent can flag fragile code paths.
  let errorHistorySummary = "";
  try {
    const { data: errs } = await supabase
      .from("project_error_history")
      .select("file_path, error_message, fix_kind, fix_summary, created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(20);
    if (errs && errs.length > 0) {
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
    inlineFilesSection,
    memorySummary,
    errorHistorySummary,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { contextBlock, isEmptyProject, fileCount, hasAppEntry, autoBackend };
}
