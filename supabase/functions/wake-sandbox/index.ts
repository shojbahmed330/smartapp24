// Wakes the Daytona sandbox for a project so the preview is hot when the user
// starts typing. Called from BuilderV2 on mount + a periodic heartbeat while
// the builder tab is open. Idempotent; cheap when the sandbox is already running.

import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { getSandboxInfo, startSandbox } from "../_shared/daytona.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) {
      return json({ ok: false, error: "Unauthorized" }, 401);
    }
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: auth } },
    });
    const { data: udata, error: uerr } = await userClient.auth.getUser();
    if (uerr || !udata.user) return json({ ok: false, error: "Unauthorized" }, 401);
    const userId = udata.user.id;

    const { project_id } = await req.json().catch(() => ({}));
    if (!project_id) return json({ ok: false, error: "project_id required" }, 400);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: ws } = await admin
      .from("daytona_workspaces")
      .select("workspace_id, user_id")
      .eq("project_id", project_id)
      .maybeSingle();

    // No sandbox yet — agent will create on first prompt. Nothing to wake.
    if (!ws?.workspace_id) return json({ ok: true, status: "no_sandbox" });
    if (ws.user_id !== userId) return json({ ok: false, error: "forbidden" }, 403);

    const id = ws.workspace_id as string;
    const info = await getSandboxInfo(id);
    if (!info) {
      await admin.from("daytona_workspaces").delete().eq("project_id", project_id);
      return json({ ok: true, status: "stale_sandbox_cleared" });
    }
    const state = (info?.state || "").toLowerCase();

    if (state === "stopped" || state === "archived") {
      await startSandbox(id);
      // Best-effort: bump last_used_at. Daytona's autoStopInterval also resets on activity.
      await admin
        .from("daytona_workspaces")
        .update({ last_used_at: new Date().toISOString() })
        .eq("project_id", project_id);
      return json({ ok: true, status: "starting", state });
    }

    // Running — just stamp last_used so any heartbeat-style logic sees activity.
    await admin
      .from("daytona_workspaces")
      .update({ last_used_at: new Date().toISOString() })
      .eq("project_id", project_id);
    return json({ ok: true, status: "running", state });
  } catch (e) {
    console.error("[wake-sandbox]", e);
    return json({ ok: false, error: (e as Error).message ?? String(e) }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
