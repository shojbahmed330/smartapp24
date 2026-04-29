// ═══════════════════════════════════════════════════════════════════════════
// TOOL EXECUTORS — Edge Functions (5 handlers)
// ───────────────────────────────────────────────────────────────────────────
// Handlers for tools defined in ../schemas/edge-functions.ts. Dispatched by
// ./index.ts → execTool(name, args, ctx, callId).
// ═══════════════════════════════════════════════════════════════════════════

import type { ToolContext } from "../../types.ts";

export type ToolHandler = (
  args: any,
  ctx: ToolContext,
  callId: string,
) => Promise<{ result: any; askUser?: boolean }>;

export const exec_deploy_edge_function: ToolHandler = async (args, ctx, callId) => {
if (typeof args.name !== "string" || typeof args.code !== "string") {
  return { result: { error: "name and code required" } };
}
if (!/^[a-z0-9-]+$/.test(args.name)) {
  return { result: { error: "name must be kebab-case (a-z, 0-9, -)" } };
}
const path = `/supabase/functions/${args.name}/index.ts`;
const { data: existing } = await ctx.supabase
  .from("project_files")
  .select("id")
  .eq("project_id", ctx.projectId)
  .eq("path", path)
  .maybeSingle();
const action = existing ? "updated" : "created";
const { error } = await ctx.supabase.from("project_files").upsert(
  {
    project_id: ctx.projectId,
    user_id: ctx.userId,
    path,
    content: args.code,
    updated_at: new Date().toISOString(),
  },
  { onConflict: "project_id,path" },
);
if (error) return { result: { error: error.message } };
ctx.filesChanged.push({ path, action });
// Also patch supabase/config.toml if verify_jwt explicitly false.
let configNote = "";
if (args.verify_jwt === false) {
  const { data: cfgRow } = await ctx.supabase
    .from("project_files")
    .select("content")
    .eq("project_id", ctx.projectId)
    .eq("path", "/supabase/config.toml")
    .maybeSingle();
  const block = `\n[functions.${args.name}]\nverify_jwt = false\n`;
  const newCfg = (cfgRow?.content as string ?? "") + block;
  await ctx.supabase.from("project_files").upsert(
    {
      project_id: ctx.projectId,
      user_id: ctx.userId,
      path: "/supabase/config.toml",
      content: newCfg,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "project_id,path" },
  );
  ctx.filesChanged.push({ path: "/supabase/config.toml", action: "updated" });
  configNote = " config.toml updated (verify_jwt=false).";
}
return {
  result: {
    success: true,
    path,
    action,
    note: `Edge function ${action}. The build pipeline will deploy it.${configNote}`,
  },
};
      }

      // ── Phase 2 tools ─────────────────────────────────────────────────
};

export const exec_list_edge_functions: ToolHandler = async (args, ctx, callId) => {
const { data, error } = await ctx.supabase
  .from("project_files")
  .select("path, updated_at")
  .eq("project_id", ctx.projectId)
  .like("path", "/supabase/functions/%/index.ts");
if (error) return { result: { error: error.message } };
const fns = (data ?? []).map((row: any) => {
  const m = String(row.path).match(/\/supabase\/functions\/([^/]+)\/index\.ts$/);
  return { name: m?.[1] ?? row.path, path: row.path, updated_at: row.updated_at };
});
return { result: { count: fns.length, functions: fns } };
};

