import { useEffect, useState } from "react";
import { GitBranch, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

export function GithubButton({ projectId }: { projectId: string }) {
  const [status, setStatus] = useState<{
    connected: boolean;
    linked: boolean;
    username?: string;
    repo?: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u?.user) return;
    const [{ data: conn }, { data: link }] = await Promise.all([
      supabase.from("user_github_connections").select("github_username,revoked").eq("user_id", u.user.id).maybeSingle(),
      supabase.from("project_github_links").select("repo_full_name").eq("project_id", projectId).maybeSingle(),
    ]);
    setStatus({
      connected: !!conn && !(conn as any).revoked,
      linked: !!link,
      username: (conn as any)?.github_username,
      repo: (link as any)?.repo_full_name,
    });
  };

  useEffect(() => { refresh(); }, [projectId]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type !== "ghoauth_success" && event.data?.type !== "ghoauth_error") return;
      if (event.data.type === "ghoauth_error") {
        toast({ title: "GitHub connection failed", description: event.data.message, variant: "destructive" });
      }
      refresh();
      setLoading(false);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [projectId]);

  const connect = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("github-oauth-start", {
        body: { return_to: window.location.href },
      });
      if (error || !data?.url) throw new Error(error?.message || data?.error || "OAuth not configured");
      const popup = window.open(data.url, "gh-oauth", "width=720,height=820");
      const timer = setInterval(() => {
        if (popup?.closed) {
          clearInterval(timer);
          refresh();
          setLoading(false);
        }
      }, 800);
    } catch (e: any) {
      toast({ title: "GitHub setup needed", description: e.message, variant: "destructive" });
      setLoading(false);
    }
  };

  const label = !status ? "GitHub" : status.linked ? "GitHub ✓" : status.connected ? "Link repo" : "Connect GitHub";
  const tone = status?.linked ? "outline" : "ghost";

  return (
    <Button
      variant={tone as any}
      size="sm"
      onClick={status?.linked ? () => window.open(`https://github.com/${status.repo}`, "_blank") : connect}
      disabled={loading}
      className="active:scale-95 gap-1.5"
      title={status?.linked ? `Open ${status.repo}` : "Connect GitHub to push your code"}
    >
      {loading ? <Loader2 size={14} className="animate-spin" /> : <GitBranch size={14} />}
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );
}