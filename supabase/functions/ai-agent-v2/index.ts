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
// Background dispatcher — runs runJob() inside EdgeRuntime.waitUntil so
// the HTTP response returns immediately while the worker keeps executing
// up to ~10 minutes (Supabase background-task limit). This replaces the
// previous Inngest-based dispatch which never invoked the worker because
// the Inngest function was never synced/registered with Inngest Cloud.
// ─────────────────────────────────────────────────────────────────────
async function startBackgroundRun(payload: {
  runId: string;
  userId: string;
  authToken: string;
  body: any;
  userMessage: string;
  files: Array<{ path: string; content: string }>;
}) {
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  try {
    await runJob({ admin, ...payload });
  } catch (err: any) {
    console.error(`[ai-agent-v2] runJob crashed for ${payload.runId}:`, err?.message ?? err);
    await admin
      .from("agent_runs")
      .update({
        status: "error",
        error_message: err?.message ?? "worker crashed",
        finished_at: new Date().toISOString(),
      })
      .eq("id", payload.runId);
  }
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
