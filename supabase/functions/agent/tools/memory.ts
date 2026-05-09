// Auto-extracted from agent/index.ts during the modularization refactor.
// Each tool returns a partial tool map; tools/index.ts merges them.
import { tool } from "npm:ai@5.0.26";
import { z } from "npm:zod@3.23.8";
import type { DaytonaSandbox } from "../../_shared/daytona.ts";
import type { ToolCtx } from "../shared.ts";

export function makeMemoryTools(sandbox: DaytonaSandbox, ctx: ToolCtx, cwd: string) {
  return {
    recall: tool({
      description:
        "Load all saved memories for THIS project (user preferences, design decisions, business rules). " +
        "Call at the start of every turn before planning. Returns array of { category, content, updated_at }.",
      inputSchema: z.object({}).optional(),
      execute: async () => {
        const { data, error } = await ctx.supabase
          .from("project_memory")
          .select("category, content, weight, updated_at")
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId)
          .order("weight", { ascending: false })
          .order("updated_at", { ascending: false })
          .limit(50);
        if (error) return { ok: false, error: error.message, memories: [] };
        return { ok: true, memories: data ?? [] };
      },
    }),
    remember: tool({
      description:
        "Save a DURABLE fact about this project so future turns/rebuilds remember it. " +
        "Use for: stated user preferences ('always serif'), design decisions ('primary = #FF3366'), business rules ('discount=15%'), " +
        "things the user corrected you on, hard constraints ('never use Tailwind purple'). " +
        "DO NOT save: file paths, what you just did, session-only notes. " +
        "Keep content ONE specific line. Skip if a similar memory already exists (call recall first).",
      inputSchema: z.object({
        content: z.string().min(3).max(500),
        category: z.enum(["preference", "design", "feature", "constraint", "lesson", "bug"]).default("preference"),
        weight: z.number().int().min(1).max(10).default(1).describe("Higher = more important. Corrections = 5+, lessons from bugs = 3+."),
      }),
      execute: async ({ content, category, weight }) => {
        // Dedupe: skip if exact same content already exists
        const { data: existing } = await ctx.supabase
          .from("project_memory")
          .select("id")
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId)
          .eq("content", content)
          .maybeSingle();
        if (existing) return { ok: true, deduped: true };
        const { error } = await ctx.supabase.from("project_memory").insert({
          project_id: ctx.projectId,
          user_id: ctx.userId,
          content,
          category,
          weight: weight ?? 1,
          source: "agent",
        });
        if (error) return { ok: false, error: error.message };
        return { ok: true, saved: { content, category, weight } };
      },
    }),
    record_lesson: tool({
      description:
        "Project Knowledge Base — save a one-line LESSON after fixing a non-trivial bug, build error or runtime crash so future turns avoid the same mistake. " +
        "Use AFTER heal/build_app finally goes ok:true following ≥2 failed iterations on the same root cause. " +
        "Format: 'When X, do Y because Z' or 'Avoid X — causes Y. Use Y instead.' One specific actionable rule. " +
        "DO NOT use for: trivial typos, one-shot fixes, things already in the system prompt. " +
        "Lessons are auto-injected into every future turn for this project.",
      inputSchema: z.object({
        lesson: z.string().min(10).max(400).describe("One-line actionable rule. Specific to this project's stack/patterns."),
        kind: z.enum(["bug", "lesson"]).default("lesson"),
        weight: z.number().int().min(1).max(10).default(3),
      }),
      execute: async ({ lesson, kind, weight }) => {
        // Dedupe near-identical lessons (case-insensitive prefix match)
        const probe = lesson.slice(0, 60).toLowerCase();
        const { data: existing } = await ctx.supabase
          .from("project_memory")
          .select("id, content")
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId)
          .in("category", ["lesson", "bug"])
          .limit(50);
        const dup = (existing ?? []).find((m: any) => String(m.content).toLowerCase().startsWith(probe));
        if (dup) return { ok: true, deduped: true, existing_id: dup.id };
        const { error } = await ctx.supabase.from("project_memory").insert({
          project_id: ctx.projectId,
          user_id: ctx.userId,
          content: lesson,
          category: kind,
          weight,
          source: "agent_lesson",
        });
        if (error) return { ok: false, error: error.message };
        return { ok: true, saved: { lesson, kind, weight } };
      },
    }),
  };
}
