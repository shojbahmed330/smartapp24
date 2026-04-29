import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { FileSnapshot, Plan, PlanStep, StepRunResult } from "./types.ts";
import {
  FALLBACK_EXECUTOR_MODEL,
  MAX_RETRIES,
  PARALLEL_CAP,
  PRIMARY_MODEL,
} from "./config.ts";
import { generatePlannerPlan } from "./planner/llm.ts";
import { runExecutor } from "./executor/runner.ts";
import { buildStepExecutionMessage } from "./executor/messages.ts";
import { restoreSnapshot, snapshotStepFiles } from "./rollback/snapshot.ts";
import { nextRunnableSteps } from "./dag/scheduler.ts";
import { makePublisher, updateRun } from "./runtime/publisher.ts";

/**
 * Background worker: planner → DAG executor → snapshot/rollback per step.
 * Invoked via EdgeRuntime.waitUntil so the HTTP handler can return 202 fast.
 */
export async function runJob(opts: {
  admin: SupabaseClient;
  runId: string;
  userId: string;
  authToken: string;
  body: any;
  userMessage: string;
  files: Array<{ path: string; content: string }>;
}) {
  const { admin, runId, body, userMessage, files } = opts;
  const publish = makePublisher(admin, runId);
  const isEmpty = files.length === 0;

  try {
    await publish({ type: "v2_run", run_id: runId });
    await publish({ type: "v2_phase", phase: "planning" });

    let plan: Plan;
    try {
      const userModelForPlanner: string | undefined =
        typeof body?.model === "string" && body.model.trim() ? body.model.trim() : undefined;
      plan = await generatePlannerPlan({
        userMessage,
        fileTree: files.map((f) => f.path),
        isEmpty,
        model: userModelForPlanner,
      });
    } catch (e: any) {
      await publish({
        type: "thinking",
        text: `Planner unavailable (${e?.message ?? "error"}); proceeding without structured plan.`,
      });
      plan = { intent: userMessage, scope: isEmpty ? "scratch_build" : "edit", steps: [], notes: "" };
    }

    // ──────────────────────────────────────────────────────────────────
    // SMART MODE DETECTION (authoritative)
    // `isEmpty` is the ONLY source of truth for scratch vs edit mode.
    //   • isEmpty === true  → scratch_build (single-pass, full quality bar)
    //   • isEmpty === false → force edit mode (preserve existing code)
    // ──────────────────────────────────────────────────────────────────
    const isScratchBuild = isEmpty;
    if (isScratchBuild) {
      plan = {
        intent: plan.intent || userMessage,
        scope: "scratch_build",
        steps: [{
          id: "scratch_build_full",
          title: "Build the full app (scratch build — single executor pass)",
          description: "Generate ALL files, screens, components, design system, and seed data for the requested app in one pass. Follow the full scratch-build quality bar (design/guidelines memory, bulk_write_files, real images, motion, navigation, anti-toy rules).",
          agent: "frontend",
          parallelizable: false,
          depends_on: [],
          touches: ["/src/**"],
          risk: "high",
          rollback_hint: "Scratch builds are not rolled back automatically — restart the run instead.",
        }],
        notes: plan.notes,
      };
    } else if (plan.scope === "scratch_build") {
      // Planner wanted scratch_build but real files exist — downgrade to edit.
      await publish({
        type: "thinking",
        text: "Existing project detected — switching to edit mode (planner suggested scratch_build, overridden to protect existing code).",
      });
      plan = { ...plan, scope: "edit" };
    }

    await updateRun(admin, runId, { plan: plan as any, mode: plan.scope });
    await publish({ type: "v2_plan", run_id: runId, plan });
    await publish({ type: "v2_phase", phase: "executing" });

    const stepsToRun = plan.steps.length > 0
      ? plan.steps
      : [{
          id: "s1",
          title: "Complete the user request",
          description: userMessage,
          agent: "general",
          parallelizable: false,
          depends_on: [],
          touches: [],
          risk: "med",
          rollback_hint: "Revert files modified during this step.",
        } as PlanStep];
    let finalError: string | null = null;
    const projectId: string | null = (body?.projectId ?? null) as string | null;

    // ─── DAG executor ──────────────────────────────────────────────
    // Walk the plan graph wave-by-wave. Each wave runs all currently
    // runnable steps in parallel (capped at PARALLEL_CAP). On step
    // failure after all retries, restore the snapshot, mark failed,
    // propagate skip to dependents.
    const done = new Set<string>();
    const failed = new Set<string>();
    const skipped = new Set<string>();
    const rolledBack: string[] = [];
    let waveIndex = 0;

    while (true) {
      const ready = nextRunnableSteps(stepsToRun, done, failed, skipped);
      if (ready.length === 0) break;

      const wave = ready.slice(0, PARALLEL_CAP);
      waveIndex++;
      await publish({
        type: "thinking",
        text: wave.length === 1
          ? `Running step [${wave[0].id}] (${wave[0].title})…`
          : `Running ${wave.length} parallel steps: ${wave.map((s) => `[${s.id}]`).join(", ")}`,
      });

      const runOne = async (step: PlanStep, indexInPlan: number): Promise<StepRunResult> => {
        await publish({ type: "v2_step", step_index: indexInPlan, step_id: step.id });

        // Snapshot before the step runs (only when project + touches + risk≥med).
        const shouldSnapshot = !!projectId && step.touches.length > 0 && step.risk !== "low" && plan.scope !== "scratch_build";
        const snapshot: FileSnapshot[] = shouldSnapshot
          ? await snapshotStepFiles({ admin, projectId, touches: step.touches })
          : [];
        if (shouldSnapshot) {
          await publish({
            type: "thinking",
            text: `Snapshot taken for [${step.id}]: ${snapshot.length} file(s) under ${step.touches.join(", ")}.`,
          });
        }

        let attempt = 0;
        let lastErr = "";
        let stepError: string | undefined;

        while (attempt <= MAX_RETRIES) {
          const userModel: string | undefined =
            typeof body?.model === "string" && body.model.trim() ? body.model.trim() : undefined;
          const executorModel = userModel ?? (attempt === 0 ? PRIMARY_MODEL : FALLBACK_EXECUTOR_MODEL);

          const { sawError, errorMsg } = await runExecutor({
            admin,
            runId,
            authToken: opts.authToken,
            body: {
              ...body,
              message: buildStepExecutionMessage({
                plan: { ...plan, steps: stepsToRun },
                step,
                stepIndex: indexInPlan,
                originalUserMessage: userMessage,
                attempt,
                lastErr,
                completedStepIds: Array.from(done),
                rolledBackStepIds: rolledBack,
              }),
              model: executorModel,
            },
            publish,
            suppressTerminalErrors: attempt < MAX_RETRIES,
            summarizeDoneAsV2: true,
          });

          if (sawError && attempt < MAX_RETRIES) {
            attempt++;
            lastErr = errorMsg ?? "unknown";
            await publish({ type: "v2_phase", phase: "retrying" });
            continue;
          }
          if (sawError) stepError = errorMsg ?? "executor error";
          break;
        }

        if (stepError) {
          let rb: { restored: number; deleted: number } | undefined;
          if (shouldSnapshot && projectId) {
            try {
              rb = await restoreSnapshot({
                admin,
                projectId,
                userId: opts.userId,
                snapshot,
                touches: step.touches,
              });
              rolledBack.push(step.id);
              await publish({
                type: "thinking",
                text: `↩️ Rolled back step [${step.id}]: restored ${rb.restored} file(s), removed ${rb.deleted} new file(s). Hint: ${step.rollback_hint}`,
              });
              await publish({
                type: "v2_rollback",
                step_id: step.id,
                restored: rb.restored,
                deleted: rb.deleted,
                hint: step.rollback_hint,
              });
            } catch (e: any) {
              await publish({
                type: "thinking",
                text: `Rollback for [${step.id}] failed: ${e?.message ?? "unknown"} (files left in current state).`,
              });
            }
          }
          return { step, ok: false, errorMsg: stepError, rolledBack: rb };
        }
        return { step, ok: true };
      };

      const indexOf = (id: string) => stepsToRun.findIndex((s) => s.id === id);
      const results = await Promise.allSettled(
        wave.map((s) => runOne(s, indexOf(s.id))),
      );

      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        const stepId = wave[i].id;
        if (r.status === "fulfilled" && r.value.ok) {
          done.add(stepId);
        } else {
          failed.add(stepId);
          const msg = r.status === "fulfilled"
            ? r.value.errorMsg ?? "step failed"
            : (r.reason?.message ?? "step crashed");
          if (!finalError) finalError = msg;
        }
      }

      const stillRunnable = nextRunnableSteps(stepsToRun, done, failed, skipped);
      if (failed.size > 0 && stillRunnable.length === 0) break;
    }

    if (skipped.size > 0) {
      await publish({
        type: "thinking",
        text: `Skipped ${skipped.size} step(s) due to upstream failures: ${Array.from(skipped).join(", ")}`,
      });
    }

    await updateRun(admin, runId, {
      status: finalError ? "error" : "done",
      error_message: finalError,
      finished_at: new Date().toISOString(),
    });

    await publish({ type: "v2_complete", run_id: runId });
  } catch (err: any) {
    console.error("[v2 worker] fatal:", err);
    await publish({ type: "error", message: err?.message ?? "v2 orchestrator error" });
    await updateRun(admin, runId, {
      status: "error",
      error_message: err?.message ?? "fatal",
      finished_at: new Date().toISOString(),
    });
  }
}
