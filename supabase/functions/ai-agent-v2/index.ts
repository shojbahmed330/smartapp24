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

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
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
  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

  const { data: userRes } = await userClient.auth.getUser();
  const user = userRes?.user;
  if (!user) {
    return new Response(JSON.stringify({ error: "Invalid auth" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Admins always have v2 access (for testing/comparison). Non-admins need the flag.
  const { data: isAdmin } = await adminClient.rpc("has_role", {
    _user_id: user.id,
    _role: "admin",
  });

  let v2Allowed = !!isAdmin;
  if (!v2Allowed) {
    const { data: flagRow } = await adminClient
      .from("feature_flags")
      .select("enabled")
      .eq("user_id", user.id)
      .eq("flag_key", "orchestrator_v2")
      .maybeSingle();
    v2Allowed = !!flagRow?.enabled;
  }
  if (!v2Allowed) {
    return new Response(
      JSON.stringify({ error: "orchestrator_v2 not enabled", fallback_to: "ai-agent" }),
      { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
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

  const isEmpty = files.length === 0;
  const { data: runRow, error: runErr } = await userClient
    .from("agent_runs")
    .insert({
      user_id: user.id,
      project_id: projectId,
      mode: isEmpty ? "scratch_build" : "edit",
      status: "running",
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

  // @ts-ignore — EdgeRuntime is provided by Supabase Edge runtime.
  EdgeRuntime.waitUntil(
    runJob({
      admin: adminClient,
      runId,
      userId: user.id,
      authToken: token,
      body,
      userMessage,
      files,
    })
  );

  console.info(`[v2] queued run ${runId} for user ${user.id}`);

  return new Response(
    JSON.stringify({ run_id: runId, status: "queued", mode: "background" }),
    { status: 202, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
});
