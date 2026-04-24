// Per-request Supabase context helpers for ai-chat.
// Extracted from index.ts so all "talk to the user's linked Supabase project"
// code lives in one focused file.
//
// Exports:
//   - buildSupabaseContext     : SUPABASE CONTEXT block (connected/empty/error)
//   - buildErrorHistoryContext : RECENT ERROR MEMORY block from auto-heal log
//   - extractSqlBlocks         : pull ```sql fences from AI text
//   - autoRunSqlBlocks         : POST those SQL blocks to supabase-run-sql

// Build a per-request SUPABASE CONTEXT block describing the user's linked project (if any).
export async function buildSupabaseContext(
  projectId: string | null,
  authHeader: string | null,
): Promise<string> {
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
export async function buildErrorHistoryContext(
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

export function extractSqlBlocks(text: string): string[] {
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
export async function autoRunSqlBlocks(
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
