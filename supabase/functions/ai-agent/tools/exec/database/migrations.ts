// ═══════════════════════════════════════════════════════════════════════════
// DATABASE EXEC — migrations (write SQL files into supabase/migrations/)
// ═══════════════════════════════════════════════════════════════════════════

import type { ToolContext } from "../../../types.ts";

export type ToolHandler = (
  args: any,
  ctx: ToolContext,
  callId: string,
) => Promise<{ result: any; askUser?: boolean }>;

export const exec_db_migration: ToolHandler = async (args, ctx, _callId) => {
  if (typeof args.name !== "string" || typeof args.sql !== "string") {
    return { result: { error: "name and sql required" } };
  }
  if (!/^[a-z0-9_]+$/i.test(args.name)) {
    return { result: { error: "name must be snake_case alphanumeric" } };
  }
  const ts = new Date().toISOString().replace(/[-:T.]/g, "").slice(0, 14);
  const path = `/supabase/migrations/${ts}_${args.name}.sql`;
  const header = args.description ? `-- ${args.description}\n\n` : "";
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
