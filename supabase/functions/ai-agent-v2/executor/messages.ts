import type { Plan, PlanStep } from "../types.ts";

export function buildPlanPreamble(plan: Plan): string {
  if (plan.scope === "discussion" || plan.steps.length === 0) return "";
  const lines = [
    `## V2 Orchestrator Plan (DAG — follow this; adjust only if you find new info)`,
    `**Intent:** ${plan.intent}`,
    `**Scope:** ${plan.scope}`,
    `**Steps:**`,
    ...plan.steps.map((s, i) => {
      const dep = s.depends_on.length > 0 ? ` ← depends on [${s.depends_on.join(", ")}]` : "";
      const par = s.parallelizable ? " ⚡parallel" : "";
      const touches = s.touches.length > 0 ? `\n   _touches:_ ${s.touches.join(", ")}` : "";
      return `${i + 1}. **[${s.id}] ${s.title}** _(${s.agent}, risk:${s.risk}${par}${dep})_ — ${s.description}${touches}`;
    }),
  ];
  if (plan.notes) lines.push(`**Notes:** ${plan.notes}`);
  return lines.join("\n");
}

export function buildStepExecutionMessage(opts: {
  plan: Plan;
  step: PlanStep;
  stepIndex: number;
  originalUserMessage: string;
  attempt: number;
  lastErr?: string;
  completedStepIds?: string[];
  rolledBackStepIds?: string[];
}): string {
  // SCRATCH BUILD: forward the original user message almost verbatim so v1's
  // PROMPT_SCRATCH_BUILD (Step 0 design decision, write_memory, bulk_write,
  // 10-point quality bar, anti-toy rules) fires correctly.
  if (opts.plan.scope === "scratch_build") {
    const retryText = opts.attempt > 0
      ? `\n\n## Previous attempt stalled\n${opts.lastErr ?? "unknown error"}\nResume the scratch build. Use bulk_write_files for batches.`
      : "";
    return `${opts.originalUserMessage}\n\n---\n\n_(Build mode: full scratch build. Follow ALL scratch-build rules: pick design direction → write_memory('design/guidelines') → bulk_write_files for components → real images → motion → navigation → anti-toy rules → final summary. Runtime safety: never mutate Event/Error/DOM/MutationRecord/attributes objects or assign to read-only fields like event.message, error.message, mutation.attributeName, or element.attributes.message; copy into plain objects instead. Edit safety: when using edit_file, search must be copied from the latest raw read_file output exactly once; never retry the same failed stale/escaped snippet.)_${retryText}`;
  }

  const planPreamble = buildPlanPreamble(opts.plan);
  const completed = opts.completedStepIds && opts.completedStepIds.length > 0
    ? `Already completed step IDs: [${opts.completedStepIds.join(", ")}]. Do not redo them.`
    : "No plan steps have been completed yet.";
  const rolledBack = opts.rolledBackStepIds && opts.rolledBackStepIds.length > 0
    ? `\nRolled-back step IDs (their file changes were undone): [${opts.rolledBackStepIds.join(", ")}].`
    : "";
  const retryText = opts.attempt > 0
    ? `\n\n## Previous attempt stalled\n${opts.lastErr ?? "unknown error"}\nRetry this exact step. Start with file changes/tool calls immediately.`
    : "";
  const touchesHint = opts.step.touches.length > 0
    ? `\n**Files this step is expected to touch:** ${opts.step.touches.join(", ")}\n(Stay within these paths unless you discover the plan was wrong.)`
    : "";

  return `${planPreamble}\n\n---\n\n## Execute ONLY this plan step now
Step [${opts.step.id}]: ${opts.step.title}
${opts.step.description}${touchesHint}

${completed}${rolledBack}

Important rules:
- Complete this step with actual file/tool changes when needed.
- Runtime safety: never mutate Event/Error/DOM/MutationRecord/attributes objects or assign to read-only fields like event.message, error.message, mutation.attributeName, or element.attributes.message; copy into plain objects instead.
- Edit safety: when using edit_file, copy the search block from the latest raw read_file output exactly once. If "search text not found" happens, do not repeat the same snippet; refresh exact context and retry or use write_file for a larger rewrite.
- Do not write a final project summary unless this is the last step.
- When this step is done, return a concise step summary (≤2 short sentences) and stop; the orchestrator will start the next step.
- DO NOT echo file contents, code blocks, or raw {"path":"…","content":"…"} JSON in your reply text. The tool calls already record what changed; repeating the code in the message wastes tokens and clutters the user's chat.

## Original User Message
${opts.originalUserMessage}${retryText}`;
}
