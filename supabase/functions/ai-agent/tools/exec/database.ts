// ═══════════════════════════════════════════════════════════════════════════
// TOOL EXECUTORS — Database (5 handlers)
// ───────────────────────────────────────────────────────────────────────────
// Each exported handler implements one tool's runtime behaviour. Schemas
// (the JSON contract the LLM sees) live in ../../tools/schemas/database.ts.
// The dispatcher in ./index.ts maps tool names to these handlers.
// ═══════════════════════════════════════════════════════════════════════════

import type { ToolContext } from "../../types.ts";

export type ToolHandler = (
  args: any,
  ctx: ToolContext,
  callId: string,
) => Promise<{ result: any; askUser?: boolean }>;

export const exec_db_migration: ToolHandler = async (args, ctx, callId) => {
if (typeof args.name !== "string" || typeof args.sql !== "string") {
  return { result: { error: "name and sql required" } };
}
if (!/^[a-z0-9_]+$/i.test(args.name)) {
  return { result: { error: "name must be snake_case alphanumeric" } };
}
const ts = new Date().toISOString().replace(/[-:T.]/g, "").slice(0, 14);
const path = `/supabase/migrations/${ts}_${args.name}.sql`;
const header = args.description
  ? `-- ${args.description}\n\n`
  : "";
const { error } = await ctx.supabase.from("project_files").upsert(
  {
    project_id: ctx.projectId,
    user_id: ctx.userId,
    path,
    content: header + args.sql + "\n",
    updated_at: new Date().toISOString(),
  },
  { onConflict: "project_id,path" },
);
if (error) return { result: { error: error.message } };
ctx.filesChanged.push({ path, action: "created" });
return {
  result: {
    success: true,
    path,
    note: "Migration saved. The build pipeline will apply it on next deploy.",
  },
};
};

export const exec_list_tables: ToolHandler = async (args, ctx, callId) => {
const includeColumns = args.include_columns !== false;
const { data: link, error: linkErr } = await ctx.supabase
  .from("project_supabase_links")
  .select("schema_cache, schema_cached_at, supabase_project_ref")
  .eq("project_id", ctx.projectId)
  .maybeSingle();
if (linkErr) return { result: { error: linkErr.message } };
if (!link) {
  return {
    result: {
      error: "No Supabase project linked. Ask the user to connect Supabase first (Cloud is auto-linked).",
    },
  };
}
const cache: any = link.schema_cache || {};
const tables = Array.isArray(cache.tables) ? cache.tables : [];
const out = tables.map((t: any) => ({
  name: t.name,
  schema: t.schema || "public",
  rls_enabled: !!t.rls_enabled,
  row_count: t.live_rows_estimate ?? t.row_count ?? null,
  ...(includeColumns
    ? {
        columns: (t.columns || []).map((c: any) => ({
          name: c.name,
          type: c.data_type || c.format,
          nullable: c.is_nullable !== false,
          default: c.default_value ?? null,
        })),
      }
    : {}),
}));
return {
  result: {
    project_ref: link.supabase_project_ref,
    cached_at: link.schema_cached_at,
    count: out.length,
    tables: out,
    note: out.length === 0 ? "Schema cache empty. Run a migration or call introspect_schema for live data." : undefined,
  },
};
};

export const exec_introspect_schema: ToolHandler = async (args, ctx, callId) => {
const target = String(args.target || "");
const tableFilter = typeof args.table_name === "string" ? args.table_name.replace(/[^a-z0-9_]/gi, "") : "";
const queries: Record<string, string> = {
  tables: `SELECT table_name, table_type FROM information_schema.tables WHERE table_schema='public' ${tableFilter ? `AND table_name='${tableFilter}'` : ""} ORDER BY table_name`,
  columns: `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' ${tableFilter ? `AND table_name='${tableFilter}'` : ""} ORDER BY table_name, ordinal_position`,
  policies: `SELECT schemaname, tablename, policyname, cmd, roles, qual, with_check FROM pg_policies WHERE schemaname='public' ${tableFilter ? `AND tablename='${tableFilter}'` : ""} ORDER BY tablename, policyname`,
  indexes: `SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' ${tableFilter ? `AND tablename='${tableFilter}'` : ""} ORDER BY tablename, indexname`,
  foreign_keys: `SELECT tc.table_name, kcu.column_name, ccu.table_name AS foreign_table, ccu.column_name AS foreign_column FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON tc.constraint_name=kcu.constraint_name JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name=tc.constraint_name WHERE tc.constraint_type='FOREIGN KEY' AND tc.table_schema='public' ${tableFilter ? `AND tc.table_name='${tableFilter}'` : ""}`,
  triggers: `SELECT trigger_name, event_manipulation, event_object_table, action_timing FROM information_schema.triggers WHERE trigger_schema='public' ${tableFilter ? `AND event_object_table='${tableFilter}'` : ""} ORDER BY event_object_table, trigger_name`,
  functions: `SELECT routine_name, data_type AS return_type, security_type FROM information_schema.routines WHERE routine_schema='public' AND routine_type='FUNCTION' ORDER BY routine_name`,
};
const sql = queries[target];
if (!sql) return { result: { error: `Unknown target: ${target}` } };
try {
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
  const r = await fetch(`${SUPABASE_URL}/functions/v1/supabase-run-sql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ctx.userJwt || ANON}`,
      apikey: ANON,
    },
    body: JSON.stringify({ project_id: ctx.projectId, sql: sql + " LIMIT 500" }),
  });
  const json: any = await r.json().catch(() => ({}));
  if (!json?.ok) {
    return { result: { error: json?.error || json?.reason || "introspection failed", target } };
  }
  // Management API returns array of rows directly.
  const rows = Array.isArray(json.result) ? json.result : (json.result?.rows ?? []);
  return { result: { target, count: rows.length, rows } };
} catch (e: any) {
  return { result: { error: `introspect failed: ${e?.message ?? e}` } };
}
};

