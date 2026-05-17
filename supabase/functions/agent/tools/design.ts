// Design reference tool — fetches the user's approved mobile HTML prototype
// from `design_references`. Stored separately from chat history so the HTML
// (~6–10k tokens) is NOT carried in every turn's context. Agent calls this
// once at the start of an initial build, and again later only if it needs
// to re-check the visual reference.
import { tool } from "npm:ai@5.0.26";
import { z } from "npm:zod@3.23.8";
import type { DaytonaSandbox } from "../../_shared/daytona.ts";
import type { ToolCtx } from "../shared.ts";

export function makeDesignTools(_sandbox: DaytonaSandbox, ctx: ToolCtx, _cwd: string) {
  return {
    get_design_reference: tool({
      description:
        "Fetch the user-approved mobile HTML prototype for THIS project. " +
        "Call this ONCE at the start when the user has attached a design reference " +
        "(the user's first build prompt will mention '[Design reference attached]'). " +
        "Use the returned HTML to match layout, colors, typography, spacing, component " +
        "structure, and overall feel as closely as possible when writing React + Tailwind code. " +
        "Re-call later only if the user explicitly references the original design and you need " +
        "to re-check it. Returns { ok, prompt, html, model } or { ok: false } if no reference saved.",
      inputSchema: z.object({}).optional(),
      execute: async () => {
        const { data, error } = await ctx.supabase
          .from("design_references")
          .select("prompt, html, model, created_at")
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId)
          .maybeSingle();
        if (error) return { ok: false, error: error.message };
        if (!data) return { ok: false, reason: "no design reference saved for this project" };
        return {
          ok: true,
          prompt: data.prompt,
          html: data.html,
          model: data.model,
          created_at: data.created_at,
          html_size_chars: data.html?.length ?? 0,
        };
      },
    }),
  };
}
