import type { Plan, PlanStep } from "../types.ts";

export function detectScope(request: string, isEmpty: boolean): Plan["scope"] {
  const m = request.toLowerCase();
  const hasExplicitFix = /(^|[\s.,!?])(fix|bug|error|crash|broken|hang|stuck)(?=$|[\s.,!?])|somossa|সমস্যা|ঠিক কর|thik kor/i.test(m);
  const hasBuildIntent = /(^|[\s.,!?])(create|build|make|generate|new)(?=$|[\s.,!?]).*(app|website|tool|page|screen)|বানাও|তৈরি/i.test(m);
  if (isEmpty && (hasBuildIntent || !hasExplicitFix)) return "scratch_build";
  if (hasExplicitFix) return "fix";
  if (/(^|[\s.,!?])(refactor|cleanup|optimi[sz]e)(?=$|[\s.,!?])/i.test(m)) return "refactor";
  return "edit";
}

export function generateLocalPlan(opts: {
  userMessage: string;
  fileTree: string[];
  isEmpty: boolean;
}): Plan {
  const request = opts.userMessage.trim();
  const scope = detectScope(request, opts.isEmpty);
  const steps: PlanStep[] = scope === "discussion" ? [] : [
    {
      id: "s1",
      title: scope === "scratch_build" ? "Build the requested app" : scope === "fix" ? "Find and fix the issue" : "Apply the requested changes",
      description: scope === "scratch_build"
        ? "Generate all required files (routes, pages, components, styles) for the new app from scratch and ensure it runs."
        : scope === "fix"
        ? "Locate the root cause, apply the minimal fix, and confirm the issue is resolved."
        : "Make the requested file changes and keep the implementation complete and verifiable.",
      agent: "general",
      parallelizable: false,
      depends_on: [],
      touches: [],
      risk: scope === "scratch_build" ? "high" : "med",
      rollback_hint: "Revert files modified during this step.",
    },
    {
      id: "s2",
      title: "Validate the result",
      description: "Run the available project validation/type checks and fix any blocking errors before finishing.",
      agent: "general",
      parallelizable: false,
      depends_on: ["s1"],
      touches: [],
      risk: "low",
      rollback_hint: "No rollback needed — validation only.",
    },
  ];
  return {
    intent: request,
    scope,
    steps,
    notes: "Planner is deterministic to avoid spending the Edge Function time budget before code generation starts.",
  };
}
