// Pre-flight Supabase schema check.
// Before generating any code we ask a small LLM step whether the user's request
// requires NEW tables/columns/policies. If yes, we run the guarded SQL via
// supabase-run-sql and refresh the schema cache so code-gen sees the new shape.
//
// Extracted from index.ts (handleGenerateStream) so the inner stream stays
// focused on file-by-file generation.
import { MODEL } from "./config.ts";
import { callGateway } from "./gateway.ts";
import {
  buildSupabaseContext,
  extractSqlBlocks,
  autoRunSqlBlocks,
} from "./supabaseContext.ts";

export interface PreflightResult {
  /** updated supabase context (may include freshly added tables) */
  supabaseCtx: string;
  /** markdown report appended to the final summary */
  sqlReport: string;
}

/**
 * Decide if the user's request needs new schema, run guarded SQL, refresh the
 * SUPABASE CONTEXT block. Status messages are streamed via `send`.
 *
 * Silent on failure — we never want a flaky pre-flight to abort code-gen.
 */
export async function runPreflightSql(opts: {
  apiKey: string;
  userMessage: string;
  supabaseCtx: string;
  projectId: string | null;
  authHeader: string | null;
  send: (event: any) => void;
}): Promise<PreflightResult> {
  const { apiKey, userMessage, projectId, authHeader, send } = opts;
  let supabaseCtx = opts.supabaseCtx;
  let sqlReport = "";

  if (!projectId || !authHeader || !supabaseCtx.includes("CONNECTED")) {
    return { supabaseCtx, sqlReport };
  }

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
          send({
            type: "status",
            message: `🛠️ Running ${blocks.length} SQL block${blocks.length === 1 ? "" : "s"} on your Supabase…`,
          });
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

  return { supabaseCtx, sqlReport };
}
