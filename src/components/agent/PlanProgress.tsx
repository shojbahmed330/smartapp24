// Scans the chat stream for the most recent `propose_plan` tool output and
// renders the V2PlanCard with progress derived from subsequent tool activity.
//
// Heuristic for currentStepIndex:
//   - If an `approve_plan` tool ran AFTER the plan: at least 0 done.
//   - For each plan step, look for any tool whose `input.path` (or describe text)
//     mentions one of the step's `touches` paths, or any `write_file/edit_file`
//     after the plan; we count distinct mutating tools and clamp to steps.length.
// This is intentionally rough — the agent doesn't emit per-step progress yet.
import { useMemo } from "react";
import { V2PlanCard, type V2Plan } from "@/components/builder/V2PlanCard";

interface Props { messages: any[] }

function findLatestPlan(messages: any[]): { plan: V2Plan; msgIdx: number; partIdx: number } | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i]?.parts ?? [];
    for (let j = parts.length - 1; j >= 0; j--) {
      const p = parts[j];
      if (p?.type === "tool-propose_plan" && p.state === "output-available") {
        const out = p.output;
        const candidate: V2Plan | null =
          out && typeof out === "object" && Array.isArray(out.steps)
            ? (out as V2Plan)
            : p.input && typeof p.input === "object" && Array.isArray(p.input.steps)
              ? (p.input as V2Plan)
              : null;
        if (candidate) return { plan: candidate, msgIdx: i, partIdx: j };
      }
    }
  }
  return null;
}

const MUTATING = new Set(["write_file", "edit_file", "multi_edit", "delete_file", "move_file"]);

function computeProgress(messages: any[], from: { msgIdx: number; partIdx: number }, total: number, planSteps?: any[]) {
  let mutatingCount = 0;
  let approved = false;
  let stillRunning = false;
  for (let i = from.msgIdx; i < messages.length; i++) {
    const parts = messages[i]?.parts ?? [];
    const startJ = i === from.msgIdx ? from.partIdx + 1 : 0;
    for (let j = startJ; j < parts.length; j++) {
      const p = parts[j];
      if (typeof p?.type !== "string" || !p.type.startsWith("tool-")) continue;
      const name = p.type.slice(5);
      if (name === "approve_plan" && p.state === "output-available") approved = true;
      if (MUTATING.has(name)) {
        if (p.state === "output-available") mutatingCount++;
        else if (p.state === "input-streaming" || p.state === "input-available") stillRunning = true;
      }
    }
  }
  // Map raw mutation count → step index. Assume ~1.5 mutations per step on average.
  const stepIdx = Math.min(total, Math.max(approved ? 0 : 0, Math.floor(mutatingCount / Math.max(1, Math.ceil(1.5)))));
  return { currentStepIndex: stepIdx, active: stillRunning || stepIdx < total };
}

export const PlanProgress = ({ messages }: Props) => {
  const data = useMemo(() => findLatestPlan(messages), [messages]);
  const progress = useMemo(
    () => data ? computeProgress(messages, { msgIdx: data.msgIdx, partIdx: data.partIdx }, data.plan.steps?.length ?? 0) : null,
    [messages, data],
  );
  if (!data || !progress) return null;
  return (
    <div className="px-3 pt-3">
      <V2PlanCard plan={data.plan} currentStepIndex={progress.currentStepIndex} active={progress.active} />
    </div>
  );
};
