// ═══════════════════════════════════════════════════════════════════════════
// TOOL EXECUTORS — File Ops (5 handlers)
// ───────────────────────────────────────────────────────────────────────────
// Each exported handler implements one tool's runtime behaviour. Schemas
// (the JSON contract the LLM sees) live in ../../tools/schemas/file-ops.ts.
// The dispatcher in ./index.ts maps tool names to these handlers.
// ═══════════════════════════════════════════════════════════════════════════

import type { ToolContext } from "../../types.ts";
import { normalizePath } from "../../validation/parsers.ts";

export type ToolHandler = (
  args: any,
  ctx: ToolContext,
  callId: string,
) => Promise<{ result: any; askUser?: boolean }>;

export const exec_read_file: ToolHandler = async (args, ctx, callId) => {
if (typeof args.path !== "string") return { result: { error: "path must be a string" } };
const requestedPath = args.path;
const path = normalizePath(requestedPath);
const cached = ctx.readCache.get(path);
if (cached) {
  cached.reads++;
  // 2nd read → soft warning. 3rd+ read → hard block (return cached, no DB hit).
  if (cached.reads >= 3) {
    return {
      result: {
        ...cached.result,
        _warning:
          `You have read this file ${cached.reads} times this turn. Content is unchanged since your first read. STOP re-reading — use the content you already have and proceed with edits.`,
      },
    };
  }
  return {
    result: {
      ...cached.result,
      _note: "Cached from earlier read this turn (no changes since). Avoid re-reading.",
    },
  };
}
const pathVariants = [...new Set([requestedPath, path, path.replace(/^\//, "")])];
const { data, error } = await ctx.supabase
  .from("project_files")
  .select("path, content")
  .eq("project_id", ctx.projectId)
  .in("path", pathVariants)
  .limit(1);
if (error) return { result: { error: error.message } };
const rows = (data ?? []) as { path: string; content: string }[];
const row = rows[0] ?? null;
if (!row) {
  const basename = path.split("/").pop() || path;
  const { data: allPaths } = await ctx.supabase
    .from("project_files")
    .select("path")
    .eq("project_id", ctx.projectId);
  const candidates = ((allPaths ?? []) as { path: string }[])
    .map((r) => r.path)
    .filter((p) => p.endsWith(path) || p.endsWith(`/${basename}`))
    .slice(0, 8);
  const result = {
    error: `File not found: ${requestedPath}`,
    requested_path: requestedPath,
    candidates,
    hint: candidates.length > 0
      ? `Use the exact existing path: ${candidates[0]}`
      : "Call list_files or grep_files once to discover the correct path; do not keep retrying this same missing path.",
  };
  ctx.readCache.set(path, { result, reads: 1 });
  return { result };
}
const result = { path: row.path, content: row.content };
ctx.readCache.set(path, { result, reads: 1 });
return { result };
};

export const exec_write_file: ToolHandler = async (args, ctx, callId) => {
if (typeof args.path !== "string" || typeof args.content !== "string") {
  return { result: { error: "path and content must be strings" } };
}
const { data: existing } = await ctx.supabase
  .from("project_files")
  .select("id")
  .eq("project_id", ctx.projectId)
  .eq("path", args.path)
  .maybeSingle();
const action = existing ? "updated" : "created";
const { error } = await ctx.supabase.from("project_files").upsert(
  {
    project_id: ctx.projectId,
    user_id: ctx.userId,
    path: args.path,
    content: args.content,
    updated_at: new Date().toISOString(),
  },
  { onConflict: "project_id,path" },
);
if (error) return { result: { error: error.message } };
ctx.filesChanged.push({ path: args.path, action });
// Refresh read cache so subsequent reads see new content (and reset counter).
ctx.readCache.set(normalizePath(args.path), { result: { path: args.path, content: args.content }, reads: 0 });
return {
  result: { success: true, path: args.path, action, bytes: args.content.length },
};
};

export const exec_bulk_write_files: ToolHandler = async (args, ctx, callId) => {
const files = Array.isArray(args.files) ? args.files.slice(0, 12) : [];
if (files.length === 0) return { result: { error: "files must be a non-empty array" } };

const valid = files.filter((f: any) => typeof f?.path === "string" && typeof f?.content === "string");
if (valid.length !== files.length) return { result: { error: "every file needs string path and content" } };

const paths = valid.map((f: any) => f.path);
const { data: existing, error: readErr } = await ctx.supabase
  .from("project_files")
  .select("path")
  .eq("project_id", ctx.projectId)
  .in("path", paths);
if (readErr) return { result: { error: readErr.message } };

const existingPaths = new Set(((existing ?? []) as { path: string }[]).map((r) => r.path));
const now = new Date().toISOString();
const rows = valid.map((f: any) => ({ project_id: ctx.projectId, user_id: ctx.userId, path: f.path, content: f.content, updated_at: now }));
const { error } = await ctx.supabase.from("project_files").upsert(rows, { onConflict: "project_id,path" });
if (error) return { result: { error: error.message } };

const changed = valid.map((f: any) => ({ path: f.path, action: existingPaths.has(f.path) ? "updated" : "created", bytes: f.content.length }));
for (const c of changed) ctx.filesChanged.push({ path: c.path, action: c.action as "created" | "updated" });
for (const f of valid) ctx.readCache.set(normalizePath(f.path), { result: { path: f.path, content: f.content }, reads: 0 });
return { result: { success: true, files: changed, count: changed.length } };
};

export const exec_edit_file: ToolHandler = async (args, ctx, callId) => {
if (
  typeof args.path !== "string" ||
  typeof args.search !== "string" ||
  typeof args.replace !== "string"
) {
  return { result: { error: "path, search, replace must be strings" } };
}
if (args.search.length === 0) {
  return { result: { error: "search must not be empty" } };
}
const { data: row, error: readErr } = await ctx.supabase
  .from("project_files")
  .select("content")
  .eq("project_id", ctx.projectId)
  .eq("path", args.path)
  .maybeSingle();
if (readErr) return { result: { error: readErr.message } };
if (!row) return { result: { error: `File not found: ${args.path}` } };
const original = row.content as string;
const idx = original.indexOf(args.search);
if (idx === -1) {
  return { result: { error: "search text not found in file — read_file and retry with exact context" } };
}
if (original.indexOf(args.search, idx + 1) !== -1) {
  return { result: { error: "search text appears multiple times — add more surrounding context to make it unique" } };
}
const updated = original.slice(0, idx) + args.replace + original.slice(idx + args.search.length);
const { error: writeErr } = await ctx.supabase.from("project_files").upsert(
  {
    project_id: ctx.projectId,
    user_id: ctx.userId,
    path: args.path,
    content: updated,
    updated_at: new Date().toISOString(),
  },
  { onConflict: "project_id,path" },
);
if (writeErr) return { result: { error: writeErr.message } };
ctx.filesChanged.push({ path: args.path, action: "updated" });
ctx.readCache.set(normalizePath(args.path), { result: { path: args.path, content: updated }, reads: 0 });
return {
  result: {
    success: true,
    path: args.path,
    action: "updated",
    bytes_delta: args.replace.length - args.search.length,
  },
};
};

export const exec_delete_file: ToolHandler = async (args, ctx, callId) => {
if (typeof args.path !== "string") return { result: { error: "path required" } };
const { error } = await ctx.supabase
  .from("project_files")
  .delete()
  .eq("project_id", ctx.projectId)
  .eq("path", args.path);
if (error) return { result: { error: error.message } };
ctx.filesChanged.push({ path: args.path, action: "updated" });
ctx.readCache.delete(normalizePath(args.path));
return { result: { success: true, path: args.path, deleted: true } };
};

export const FILE_OPS_EXEC: Record<string, ToolHandler> = {
  read_file: exec_read_file,
  write_file: exec_write_file,
  bulk_write_files: exec_bulk_write_files,
  edit_file: exec_edit_file,
  delete_file: exec_delete_file,
};
