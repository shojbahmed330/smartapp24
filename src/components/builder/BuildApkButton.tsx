import { useState } from "react";
import { Hammer, Loader2, FlaskConical, Package, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useActiveBuild, useBuildLive } from "@/hooks/useAppBuilds";
import { BuildProgressPanel } from "./BuildProgressPanel";

type BuildTarget = "apk-debug" | "apk-release" | "aab-release";

const TARGETS: Array<{
  id: BuildTarget;
  icon: typeof FlaskConical;
  title: string;
  desc: string;
  badge: string;
}> = [
  {
    id: "apk-debug",
    icon: FlaskConical,
    title: "Test APK",
    desc: "Quick build for sideloading & testing on your phone. No keystore needed.",
    badge: "Fastest",
  },
  {
    id: "apk-release",
    icon: Package,
    title: "Release APK",
    desc: "Signed APK to share outside Play Store (website, WhatsApp, etc.). Needs keystore.",
    badge: "Shareable",
  },
  {
    id: "aab-release",
    icon: Store,
    title: "Play Store Bundle (AAB)",
    desc: "Signed .aab file to upload to Google Play Console. Cannot be installed directly. Needs keystore.",
    badge: "Play Store",
  },
];

export function BuildApkButton({ projectId }: { projectId: string }) {
  const { activeBuild, refresh: refreshActiveBuild } = useActiveBuild(projectId);
  const [open, setOpen] = useState(false);
  const [trigBuildId, setTrigBuildId] = useState<string | null>(null);
  const [starting, setStarting] = useState<BuildTarget | null>(null);

  const watchId = trigBuildId ?? activeBuild?.id ?? null;
  const { build, steps } = useBuildLive(watchId);
  const isBuilding = !!build && ["queued", "preparing", "building", "uploading"].includes(build.status);

  const start = async (buildTarget: BuildTarget) => {
    setStarting(buildTarget);
    try {
      const { data, error } = await supabase.functions.invoke("trigger-build", {
        body: { projectId, platform: "android", buildTarget },
      });
      if (error || data?.error) throw new Error(error?.message || data?.error);
      const buildId = data?.build_id ?? data?.buildId;
      if (!buildId) throw new Error("Build started, but no build ID returned");
      setTrigBuildId(buildId);
      refreshActiveBuild();
      const label = TARGETS.find((t) => t.id === buildTarget)?.title ?? "Build";
      toast({ title: `${label} started`, description: "Compiling on GitHub Actions…" });
    } catch (e: any) {
      toast({ title: "Build failed to start", description: e.message, variant: "destructive" });
    } finally {
      setStarting(null);
    }
  };

  return (
    <>
      <Button variant={isBuilding ? "default" : "outline"} size="sm" onClick={() => setOpen(true)} className="active:scale-95 gap-1.5">
        {isBuilding ? <Loader2 size={14} className="animate-spin" /> : <Hammer size={14} />}
        <span className="hidden sm:inline">{isBuilding ? "Building…" : "Build"}</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Hammer size={16} /> Build for Android</DialogTitle>
            <DialogDescription>Choose what kind of Android artifact to compile.</DialogDescription>
          </DialogHeader>

          {!build && (
            <div className="space-y-2">
              {TARGETS.map((t) => {
                const Icon = t.icon;
                const isLoading = starting === t.id;
                const disabled = !!starting;
                return (
                  <button
                    key={t.id}
                    onClick={() => start(t.id)}
                    disabled={disabled}
                    className="w-full text-left rounded-lg border border-border bg-card hover:bg-accent disabled:opacity-60 disabled:cursor-not-allowed transition-colors p-3 flex items-start gap-3 active:scale-[0.99]"
                  >
                    <div className="shrink-0 mt-0.5 size-9 rounded-md bg-muted flex items-center justify-center">
                      {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Icon size={16} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm">{t.title}</span>
                        <span className="text-[10px] uppercase tracking-wide rounded-sm bg-secondary text-secondary-foreground px-1.5 py-0.5">{t.badge}</span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">{t.desc}</p>
                    </div>
                  </button>
                );
              })}
              <p className="text-[11px] text-muted-foreground pt-1">Typical build time: 4–8 minutes. You can close this dialog — the build keeps running.</p>
            </div>
          )}

          {build && <BuildProgressPanel build={build} steps={steps} />}
          {isBuilding && <p className="text-xs text-muted-foreground">Dialog close korleo build background e cholbe.</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
