import { useState } from "react";
import { Hammer, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useActiveBuild, useBuildLive } from "@/hooks/useAppBuilds";
import { BuildProgressPanel } from "./BuildProgressPanel";

export function BuildApkButton({ projectId }: { projectId: string }) {
  const { activeBuild, refresh: refreshActiveBuild } = useActiveBuild(projectId);
  const [open, setOpen] = useState(false);
  const [trigBuildId, setTrigBuildId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const watchId = trigBuildId ?? activeBuild?.id ?? null;
  const { build, steps } = useBuildLive(watchId);
  const isBuilding = !!build && ["queued", "preparing", "building", "uploading"].includes(build.status);

  const start = async () => {
    setStarting(true);
    try {
      const { data, error } = await supabase.functions.invoke("trigger-build", {
        body: { projectId, platform: "android", signingMode: "debug" },
      });
      if (error || data?.error) throw new Error(error?.message || data?.error);
      const buildId = data?.build_id ?? data?.buildId;
      if (!buildId) throw new Error("Build started, but no build ID returned");
      setTrigBuildId(buildId);
      refreshActiveBuild();
      toast({ title: "Build started", description: "Compiling your Android APK…" });
    } catch (e: any) {
      toast({ title: "Build failed to start", description: e.message, variant: "destructive" });
    } finally {
      setStarting(false);
    }
  };

  return (
    <>
      <Button variant={isBuilding ? "default" : "outline"} size="sm" onClick={() => setOpen(true)} className="active:scale-95 gap-1.5">
        {isBuilding ? <Loader2 size={14} className="animate-spin" /> : <Hammer size={14} />}
        <span className="hidden sm:inline">{isBuilding ? "Building…" : "Build APK"}</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Hammer size={16} /> Android APK Build</DialogTitle>
            <DialogDescription>Compile your project into an installable Android APK via GitHub Actions.</DialogDescription>
          </DialogHeader>

          {!build && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">A debug-signed APK will be built and made available for download. Typically takes 4–8 minutes.</p>
              <Button onClick={start} disabled={starting} className="w-full active:scale-95">
                {starting ? <Loader2 size={14} className="animate-spin mr-2" /> : <Hammer size={14} className="mr-2" />}
                Start build
              </Button>
            </div>
          )}

          {build && <BuildProgressPanel build={build} steps={steps} />}
          {isBuilding && <p className="text-xs text-muted-foreground">Dialog close korleo build background e cholbe.</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}