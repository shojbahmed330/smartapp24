import { useEffect, useState } from "react";
import { Github as GithubIcon } from "lucide-react";
import { Hammer, Loader2, Download, CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useActiveBuild, useBuildLive } from "@/hooks/useAppBuilds";
import { cn } from "@/lib/utils";

interface Props {
  projectId: string;
}

export function ShipActions({ projectId }: Props) {
  return (
    <>
      <GithubButton projectId={projectId} />
      <BuildApkButton projectId={projectId} />
    </>
  );
}

/* ───────────────────────── GitHub ───────────────────────── */
function GithubButton({ projectId }: { projectId: string }) {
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

  const connect = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("github-oauth-start", {
        body: { return_to: window.location.href },
      });
      if (error || !data?.url) throw new Error(error?.message || data?.error || "OAuth not configured");
      const popup = window.open(data.url, "gh-oauth", "width=720,height=820");
      const t = setInterval(() => {
        if (popup?.closed) { clearInterval(t); refresh(); setLoading(false); }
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
      {loading ? <Loader2 size={14} className="animate-spin" /> : <Github size={14} />}
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );
}

/* ───────────────────────── Build APK ───────────────────────── */
function BuildApkButton({ projectId }: { projectId: string }) {
  const { activeBuild } = useActiveBuild(projectId);
  const [open, setOpen] = useState(false);
  const [trigBuildId, setTrigBuildId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const watchId = trigBuildId ?? activeBuild?.id ?? null;
  const { build, steps } = useBuildLive(watchId);

  const start = async () => {
    setStarting(true);
    try {
      const { data, error } = await supabase.functions.invoke("trigger-build", {
        body: { projectId, platform: "android", signingMode: "debug" },
      });
      if (error || data?.error) throw new Error(error?.message || data?.error);
      setTrigBuildId(data.buildId);
      toast({ title: "Build started", description: "Compiling your Android APK…" });
    } catch (e: any) {
      toast({ title: "Build failed to start", description: e.message, variant: "destructive" });
    } finally {
      setStarting(false);
    }
  };

  const isBuilding = !!build && ["queued", "preparing", "building", "uploading"].includes(build.status);

  return (
    <>
      <Button
        variant={isBuilding ? "default" : "outline"}
        size="sm"
        onClick={() => setOpen(true)}
        className="active:scale-95 gap-1.5"
      >
        {isBuilding ? <Loader2 size={14} className="animate-spin" /> : <Hammer size={14} />}
        <span className="hidden sm:inline">{isBuilding ? "Building…" : "Build APK"}</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Hammer size={16} /> Android APK Build</DialogTitle>
            <DialogDescription>
              Compile your project into an installable Android APK via GitHub Actions.
            </DialogDescription>
          </DialogHeader>

          {!build && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                A debug-signed APK will be built and made available for download. Typically takes 4–8 minutes.
              </p>
              <Button onClick={start} disabled={starting} className="w-full active:scale-95">
                {starting ? <Loader2 size={14} className="animate-spin mr-2" /> : <Hammer size={14} className="mr-2" />}
                Start build
              </Button>
            </div>
          )}

          {build && (
            <div className="space-y-2">
              <ul className="space-y-1.5 text-sm">
                {steps.map((s) => (
                  <li key={s.id} className="flex items-center gap-2">
                    {s.status === "done" ? <CheckCircle2 size={14} className="text-primary" />
                      : s.status === "running" ? <Loader2 size={14} className="animate-spin text-primary" />
                      : s.status === "failed" ? <XCircle size={14} className="text-destructive" />
                      : <span className="size-3.5 rounded-full border border-border" />}
                    <span className={cn(
                      s.status === "done" && "text-foreground",
                      s.status === "running" && "font-medium",
                      s.status === "pending" && "text-muted-foreground",
                      s.status === "failed" && "text-destructive",
                    )}>{s.label}</span>
                  </li>
                ))}
              </ul>
              {build.status === "ready" && build.download_url && (
                <Button asChild className="w-full mt-3 active:scale-95">
                  <a href={build.download_url} target="_blank" rel="noreferrer">
                    <Download size={14} className="mr-2" /> Download APK
                  </a>
                </Button>
              )}
              {build.status === "failed" && (
                <div className="text-xs text-destructive border border-destructive/30 bg-destructive/5 rounded p-2">
                  {build.error_message ?? "Build failed. Check logs."}
                </div>
              )}
              {isBuilding && (
                <p className="text-xs text-muted-foreground">You can close this dialog — the build keeps running.</p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
