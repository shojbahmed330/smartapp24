import type { Plan, PlanStep } from "../types.ts";
import { OPENROUTER_API_KEY, PLANNER_MODEL, PLANNER_TIMEOUT_MS } from "../config.ts";
import { generateLocalPlan } from "./local.ts";
import { PLANNER_SYSTEM_PROMPT } from "./prompt.ts";
import { sanitizeStepGraph } from "./sanitize.ts";

export async function generatePlannerPlan(opts: {
  userMessage: string;
  fileTree: string[];
  isEmpty: boolean;
  model?: string;
}): Promise<Plan> {
  const fallback = generateLocalPlan(opts);
  if (!OPENROUTER_API_KEY) return fallback;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PLANNER_TIMEOUT_MS);

  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://lovable.dev",
        "X-Title": "Lovable Agent Planner",
      },
      body: JSON.stringify({
        model: opts.model || PLANNER_MODEL,
        messages: [
          { role: "system", content: PLANNER_SYSTEM_PROMPT },
          {
            role: "user",
            content: JSON.stringify({
              request: opts.userMessage,
              isEmpty: opts.isEmpty,
              files: opts.fileTree.slice(0, 200),
            }),
          },
        ],
        response_format: { type: "json_object" },
        temperature: 0,
        max_tokens: 1600,
      }),
      signal: ctrl.signal,
    });

    if (!res.ok) return fallback;

    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(content);

    const scope = ["scratch_build", "edit", "fix", "refactor", "discussion"].includes(parsed.scope)
      ? (parsed.scope as Plan["scope"])
      : fallback.scope;

    const rawSteps = Array.isArray(parsed.steps) ? parsed.steps.slice(0, 8) : [];

    const usableSteps = rawSteps
      .map((s: any, i: number) => ({
        id: String(s?.id || `s${i + 1}`),
        title: String(s?.title || "")
          .trim()
          .slice(0, 100),
        description: String(s?.description || "")
          .trim()
          .slice(0, 320),
        agent: ["frontend", "backend", "design", "general"].includes(s?.agent) ? s.agent : "general",
        parallelizable: Boolean(s?.parallelizable),
        depends_on: Array.isArray(s?.depends_on) ? s.depends_on.map(String) : [],
        touches: Array.isArray(s?.touches)
          ? s.touches
              .map((t: unknown) => String(t).trim())
              .filter((t: string) => t.length > 0)
              .slice(0, 12)
          : [],
        risk: ["low", "med", "high"].includes(s?.risk) ? (s.risk as PlanStep["risk"]) : "med",
        rollback_hint: String(s?.rollback_hint || "Revert files modified during this step.")
          .trim()
          .slice(0, 200),
      }))
      .filter((s: PlanStep) => s.title.length >= 8 && s.description.length >= 25);

    const validatedSteps = sanitizeStepGraph(usableSteps);
    const steps: PlanStep[] = validatedSteps.length > 0 ? validatedSteps : fallback.steps;

    return {
      intent: String(parsed.intent || fallback.intent).slice(0, 500),
      scope,
      steps,
      notes: String(parsed.notes || fallback.notes).slice(0, 300),
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
