// ═══════════════════════════════════════════════════════════════════════════
// AI AGENT V2 — Background-job orchestrator (planner → DAG executor)
//
// Modular layout (mirrors ai-agent v1):
//   config.ts                  — env, model ids, timeouts, regex constants
//   cors.ts                    — shared CORS headers
//   types.ts                   — Plan, PlanStep, FileSnapshot, StepRunResult
//   planner/                   — local + LLM planners, prompt, graph sanitize
//   executor/                  — SSE runner, step execution message builder
//   rollback/                  — file glob matcher + snapshot/restore
//   dag/                       — wave-based topological scheduler
//   runtime/                   — publisher (event chain) + run row updater
//   worker.ts                  — runJob (background EdgeRuntime task)
//   index.ts                   — HTTP handler (this file)
// ═══════════════════════════════════════════════════════════════════════════

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "./cors.ts";
import {
  PLANNER_MODEL,
  SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_KEY,
  SUPABASE_URL,
} from "./config.ts";
import { runJob } from "./worker.ts";

// EdgeRuntime is provided by Supabase Edge Runtime
declare const EdgeRuntime: { waitUntil: (p: Promise<unknown>) => void };

// ─────────────────────────────────────────────────────────────────────
// Inngest durable function — receives "agent/run.requested" events and
// runs the full planner→executor pipeline. Lives in the SAME edge function
// as the enqueue handler because Supabase bundles each function in
// isolation (cross-function imports aren't allowed). We route by URL path:
// the enqueue endpoint is the function root, the Inngest endpoint is at
// `/ai-agent-v2/inngest`.
// ─────────────────────────────────────────────────────────────────────
const inngest = new Inngest({ id: "lovable-ai-agent" });

const processAgentRun = inngest.createFunction(
  {
    id: "process-agent-run",
    retries: 1,
    concurrency: { limit: 5 },
    timeouts: { start: "1m", finish: "30m" },
  },
  { event: "agent/run.requested" },
  async ({ event, logger }) => {
    const { runId, userId, authToken, body, userMessage, files } = event.data as {
      runId: string;
      userId: string;
      authToken: string;
      body: any;
      userMessage: string;
      files: Array<{ path: string; content: string }>;
    };
    if (!runId || !userId) throw new Error("runId and userId required");

    logger.info(`[worker] start run ${runId} user ${userId}`);
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

    try {
      await runJob({ admin, runId, userId, authToken, body, userMessage, files });
      return { runId, status: "done" };
    } catch (err: any) {
      logger.error(`[worker] runJob crashed for ${runId}: ${err?.message}`);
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
  },
);

const inngestHandler = inngestServe({
  client: inngest,
  functions: [processAgentRun],
  // Inngest needs to know the URL it can ping. Hard-coded so the SDK
  // generates correct introspection responses.
  servePath: `/ai-agent-v2/inngest`,
});

// ─────────────────────────────────────────────────────────────────────
// Inngest gateway — dispatches "agent/run.requested" events that the
// `ai-agent-worker` durable function picks up. The gateway proxies the
// event to Inngest using LOVABLE_API_KEY + INNGEST_API_KEY (proxy key).
// ─────────────────────────────────────────────────────────────────────
const INNGEST_GATEWAY = "https://connector-gateway.lovable.dev/inngest";

async function dispatchAgentRunEvent(payload: Record<string, unknown>) {
  const lovableKey = Deno.env.get("LOVABLE_API_KEY");
  const inngestKey = Deno.env.get("INNGEST_API_KEY");
  if (!lovableKey) throw new Error("LOVABLE_API_KEY is not configured");
  if (!inngestKey) throw new Error("INNGEST_API_KEY is not configured");

  const resp = await fetch(`${INNGEST_GATEWAY}/e/`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${lovableKey}`,
      "X-Connection-Api-Key": inngestKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name: "agent/run.requested", data: payload }),
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Inngest dispatch failed [${resp.status}]: ${text}`);
  }
  return resp.json();
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // ─── Inngest sync + invocation requests ──────────────────────────
  // Inngest pings `/ai-agent-v2/inngest` for introspection (PUT) and
  // function execution (POST). Detect by URL path or by Inngest headers
  // and delegate to the SDK's serve handler. These requests do NOT carry
  // a Supabase JWT, so we route them BEFORE the auth check.
  const url = new URL(req.url);
  const isInngestRoute =
    url.pathname.endsWith("/inngest") ||
    !!req.headers.get("x-inngest-signature") ||
    !!req.headers.get("x-inngest-sdk") ||
    url.searchParams.has("fnId"); // GET introspection
  if (isInngestRoute) {
    return inngestHandler(req);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) {
    return new Response(JSON.stringify({ error: "Missing auth token" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: userRes } = await userClient.auth.getUser();
  const user = userRes?.user;
  if (!user) {
    return new Response(JSON.stringify({ error: "Invalid auth" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let body: any;
  try { body = await req.json(); }
  catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const userMessage: string = String(body.message ?? "").trim();
  const projectId: string | null = body.projectId ?? null;
  const files: Array<{ path: string; content: string }> = Array.isArray(body.files) ? body.files : [];
  if (!userMessage) {
    return new Response(JSON.stringify({ error: "message is required" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // 1. Create the run row immediately so the frontend can subscribe.
  const isEmpty = files.length === 0;
  const { data: runRow, error: runErr } = await userClient
    .from("agent_runs")
    .insert({
      user_id: user.id,
      project_id: projectId,
      mode: isEmpty ? "scratch_build" : "edit",
      status: "queued",
      model: PLANNER_MODEL,
      started_at: new Date().toISOString(),
      events: [],
      last_event_seq: 0,
    })
    .select("id")
    .single();

  if (runErr || !runRow) {
    return new Response(
      JSON.stringify({ error: `failed to create run: ${runErr?.message}` }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
  const runId = runRow.id;

  // 2. Dispatch the durable Inngest event. The worker picks it up
  //    asynchronously (typically within a few hundred ms) and is allowed to
  //    run for up to 30 minutes — well beyond the 150s edge function limit.
  try {
    await dispatchAgentRunEvent({
      runId,
      userId: user.id,
      authToken: token,
      body,
      userMessage,
      files,
    });
  } catch (err: any) {
    console.error("[ai-agent-v2] Inngest dispatch failed:", err);
    // Mark the run as errored so the UI doesn't hang.
    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    await adminClient
      .from("agent_runs")
      .update({
        status: "error",
        error_message: `queue dispatch failed: ${err?.message ?? "unknown"}`,
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId);
    return new Response(
      JSON.stringify({ error: `queue dispatch failed: ${err?.message ?? "unknown"}` }),
      { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  console.info(`[ai-agent-v2] queued run ${runId} for user ${user.id} via Inngest`);

  return new Response(
    JSON.stringify({ run_id: runId, status: "queued", mode: "background" }),
    { status: 202, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
});