export const exec_invoke_edge_function: ToolHandler = async (args, ctx, callId) => {
if (typeof args.name !== "string") return { result: { error: "name required" } };
const fnName = args.name.replace(/[^a-z0-9-]/gi, "");
if (!fnName) return { result: { error: "invalid function name" } };
const method = (typeof args.method === "string" ? args.method : "POST").toUpperCase();
if (!["GET", "POST", "PUT", "DELETE", "PATCH"].includes(method)) {
  return { result: { error: "method must be GET/POST/PUT/DELETE/PATCH" } };
}
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
let url = `${SUPABASE_URL}/functions/v1/${fnName}`;
if (args.query && typeof args.query === "object") {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(args.query)) qs.set(k, String(v));
  const s = qs.toString();
  if (s) url += `?${s}`;
}
const ctrl = new AbortController();
const timer = setTimeout(() => ctrl.abort(), 15_000);
try {
  const r = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ctx.userJwt || ANON}`,
      apikey: ANON,
    },
    body: method === "GET" ? undefined : JSON.stringify(args.body ?? {}),
    signal: ctrl.signal,
  });
  const text = await r.text();
  let parsed: any = text;
  try { parsed = JSON.parse(text); } catch { /* keep raw */ }
  return {
    result: {
      status: r.status,
      ok: r.ok,
      body: typeof parsed === "string" ? parsed.slice(0, 4000) : parsed,
    },
  };
} catch (e: any) {
  return { result: { error: e?.name === "AbortError" ? "timeout (15s)" : (e?.message ?? String(e)) } };
} finally {
  clearTimeout(timer);
}
};

export const exec_read_edge_function_logs: ToolHandler = async (args, ctx, callId) => {
if (typeof args.function_name !== "string") {
  return { result: { error: "function_name required" } };
}
const fnName = args.function_name.replace(/[^a-z0-9-]/gi, "");
const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 100);
// Strategy: try Supabase Management API (real Edge Function logs) via the
// user's linked OAuth token. If that fails (no link), fall back to the
// local edge_function_logs table if it exists.
try {
  const { data: link } = await ctx.supabase
    .from("project_supabase_links")
    .select("supabase_project_ref")
    .eq("project_id", ctx.projectId)
    .maybeSingle();
  if (link?.supabase_project_ref) {
    try {
      const { getValidAccessToken, SBOAUTH_API_BASE } = await import("../_shared/sboauth.ts");
      const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
      const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.45.0");
      const admin = createClient(SUPABASE_URL, SERVICE);
      const accessToken = await getValidAccessToken(admin, ctx.userId);
      // Logflare query via Management API analytics endpoint.
      const sql = `select id, timestamp, event_message, metadata from function_logs where event_message is not null order by timestamp desc limit ${limit}`;
      const r = await fetch(
        `${SBOAUTH_API_BASE}/projects/${link.supabase_project_ref}/analytics/endpoints/logs.all?sql=${encodeURIComponent(sql)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (r.ok) {
        const json: any = await r.json().catch(() => ({}));
        const allRows = Array.isArray(json?.result) ? json.result : [];
        // Filter client-side by function name (function_id metadata).
        const filtered = allRows.filter((row: any) => {
          const meta = Array.isArray(row?.metadata) ? row.metadata[0] : row?.metadata;
          return !fnName || (meta?.function_id || meta?.execution_id || row?.event_message || "").toString().includes(fnName);
        }).slice(0, limit);
        return {
          result: {
            function: fnName,
            source: "supabase_management_api",
            count: filtered.length,
            logs: filtered.map((row: any) => ({
              timestamp: row.timestamp,
              message: row.event_message,
            })),
          },
        };
      }
    } catch (_e) { /* fall through to local table */ }
  }
  // Fallback: local edge_function_logs table.
  const { data, error } = await ctx.supabase
    .from("edge_function_logs" as any)
    .select("level, message, timestamp")
    .eq("function_name", fnName)
    .order("timestamp", { ascending: false })
    .limit(limit);
  if (error) {
    return {
      result: {
        note: "No live logs available. Link Supabase via the connect button, or check the dashboard manually.",
        function: fnName,
        source: "none",
      },
    };
  }
  return {
    result: {
      function: fnName,
      source: "local_cache",
      count: (data ?? []).length,
      logs: data ?? [],
    },
  };
} catch (e: any) {
  return { result: { error: `logs error: ${e?.message ?? e}` } };
}
      }

      // ── Phase 6: Backend awareness — secret & function ops ────────────
};

export const exec_add_dependency: ToolHandler = async (args, ctx, callId) => {
if (typeof args.name !== "string" || args.name.length === 0) {
  return { result: { error: "name required" } };
}
const forbidden = ["next", "react-router", "react-router-dom", "react-native", "axios"];
if (forbidden.some((f) => args.name === f || args.name.startsWith(f + "/"))) {
  return { result: { error: `Forbidden package: ${args.name}` } };
}
const version = typeof args.version === "string" && args.version.length > 0
  ? args.version
  : "latest";
const dev = args.dev === true;
const { data: pkgRow } = await ctx.supabase
  .from("project_files")
  .select("content")
  .eq("project_id", ctx.projectId)
  .eq("path", "/package.json")
  .maybeSingle();
let pkg: any;
if (pkgRow) {
  try {
    pkg = JSON.parse(pkgRow.content as string);
  } catch {
    return { result: { error: "package.json is not valid JSON" } };
  }
} else {
  pkg = { name: "app", version: "0.0.0", dependencies: {}, devDependencies: {} };
}
const bucket = dev ? "devDependencies" : "dependencies";
pkg[bucket] = pkg[bucket] || {};
pkg[bucket][args.name] = version.startsWith("^") || version.startsWith("~") || version === "latest"
  ? version
  : `^${version}`;
const newContent = JSON.stringify(pkg, null, 2) + "\n";
const { error } = await ctx.supabase.from("project_files").upsert(
  {
    project_id: ctx.projectId,
    user_id: ctx.userId,
    path: "/package.json",
    content: newContent,
    updated_at: new Date().toISOString(),
  },
  { onConflict: "project_id,path" },
);
if (error) return { result: { error: error.message } };
ctx.filesChanged.push({ path: "/package.json", action: "updated" });
return { result: { success: true, package: args.name, version, bucket } };
};

export const EDGE_FUNCTIONS_EXEC: Record<string, ToolHandler> = {
  deploy_edge_function: exec_deploy_edge_function,
  list_edge_functions: exec_list_edge_functions,
  invoke_edge_function: exec_invoke_edge_function,
  read_edge_function_logs: exec_read_edge_function_logs,
  add_dependency: exec_add_dependency,
};
