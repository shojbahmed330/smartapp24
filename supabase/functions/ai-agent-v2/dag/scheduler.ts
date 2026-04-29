import type { PlanStep } from "../types.ts";

/**
 * Topo-sort the plan into "waves". Returns the next batch of steps whose
 * dependencies are all satisfied. Steps whose deps failed/skipped are
 * propagated into `skipped` and removed from contention.
 */
export function nextRunnableSteps(
  steps: PlanStep[],
  done: Set<string>,
  failed: Set<string>,
  skipped: Set<string>,
): PlanStep[] {
  const out: PlanStep[] = [];
  for (const s of steps) {
    if (done.has(s.id) || failed.has(s.id) || skipped.has(s.id)) continue;
    // Skip if any dependency failed or was skipped — propagate skip.
    if (s.depends_on.some((d) => failed.has(d) || skipped.has(d))) {
      skipped.add(s.id);
      continue;
    }
    if (s.depends_on.every((d) => done.has(d))) {
      out.push(s);
    }
  }
  return out;
}