export const exec_read_query: ToolHandler = async (args, ctx, callId) => {
const sqlRaw = typeof args.sql === "string" ? args.sql.trim() : "";
if (!sqlRaw) return { result: { error: "sql required" } };
// Strip trailing semicolon for inspection.
const probe = sqlRaw.replace(/;+\s*$/, "").trim();
// Enforce single SELECT (no semicolons in middle, no DDL/DML keywords at start).
if (/;/.test(probe)) {
  return { result: { error: "Only a single statement is allowed (no inner semicolons)." } };
}
if (!/^\s*(SELECT|WITH)\b/i.test(probe)) {
  return { result: { error: "read_query is SELECT-only. Use db_migration for schema changes." } };
}
// Block any write keywords just in case.
if (/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|COPY)\b/i.test(probe)) {
  return { result: { error: "Write/DDL keywords not allowed in read_query." } };
}
const limit = Math.min(Math.max(Number(args.limit) || 100, 1), 1000);
const finalSql = /\bLIMIT\s+\d+\s*$/i.test(probe) ? probe : `${probe} LIMIT ${limit}`;
try {
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
  const r = await fetch(`${SUPABASE_URL}/functions/v1/supabase-run-sql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ctx.userJwt || ANON}`,
      apikey: ANON,
    },
    body: JSON.stringify({ project_id: ctx.projectId, sql: finalSql }),
  });
  const json: any = await r.json().catch(() => ({}));
  if (!json?.ok) {
    return { result: { error: json?.error || json?.reason || "query failed" } };
  }
  const rows = Array.isArray(json.result) ? json.result : (json.result?.rows ?? []);
  return { result: { count: rows.length, rows: rows.slice(0, limit) } };
} catch (e: any) {
  return { result: { error: `query failed: ${e?.message ?? e}` } };
}
};

export const exec_suggest_rls_policy: ToolHandler = async (args, ctx, callId) => {
const tableRaw = typeof args.table_name === "string" ? args.table_name.trim() : "";
const table = tableRaw.replace(/[^a-z0-9_]/gi, "");
if (!table) return { result: { error: "table_name required" } };
const userCol = (typeof args.user_id_column === "string" ? args.user_id_column : "user_id").replace(/[^a-z0-9_]/gi, "") || "user_id";
const pattern = String(args.pattern || "");
const enableRls = `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`;
let policies = "";
let notes = "";
switch (pattern) {
  case "user_owned":
    policies = [
      `CREATE POLICY "Users view own ${table}" ON public.${table} FOR SELECT USING (auth.uid() = ${userCol});`,
      `CREATE POLICY "Users insert own ${table}" ON public.${table} FOR INSERT WITH CHECK (auth.uid() = ${userCol});`,
      `CREATE POLICY "Users update own ${table}" ON public.${table} FOR UPDATE USING (auth.uid() = ${userCol});`,
      `CREATE POLICY "Users delete own ${table}" ON public.${table} FOR DELETE USING (auth.uid() = ${userCol});`,
    ].join("\n");
    notes = `Each user only sees/edits rows where ${userCol} = their auth.uid().`;
    break;
  case "user_owned_admin_override":
    policies = [
      `CREATE POLICY "Users view own ${table}" ON public.${table} FOR SELECT USING (auth.uid() = ${userCol} OR has_role(auth.uid(), 'admin'));`,
      `CREATE POLICY "Users insert own ${table}" ON public.${table} FOR INSERT WITH CHECK (auth.uid() = ${userCol});`,
      `CREATE POLICY "Users update own ${table}" ON public.${table} FOR UPDATE USING (auth.uid() = ${userCol} OR has_role(auth.uid(), 'admin'));`,
      `CREATE POLICY "Admins manage ${table}" ON public.${table} FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));`,
    ].join("\n");
    notes = `Users see only their own rows; admins (via has_role) see/edit everything. Requires the existing has_role(uuid, app_role) security-definer function.`;
    break;
  case "public_read_admin_write":
    policies = [
      `CREATE POLICY "Anyone reads ${table}" ON public.${table} FOR SELECT USING (true);`,
      `CREATE POLICY "Admins manage ${table}" ON public.${table} FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));`,
    ].join("\n");
    notes = `Anyone (including unauthenticated) can read; only admins can insert/update/delete.`;
    break;
  case "admin_only":
    policies = `CREATE POLICY "Admins only ${table}" ON public.${table} FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));`;
    notes = `Only admins can read/write. No public access at all.`;
    break;
  case "authenticated_read":
    policies = [
      `CREATE POLICY "Authenticated read ${table}" ON public.${table} FOR SELECT TO authenticated USING (true);`,
      `CREATE POLICY "Admins write ${table}" ON public.${table} FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));`,
    ].join("\n");
    notes = `Any logged-in user reads; only admins write.`;
    break;
  default:
    return { result: { error: `Unknown pattern: ${pattern}` } };
}
const sql = `${enableRls}\n\n${policies}\n`;
return {
  result: {
    table,
    pattern,
    sql,
    notes,
    next_step: `Pass this SQL into db_migration with name like 'add_rls_${table}'.`,
  },
};
};

export const DATABASE_EXEC: Record<string, ToolHandler> = {
  db_migration: exec_db_migration,
  list_tables: exec_list_tables,
  introspect_schema: exec_introspect_schema,
  read_query: exec_read_query,
  suggest_rls_policy: exec_suggest_rls_policy,
};
