import type { PlanStep } from "../types.ts";

// Removes references to unknown step ids and breaks any cycles so the
// topological executor can always make progress. Logs dropped edges
// rather than failing — the planner is allowed to be slightly wrong.
export function sanitizeStepGraph(steps: PlanStep[]): PlanStep[] {
  if (steps.length === 0) return steps;
  const ids = new Set(steps.map((s) => s.id));
  // Phase 1: drop unknown depends_on targets.
  const cleaned = steps.map((s) => ({
    ...s,
    depends_on: s.depends_on.filter((d) => ids.has(d) && d !== s.id),
  }));
  // Phase 2: detect cycles via DFS, drop back-edges as we find them.
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map<string, number>(cleaned.map((s) => [s.id, WHITE]));
  const byId = new Map(cleaned.map((s) => [s.id, s]));
  const droppedEdges: Array<[string, string]> = [];

  const dfs = (id: string) => {
    color.set(id, GRAY);
    const step = byId.get(id);
    if (!step) return;
    const survivors: string[] = [];
    for (const dep of step.depends_on) {
      const c = color.get(dep);
      if (c === GRAY) {
        droppedEdges.push([id, dep]);
        continue;
      }
      if (c === WHITE) dfs(dep);
      survivors.push(dep);
    }
    step.depends_on = survivors;
    color.set(id, BLACK);
  };
  for (const s of cleaned) {
    if (color.get(s.id) === WHITE) dfs(s.id);
  }
  if (droppedEdges.length > 0) {
    console.warn("[v2 planner] dropped cyclic edges:", droppedEdges);
  }
  return cleaned;
}
