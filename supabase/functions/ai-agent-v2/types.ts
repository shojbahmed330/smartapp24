// Shared types for ai-agent-v2 orchestrator.

export type PlanStep = {
  id: string;
  title: string;
  description: string;
  agent: "frontend" | "backend" | "design" | "general";
  parallelizable: boolean;
  depends_on: string[];
  /**
   * File-path globs the step is expected to touch. Used by the rollback
   * layer to snapshot exactly the files at risk before the step runs.
   */
  touches: string[];
  /** Risk tier — drives retry budget and whether rollback is enabled. */
  risk: "low" | "med" | "high";
  /** Free-text hint for what to undo if this step fails irrecoverably. */
  rollback_hint: string;
};

export type Plan = {
  intent: string;
  scope: "scratch_build" | "edit" | "fix" | "refactor" | "discussion";
  steps: PlanStep[];
  notes: string;
};

export type FileSnapshot = {
  path: string;
  content: string | null; // null = file did not exist before the step
};

export type StepRunResult = {
  step: PlanStep;
  ok: boolean;
  errorMsg?: string;
  rolledBack?: { restored: number; deleted: number };
};
