// "Connect GitHub" button for the Builder header.
// - Checks current connection / repo link via the agent's github_status flow
//   (we just query the tables directly with the user's Supabase client).
// - If not connected → opens github-oauth-start URL in a popup, listens for
//   postMessage from the callback page, then refreshes status.
// - If connected but no repo linked → shows "Init repo" hint (agent will do it
//   via tool when the user asks; button only handles auth + push trigger).
// - If connected + linked → "Push to GitHub" calls the agent push tool path
//   indirectly by toasting instructions (actual push is an agent tool, kept
//   inside the chat to preserve audit trail).

import { useEffect, useState, useCallback } from "react";
import { GithubIcon as Github, Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

type Status = {
  loading: boolean;
  connected: boolean;
  username?: string | null;
  repoFullName?: string | null;
};

type Props = { projectId?: string | null };

export const ConnectGitHubButton = ({ projectId }: Props) => {
  const [status, setStatus] = useState<Status>({ loading: true, connected: false });
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setStatus((s) => ({ ...s, loading: true }));
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth?.user?.id;
    if (!uid) {
      setStatus({ loading: false, connected: false });
      return;
    }
    const [{ data: conn }, { data: link }] = await Promise.all([
      supabase
        .from("user_github_connections" as never)
        .select("github_username, revoked")
        .eq("user_id", uid)
        .maybeSingle(),
      projectId
        ? supabase
            .from("project_github_links")
            .select("repo_full_name")
            .eq("project_id", projectId)
            .maybeSingle()
        : Promise.resolve({ data: null as { repo_full_name?: string } | null }),
    ]);
    const c = conn as { github_username?: string; revoked?: boolean } | null;
    setStatus({
      loading: false,
      connected: !!c && !c.revoked,
      username: c?.github_username ?? null,
      repoFullName: (link as { repo_full_name?: string } | null)?.repo_full_name ?? null,
    });
  }, [projectId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Listen for popup completion
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const data = e.data as { type?: string; message?: string };
      if (data?.type === "ghoauth_success") {
        toast.success("GitHub connected", { description: data.message });
        refresh();
      } else if (data?.type === "ghoauth_error") {
        toast.error("GitHub connection failed", { description: data.message });
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [refresh]);

  const startOAuth = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("github-oauth-start", {
        body: { return_to: window.location.href },
      });
      if (error) throw error;
      const url = (data as { url?: string })?.url;
      if (!url) throw new Error("No OAuth URL returned");
      const w = 720, h = 780;
      const left = window.screenX + (window.outerWidth - w) / 2;
      const top = window.screenY + (window.outerHeight - h) / 2;
      window.open(url, "github-oauth", `width=${w},height=${h},left=${left},top=${top}`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast.error("Could not start GitHub login", { description: msg });
    } finally {
      setBusy(false);
    }
  };

  const triggerPushHint = () => {
    if (!status.repoFullName) {
      toast.info("No repo linked yet", {
        description: "Tell the agent: \"Create a GitHub repo and push\" — it will use github_init_repo + github_push.",
        duration: 6000,
      });
      return;
    }
    toast.info(`Linked to ${status.repoFullName}`, {
      description: "Tell the agent: \"Push current changes to GitHub\" — it will run github_push.",
      duration: 6000,
    });
  };

  if (status.loading) {
    return (
      <Button size="sm" variant="secondary" className="h-8 px-2 md:px-3" disabled>
        <Loader2 size={13} className="animate-spin" />
        <span className="hidden md:inline text-xs ml-1.5">GitHub</span>
      </Button>
    );
  }

  if (!status.connected) {
    return (
      <Button
        size="sm"
        variant="secondary"
        className="h-8 px-2 md:px-3"
        disabled={busy}
        onClick={startOAuth}
        title="Connect your GitHub account"
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Github size={13} />}
        <span className="hidden md:inline text-xs ml-1.5">Connect GitHub</span>
      </Button>
    );
  }

  return (
    <Button
      size="sm"
      variant="secondary"
      className="h-8 px-2 md:px-3"
      onClick={triggerPushHint}
      title={
        status.repoFullName
          ? `Connected as @${status.username} → ${status.repoFullName}`
          : `Connected as @${status.username} (no repo linked yet)`
      }
    >
      <CheckCircle2 size={13} className="text-emerald-400" />
      <span className="hidden md:inline text-xs ml-1.5">
        {status.repoFullName ? "Push" : "GitHub"}
      </span>
    </Button>
  );
};
