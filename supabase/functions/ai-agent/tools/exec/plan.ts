// ═══════════════════════════════════════════════════════════════════════════
// TOOL EXECUTORS — Plan (3 handlers)
// ───────────────────────────────────────────────────────────────────────────
// Each handler emits an SSE event via ctx.send so the frontend can update
// the persistent plan card in real time. State is NOT stored server-side —
// the client mirrors it in agentSteps.
// ═══════════════════════════════════════════════════════════════════════════

import type { ToolContext } from "../../types.ts";
import type { ToolHandler } from "./file-ops.ts";

type PlanStep = { id: string; title: string };

function sanitizeId(raw: any): string {
  return String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export const exec_emit_plan: ToolHandler = async (args, ctx, _callId) => {
  if (!Array.isArray(args?.steps) || args.steps.length === 0) {
    return { result: { error: "steps must be a non-empty array" } };
  }
  const steps: PlanStep[] = [];
  const seen = new Set<string>();
  for (const raw of args.steps) {
    const id = sanitizeId(raw?.id);
    const title = String(raw?.title ?? "").trim();
    if (!id || !title) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    steps.push({ id, title });
  }
  if (steps.length === 0) {
    return { result: { error: "no valid steps after sanitization" } };
  }
  const title = typeof args.title === "string" && args.title.trim()
    ? args.title.trim()
    : "Plan";
  const plan = { title, steps };
  ctx.send?.({ type: "plan", plan });
  return { result: { ok: true, count: steps.length } };
};

export const exec_start_step: ToolHandler = async (args, ctx, _callId) => {
  const id = sanitizeId(args?.id);
  if (!id) return { result: { error: "id required" } };
  ctx.send?.({ type: "plan_step", id, status: "running" });
  return { result: { ok: true } };
};

export const exec_complete_step: ToolHandler = async (args, ctx, _callId) => {
  const id = sanitizeId(args?.id);
  if (!id) return { result: { error: "id required" } };
  ctx.send?.({ type: "plan_step", id, status: "done" });
  return { result: { ok: true } };
};

export const PLAN_EXEC: Record<string, ToolHandler> = {
  emit_plan: exec_emit_plan,
  start_step: exec_start_step,
  complete_step: exec_complete_step,
};
