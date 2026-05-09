// Auto-extracted from agent/index.ts during the modularization refactor.
// Each tool returns a partial tool map; tools/index.ts merges them.
import { tool } from "npm:ai@5.0.26";
import { z } from "npm:zod@3.23.8";
import type { DaytonaSandbox } from "../../_shared/daytona.ts";
import type { ToolCtx } from "../shared.ts";

export function makePlanTools(sandbox: DaytonaSandbox, ctx: ToolCtx, cwd: string) {
  return {
    get_plan: tool({
      description:
        "Get the current saved plan for this project. Returns { exists, approved, app_name, description, features, screens, data_models }. " +
        "Call FIRST before propose_plan to check if a plan already exists.",
      inputSchema: z.object({}).optional(),
      execute: async () => {
        const { data } = await ctx.supabase
          .from("project_plans")
          .select("app_name, description, features, screens, data_models, approved, updated_at")
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!data) return { exists: false };
        return { exists: true, ...data };
      },
    }),
    propose_plan: tool({
      description:
        "Propose / save a build plan for this project. ALWAYS call this for a new app or a big feature BEFORE writing any code. " +
        "After calling, present the plan to the user in plain markdown and ask for 'go'/'approve'. Do NOT execute code until approved. " +
        "Calling again with new content REPLACES the previous plan and resets approved=false.",
      inputSchema: z.object({
        app_name: z.string().min(1).max(80),
        description: z.string().min(1).max(500),
        features: z.array(z.string().max(160)).min(1).max(15),
        screens: z.array(z.object({
          name: z.string().max(60),
          path: z.string().max(80),
          purpose: z.string().max(200),
        })).min(1).max(20),
        data_models: z.array(z.object({
          table: z.string().max(60),
          // Accept either ["title","description"] or [{name,type,nullable,default}, ...]
          // — models often send richer column objects. Normalized below before persist.
          columns: z.array(z.union([
            z.string().max(120),
            z.object({
              name: z.string().max(80),
              type: z.string().max(40).optional(),
              nullable: z.boolean().optional(),
              default: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
            }).passthrough(),
          ])).max(30),
          owned_by_user: z.boolean().default(true),
        })).max(15).default([]),
      }),
      execute: async ({ app_name, description, features, screens, data_models }) => {
        // Upsert latest plan: delete prior, insert new (keeps row count small)
        await ctx.supabase
          .from("project_plans")
          .delete()
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId);
        const { data, error } = await ctx.supabase.from("project_plans").insert({
          project_id: ctx.projectId,
          user_id: ctx.userId,
          app_name,
          description,
          features,
          screens,
          data_models,
          approved: false,
        }).select("id").single();
        if (error) return { ok: false, error: error.message };
        return { ok: true, plan_id: (data as any).id, approved: false, hint: "Now show this plan to the user and wait for 'go'/'approve' before executing." };
      },
    }),
    approve_plan: tool({
      description:
        "Mark the latest plan approved=true after the user explicitly says 'go' / 'approve' / 'start' / 'হ্যাঁ' / 'শুরু কর'. " +
        "Call this immediately when the user approves, then start building screen-by-screen.",
      inputSchema: z.object({}).optional(),
      execute: async () => {
        const { data } = await ctx.supabase
          .from("project_plans")
          .select("id")
          .eq("project_id", ctx.projectId)
          .eq("user_id", ctx.userId)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!data) return { ok: false, error: "No plan to approve. Call propose_plan first." };
        const { error } = await ctx.supabase
          .from("project_plans")
          .update({ approved: true })
          .eq("id", (data as any).id);
        if (error) return { ok: false, error: error.message };
        return { ok: true, approved: true };
      },
    }),
    verify_routes: tool({
      description:
        "Runtime verification: HTTP-fetches each given route from the running dev server (localhost:5173 or :5174 inside sandbox) " +
        "and reports HTTP status + whether the response contains Vite error markers. Fails routes that 5xx, contain " +
        "'__vite-error-overlay', 'Failed to compile', 'does not provide an export named', or 'Uncaught ReferenceError'. " +
        "Call as part of the FINAL QA PASS with every route in the plan.",
      inputSchema: z.object({
        routes: z.array(z.string()).min(1).max(30).describe("Routes like ['/', '/login', '/feed']."),
        port: z.number().int().min(1024).max(65535).default(5173),
      }),
      execute: async ({ routes, port }) => {
        const results: Array<{ route: string; status: number; ok: boolean; problems: string[] }> = [];
        const errorPatterns = [
          "__vite-error-overlay",
          "Failed to compile",
          "does not provide an export named",
          "Uncaught ReferenceError",
          "Uncaught SyntaxError",
          "The requested module",
        ];
        for (const r of routes) {
          const route = r.startsWith("/") ? r : `/${r}`;
          try {
            const cmd = `curl -s -o /tmp/_vr.html -w '%{http_code}' http://localhost:${port}${route} && echo '|||' && head -c 8000 /tmp/_vr.html`;
            const out = await sandbox.exec(cmd, "/root", 20);
            const raw = (out as any).stdout ?? (out as any).result ?? String(out);
            const [codePart, htmlPart = ""] = String(raw).split("|||");
            const status = parseInt(String(codePart).trim(), 10) || 0;
            const problems: string[] = [];
            for (const p of errorPatterns) if (htmlPart.includes(p)) problems.push(p);
            if (status >= 500) problems.push(`HTTP ${status}`);
            results.push({ route, status, ok: status > 0 && status < 500 && problems.length === 0, problems });
          } catch (e) {
            results.push({ route, status: 0, ok: false, problems: [String((e as Error).message ?? e)] });
          }
        }
        const failed = results.filter((x) => !x.ok);
        return { ok: failed.length === 0, results, failed_count: failed.length };
      },
    }),
  };
}
