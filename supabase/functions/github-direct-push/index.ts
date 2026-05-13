// Direct GitHub push — bypasses the AI agent entirely so the GitHub button
// in the builder header costs ZERO AI tokens.
//
// Body: { projectId: string, message?: string, createIfMissing?: boolean,
//         repoName?: string, repoDescription?: string, private?: boolean }
//
// Behavior:
//   1. Authenticate the caller.
//   2. Look up their GitHub connection + this project's repo link.
//   3. If no link AND createIfMissing → create the repo via GitHub API and store the link.
//   4. Decrypt the user's GitHub token, ensure the project's Daytona sandbox is running,
//      and run the same git init/add/commit/push script as the agent's github_push tool.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders, decrypt } from "../_shared/sboauth.ts";
import { wrapSandbox, getSandboxInfo, startSandbox, waitUntilToolboxReady } from "../_shared/daytona.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const auth = req.headers.get("Authorization");
    if (!auth) {
      return json({ ok: false, error: "Auth required" }, 401);
    }

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: auth } } },
    );
    const { data: u } = await userClient.auth.getUser();
    if (!u?.user) return json({ ok: false, error: "Invalid auth" }, 401);
    const userId = u.user.id;

    const body = await req.json().catch(() => ({}));
    const projectId = String(body.projectId ?? "");
    const message = String(body.message ?? "chore: sync from OneClickStudio").slice(0, 300);
    const createIfMissing = body.createIfMissing !== false; // default true
    const repoName = body.repoName ? String(body.repoName) : undefined;
    const repoDescription = String(body.repoDescription ?? "");
    const isPrivate = body.private !== false; // default true

    if (!projectId) return json({ ok: false, error: "projectId required" }, 400);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // 1) Connection check
    const { data: conn } = await admin
      .from("user_github_connections")
      .select("access_token_encrypted, github_username, github_email, revoked")
      .eq("user_id", userId)
      .maybeSingle();
    if (!conn || (conn as any).revoked) {
      return json({ ok: false, error: "GitHub not connected", code: "not_connected" }, 400);
    }
    const username = (conn as any).github_username as string;
    const email = (conn as any).github_email || `${username}@users.noreply.github.com`;
    const token = await decrypt((conn as any).access_token_encrypted);
    if (!token) return json({ ok: false, error: "Could not decrypt token" }, 500);

    // 2) Project ownership + link
    const { data: project } = await admin
      .from("projects")
      .select("id, user_id, name")
      .eq("id", projectId)
      .maybeSingle();
    if (!project || (project as any).user_id !== userId) {
      return json({ ok: false, error: "Project not found or not yours" }, 403);
    }

    let { data: link } = await admin
      .from("project_github_links")
      .select("repo_full_name, default_branch")
      .eq("project_id", projectId)
      .maybeSingle();

    // 3) Create repo if missing
    if (!link) {
      if (!createIfMissing) {
        return json({ ok: false, error: "No repo linked", code: "no_repo" }, 400);
      }
      const baseName = (repoName || (project as any).name || "lovable-project")
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 90) || "lovable-project";

      const r = await fetch("https://api.github.com/user/repos", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "oneclickstudio",
        },
        body: JSON.stringify({
          name: baseName,
          description: repoDescription,
          private: isPrivate,
          auto_init: false,
        }),
      });
      const j = await r.json();
      if (!r.ok) {
        return json({ ok: false, error: j?.message || `GitHub ${r.status}` }, 400);
      }
      await admin.from("project_github_links").upsert({
        project_id: projectId,
        user_id: userId,
        repo_full_name: j.full_name,
        default_branch: j.default_branch || "main",
        updated_at: new Date().toISOString(),
      }, { onConflict: "project_id" });
      link = { repo_full_name: j.full_name, default_branch: j.default_branch || "main" } as any;
    }

    const repo = (link as any).repo_full_name as string;
    const branch = (link as any).default_branch as string;

    // 4) Look up existing sandbox, ensure it's running, push from it.
    //    We don't create a sandbox here — push only makes sense for a project
    //    the user has already worked on (sandbox row exists).
    const { data: ws } = await admin
      .from("daytona_workspaces")
      .select("workspace_id")
      .eq("project_id", projectId)
      .maybeSingle();
    const workspaceId = (ws as any)?.workspace_id as string | undefined;
    if (!workspaceId) {
      return json({
        ok: false,
        error: "No sandbox for this project yet. Open the builder and let it boot, then retry.",
        code: "no_sandbox",
      }, 400);
    }
    const info = await getSandboxInfo(workspaceId);
    if (!info) return json({ ok: false, error: "Sandbox not found in Daytona" }, 400);
    const state = (info.state || "").toLowerCase();
    if (state !== "started" && state !== "running") {
      await startSandbox(workspaceId);
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const s = (await getSandboxInfo(workspaceId))?.state?.toLowerCase();
        if (s === "started" || s === "running") break;
      }
    }
    await waitUntilToolboxReady(workspaceId, 45);
    const sandbox = await wrapSandbox(workspaceId);
    const cwd = "/root/app";
    const safeMsg = message.replace(/'/g, "'\\''");

    const script = [
      `cd ${cwd}`,
      `git rev-parse --is-inside-work-tree >/dev/null 2>&1 || git init -b ${branch}`,
      `git config user.email '${email}'`,
      `git config user.name '${username}'`,
      `git config pull.rebase true`,
      `git config rebase.autoStash true`,
      `git remote remove origin 2>/dev/null || true`,
      `git remote add origin https://x-access-token:${token}@github.com/${repo}.git`,
      `printf 'node_modules/\\ndist/\\n.env\\n.env.local\\n' > .gitignore`,
      `git add -A`,
      `git commit -m '${safeMsg}' || echo 'NO_CHANGES'`,
      `git branch -M ${branch}`,
      `git fetch origin ${branch} 2>&1 | tail -n 5 || true`,
      `git rev-parse --verify origin/${branch} >/dev/null 2>&1 && git rebase origin/${branch} 2>&1 | tail -n 20 || echo 'NO_REMOTE_BRANCH_YET'`,
      `if [ -d .git/rebase-merge ] || [ -d .git/rebase-apply ]; then git rebase --abort 2>/dev/null; git pull --no-rebase -X theirs origin ${branch} --no-edit 2>&1 | tail -n 10 || true; fi`,
      `git push -u origin ${branch} 2>&1`,
      `git rev-parse HEAD`,
    ].join(" && ");

    const r = await sandbox.exec(`bash -lc "${script.replace(/"/g, '\\"')}"`, cwd, 300);
    const out = String((r as any).stdout ?? "");
    const sha = (out.trim().split("\n").pop() || "").trim();

    await admin.from("project_github_links")
      .update({ last_push_at: new Date().toISOString() })
      .eq("project_id", projectId);

    const conflictLeft = /CONFLICT|merge conflict|fix conflicts/i.test(out);
    const rejected = /\[rejected\]|non-fast-forward/i.test(out);
    const ok = !conflictLeft && !rejected && !out.includes("error:");

    return json({
      ok,
      repo_full_name: repo,
      branch,
      commit_sha: /^[a-f0-9]{40}$/i.test(sha) ? sha : null,
      html_url: `https://github.com/${repo}`,
      conflict: conflictLeft,
      output_tail: out.slice(-1500),
    });
  } catch (e) {
    console.error("[github-direct-push] error", e);
    return json({ ok: false, error: String((e as Error).message ?? e) }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
