// ═══════════════════════════════════════════════════════════════════════════
// AI AGENT WORKER — Inngest durable function endpoint
// ───────────────────────────────────────────────────────────────────────────
// Receives "agent/run.requested" events dispatched by `ai-agent-v2`'s HTTP
// enqueue handler and runs the planner→executor pipeline inside a durable
// Inngest workflow. This bypasses Supabase's 150s edge-function wall-clock
// limit because Inngest invokes us in chunks and persists state.
//
// Flow:
//   1. ai-agent-v2 inserts row into agent_runs, then sends Inngest event
//   2. Inngest delivers the event here, we execute runJob (planner + DAG)
//   3. runJob writes events into agent_runs.events; frontend reads via Realtime
//   4. On crash/timeout, Inngest retries automatically (up to MAX_RETRIES)
//
// Sync: Inngest discovers this function the first time it pings the endpoint.
// Visit the function URL once or trigger sync from Inngest dashboard.
// ═══════════════════════════════════════════════════════════════════════════

import { serve as httpServe } from "https://deno.land/std@0.168.0/http/server.ts";
import { Inngest } from "npm:inngest@3.27.4";
import { serve as inngestServe } from "npm:inngest@3.27.4/deno/fresh";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { runJob } from "../ai-agent-v2/worker.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const inngest = new Inngest({
  id: "lovable-ai-agent",
  // INNGEST_SIGNING_KEY is auto-read by the SDK from env.
});

// ─────────────────────────────────────────────────────────────────────────
// Durable function: process one agent run
// ─────────────────────────────────────────────────────────────────────────
// Wrapped via step.run so Inngest can resume from this checkpoint if a
// downstream step times out. We keep the entire pipeline as ONE step so
// run state stays in agent_runs (single source of truth) — Inngest's role
// here is "long-lived process supervisor", not workflow orchestrator.
const processAgentRun = inngest.createFunction(
  {
    id: "process-agent-run",
    // Free-tier plan limits — adjust if you upgrade.
    retries: 1,
    concurrency: { limit: 20 },
    // 30 minute upper bound. Most runs finish in <3 min; this is a safety net.
    timeouts: { start: "1m", finish: "30m" },
  },
  { event: "agent/run.requested" },
  async ({ event, step, logger }) => {
    const {
      runId,
      userId,
      authToken,
      body,
      userMessage,
      files,
    } = event.data as {
      runId: string;
      userId: string;
      authToken: string;
      body: any;
      userMessage: string;
      files: Array<{ path: string; content: string }>;
    };

    if (!runId || !userId) {
      throw new Error("runId and userId required in event payload");
    }

    logger.info(`[worker] starting run ${runId} for user ${userId}`);

    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

    // Single durable step. If this step throws, Inngest retries with the same
    // event (which means runJob runs again — runJob is mostly idempotent
    // because it appends events with sequence numbers). On success we mark
    // the run done from inside runJob via updateRun().
    await step.run("execute-agent-pipeline", async () => {
      try {
        await runJob({
          admin,
          runId,
          userId,
          authToken,
          body,
          userMessage,
          files,
        });
        return { runId, status: "done" };
      } catch (err: any) {
        logger.error(`[worker] runJob failed for ${runId}`, err);
        // Persist failure in case runJob itself crashed before its own catch.
        await admin
          .from("agent_runs")
          .update({
            status: "error",
            error_message: err?.message ?? "worker crashed",
            finished_at: new Date().toISOString(),
          })
          .eq("id", runId);
        throw err;
      }
    });

    return { runId, status: "complete" };
  },
);

// ─────────────────────────────────────────────────────────────────────────
// HTTP serve — exposes /api/inngest endpoint that Inngest pings
// ─────────────────────────────────────────────────────────────────────────
const inngestHandler = inngestServe({
  client: inngest,
  functions: [processAgentRun],
});

httpServe(async (req) => {
  // Light health probe (GET / with no Inngest headers) — useful for manual checks.
  const url = new URL(req.url);
  if (req.method === "GET" && !req.headers.get("x-inngest-signature") && url.searchParams.get("health") === "1") {
    return new Response(
      JSON.stringify({ ok: true, function: "ai-agent-worker", inngest: "ready" }),
      { headers: { "Content-Type": "application/json" } },
    );
  }

  // Delegate everything else to the Inngest serve handler (handles
  // introspection PUTs, function invocations, signature verification).
  return inngestHandler(req);
});
