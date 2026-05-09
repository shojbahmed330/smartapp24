import { useEffect, useMemo, useRef, useState } from "react";
import { m, AnimatePresence } from "framer-motion";
import { Smartphone, Download, Loader2, CheckCircle2, XCircle, Circle, ExternalLink, Copy, RotateCw, ShieldCheck, Palette, AlertTriangle } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useBuildLive } from "@/hooks/useAppBuilds";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { celebrate } from "@/lib/celebrate";
import { KeystoreSetup } from "./KeystoreSetup";
import { AppBrandingPanel } from "./AppBrandingPanel";
import { PlayStoreGuideModal } from "./PlayStoreGuideModal";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  projectId: string;
  // Optional: if provided, dialog binds to this existing build instead of
  // showing the "Start build" screen. Used when reopening from the live badge.
  initialBuildId?: string | null;
  // Notify parent of the active build id so a floating badge can track it.
  onBuildIdChange?: (id: string | null) => void;
};

export function BuildAPKDialog({ open, onOpenChange, projectId, initialBuildId, onBuildIdChange }: Props) {
  const [buildId, setBuildId] = useState<string | null>(initialBuildId ?? null);
  const [starting, setStarting] = useState(false);
  const [signingMode, setSigningMode] = useState<"debug" | "release">("debug");
  const [tab, setTab] = useState<"build" | "branding" | "signing">("build");
  const [playGuideOpen, setPlayGuideOpen] = useState(false);
  const { build, steps } = useBuildLive(buildId);

  // Keep local state in sync with parent-supplied id (e.g. user reopens dialog
  // for an in-flight build via the floating badge).
  useEffect(() => {
    if (initialBuildId && initialBuildId !== buildId) setBuildId(initialBuildId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBuildId]);

  // Notify parent whenever our tracked id changes (start, reset, etc.)
  useEffect(() => {
    onBuildIdChange?.(buildId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildId]);

  // Reset *only* the starting flag on close; keep buildId so the badge stays
  // bound to the in-flight build. We only clear buildId when the build is
  // terminal (ready/failed/cancelled) and the user closes the dialog.
  useEffect(() => {
    if (!open) {
      setStarting(false);
      const terminal = build?.status === "ready" || build?.status === "failed" || build?.status === "cancelled";
      if (terminal) setBuildId(null);
    }
  }, [open, build?.status]);

  const startBuild = async () => {
    // Pre-flight gate: block release builds until the user has downloaded
    // their keystore backup at least once. Losing the .jks = forever locked
    // out of Play Store updates, so we force acknowledgement.
    if (signingMode === "release") {
      const { isBackupAcked } = await import("./keystoreBackupAck");
      const { data } = await supabase.functions.invoke("keystore-info", { method: "GET" as any });
      const sha1 = (data as any)?.sha1 ?? null;
      // sha1 may be null on first-ever release build (keystore generated inside the
      // GH Action). In that case we just warn and let the build proceed; the user
      // will be re-prompted next time, when sha1 exists.
      if (sha1 && !isBackupAcked(sha1)) {
        toast.error("Download your keystore backup first", {
          description: "Go to the Signing tab and click 'Download keystore backup'. This is your only way to update the app on Play Store.",
          duration: 7000,
        });
        setTab("signing");
        return;
      }
    }
    setStarting(true);
    try {
      const { data, error } = await supabase.functions.invoke("trigger-build", {
        body: { projectId, platform: "android", signingMode },
      });

      // FunctionsHttpError: payload still arrives in `error.context` for non-2xx.
      // We surface 409 (concurrent_limit) by binding to the existing in-flight
      // build so the user sees its progress instead of being stuck on a toast.
      const payload: any = data ?? (error as any)?.context?.body ?? null;
      let body: any = payload;
      if (payload && typeof payload === "string") {
        try { body = JSON.parse(payload); } catch { /* ignore */ }
      } else if (payload instanceof ReadableStream || payload?.getReader) {
        try {
          const text = await new Response(payload as any).text();
          body = JSON.parse(text);
        } catch { /* ignore */ }
      }

      if (body?.error === "concurrent_limit") {
        const active = (body.active_builds ?? []).find((b: any) => b.project_id === projectId)
          ?? body.active_builds?.[0];
        toast.warning(body.message ?? "Build already in progress", {
          description: active ? "Showing the running build instead." : undefined,
          duration: 4000,
        });
        if (active?.id) setBuildId(active.id);
        return;
      }

      if (error) throw error;
      if (body?.error) throw new Error(body.error);
      setBuildId(body?.build_id ?? (data as any)?.build_id);
      toast.success("Build started on GitHub Actions");
    } catch (e: any) {
      toast.error(e?.message ?? "Could not start build");
    } finally {
      setStarting(false);
    }
  };

  const isFailed = build?.status === "failed" || build?.status === "cancelled";
  // GitHub Actions artifacts auto-expire after 30 days. We surface this in the
  // UI so users aren't surprised by a dead link, and offer a one-click rebuild.
  const ARTIFACT_TTL_DAYS = 30;
  const finishedAt = build?.finished_at ? new Date(build.finished_at).getTime() : null;
  const expiresAt = finishedAt ? finishedAt + ARTIFACT_TTL_DAYS * 86400_000 : null;
  const now = Date.now();
  const isExpired = !!expiresAt && now > expiresAt;
  const daysLeft = expiresAt ? Math.max(0, Math.ceil((expiresAt - now) / 86400_000)) : null;
  const isReady = build?.status === "ready" && !!build.download_url && !isExpired;

  // Confetti on first transition to ready state
  const celebratedRef = useRef(false);
  useEffect(() => {
    if (isReady && !celebratedRef.current) {
      celebratedRef.current = true;
      celebrate("build");
    }
    if (!open) celebratedRef.current = false;
  }, [isReady, open]);
  const overallProgress = useMemo(() => {
    if (!steps.length) return 0;
    const done = steps.filter((s) => s.status === "done").length;
    return Math.round((done / steps.length) * 100);
  }, [steps]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <div className="bg-gradient-to-br from-primary/15 via-transparent to-transparent px-6 pt-6 pb-4 border-b border-border/50">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-primary/15 flex items-center justify-center">
                <Smartphone size={20} className="text-primary" />
              </div>
              <div>
                <DialogTitle className="text-base">Build Android APK</DialogTitle>
                <DialogDescription className="text-xs">
                  Compile your project into an installable .apk via GitHub Actions
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="px-6 py-5 max-h-[65vh] overflow-y-auto">
          <Tabs value={tab} onValueChange={(v) => setTab(v as any)} className="mb-4">
            <TabsList className="grid grid-cols-3 w-full">
              <TabsTrigger value="build"><Smartphone size={14} className="mr-1.5" />Build</TabsTrigger>
              <TabsTrigger value="branding"><Palette size={14} className="mr-1.5" />Branding</TabsTrigger>
              <TabsTrigger value="signing"><ShieldCheck size={14} className="mr-1.5" />Signing</TabsTrigger>
            </TabsList>
            <TabsContent value="branding" className="mt-4">
              <AppBrandingPanel projectId={projectId} />
            </TabsContent>
            <TabsContent value="signing" className="mt-4">
              <KeystoreSetup />
            </TabsContent>
            <TabsContent value="build" className="mt-4 space-y-4">
              {!buildId && !starting && (
                <>
                  <div className="rounded-lg border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground space-y-1">
                    <p>• Build runs on our central GitHub Actions runner.</p>
                    <p>• Typical time: <span className="text-foreground font-medium">3–6 minutes</span>.</p>
                    <p>• You'll get a direct download link + QR code when done.</p>
                  </div>
                  <div className="flex gap-2 p-1 rounded-lg bg-muted/40 border border-border/60">
                    <button
                      onClick={() => setSigningMode("debug")}
                      className={cn("flex-1 text-xs py-1.5 rounded-md transition-colors active:scale-95",
                        signingMode === "debug" ? "bg-background shadow-sm font-medium" : "text-muted-foreground")}
                    >Test APK (debug)</button>
                    <button
                      onClick={() => setSigningMode("release")}
                      className={cn("flex-1 text-xs py-1.5 rounded-md transition-colors active:scale-95 flex items-center justify-center gap-1",
                        signingMode === "release" ? "bg-background shadow-sm font-medium" : "text-muted-foreground")}
                    ><ShieldCheck size={12} /> Play Store (signed APK + AAB)</button>
                  </div>
                  {signingMode === "release" && (
                    <p className="text-[11px] text-muted-foreground -mt-2">
                      Requires a keystore — set one up in the Signing tab first.
                    </p>
                  )}
                  <Button onClick={startBuild} className="w-full" size="lg">
                    <Smartphone size={16} className="mr-2" />
                    {signingMode === "release" ? "Build signed APK + AAB" : "Start Android build"}
                  </Button>
                </>
              )}
            </TabsContent>
          </Tabs>


          {(buildId || starting) && (
            <div className="space-y-5">
              {/* Progress bar */}
              <div>
                <div className="flex items-center justify-between text-xs text-muted-foreground mb-1.5">
                  <span className="font-mono">
                    {build?.status?.toUpperCase() ?? "STARTING"}
                  </span>
                  <span>{overallProgress}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <m.div
                    className={cn(
                      "h-full rounded-full",
                      isFailed ? "bg-destructive" : isReady ? "bg-emerald-500" : "bg-primary",
                    )}
                    initial={{ width: 0 }}
                    animate={{ width: `${overallProgress}%` }}
                    transition={{ duration: 0.4 }}
                  />
                </div>
              </div>

              {/* Steps timeline */}
              <ol className="space-y-2.5">
                {steps.map((s) => (
                  <StepRow key={s.id} step={s} />
                ))}
                {!steps.length && (
                  <li className="text-xs text-muted-foreground flex items-center gap-2">
                    <Loader2 size={14} className="animate-spin" /> Queueing on GitHub…
                  </li>
                )}
              </ol>

              {/* GitHub run link */}
              {build?.github_run_url && (
                <a
                  href={build.github_run_url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  <ExternalLink size={12} /> View live logs on GitHub
                </a>
              )}

              {/* Failed */}
              {isFailed && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-destructive">
                    <XCircle size={16} /> Build failed
                  </div>
                  {build?.error_message && (
                    <p className="text-xs text-destructive/90 font-mono whitespace-pre-wrap break-words">
                      {build.error_message.slice(0, 400)}
                    </p>
                  )}
                  <Button size="sm" variant="outline" onClick={() => { setBuildId(null); startBuild(); }}>
                    <RotateCw size={14} className="mr-1.5" /> Retry build
                  </Button>
                </div>
              )}

              {/* Ready: download + QR */}
              <AnimatePresence>
                {isReady && build?.download_url && (
                  <m.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-4"
                  >
                    <div className="flex items-center gap-2 text-sm font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 size={16} /> APK ready!
                    </div>

                    <div className="flex flex-col sm:flex-row gap-4 items-center">
                      <div className="bg-white p-2 rounded-lg shrink-0">
                        <QRCodeSVG value={build.download_url} size={120} level="M" />
                      </div>
                      <div className="flex-1 space-y-2 w-full">
                        <p className="text-xs text-muted-foreground">
                          Scan with your phone to install, or download below.
                        </p>
                        {build.file_size_bytes && (
                          <p className="text-xs text-muted-foreground">
                            Size: {(build.file_size_bytes / (1024 * 1024)).toFixed(1)} MB
                          </p>
                        )}
                        {daysLeft !== null && (
                          <p className={cn(
                            "text-xs",
                            daysLeft <= 3 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground",
                          )}>
                            Link expires in {daysLeft} day{daysLeft === 1 ? "" : "s"}
                          </p>
                        )}
                        <div className="flex gap-2">
                          <Button asChild size="sm" className="flex-1">
                            <a href={build.download_url} target="_blank" rel="noreferrer">
                              <Download size={14} className="mr-1.5" /> Download
                            </a>
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              navigator.clipboard.writeText(build.download_url!);
                              toast.success("Link copied");
                            }}
                          >
                            <Copy size={14} />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </m.div>
                )}
              </AnimatePresence>

              {/* Play Store AAB — only shown for signed release builds */}
              {isReady && build?.signing_mode === "release" && build.aab_download_url && (
                <m.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3"
                >
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <ShieldCheck size={16} className="text-primary" />
                    Play Store bundle (.aab) ready
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Use this Android App Bundle to publish on Google Play. The .apk above is for sideload testing only.
                  </p>
                  <div className="flex gap-2">
                    <Button asChild size="sm" variant="outline" className="flex-1">
                      <a href={build.aab_download_url} target="_blank" rel="noreferrer">
                        <Download size={14} className="mr-1.5" /> Download .aab
                      </a>
                    </Button>
                    <Button size="sm" className="flex-1" onClick={() => setPlayGuideOpen(true)}>
                      Submit to Play Store <ExternalLink size={12} className="ml-1.5" />
                    </Button>
                  </div>
                  <div className="text-[10px] text-muted-foreground font-mono">
                    v{build.version_name} ({build.version_code}) • {build.package_id}
                  </div>
                </m.div>
              )}

              {/* Release build but AAB missing — bundleRelease failed in GitHub Actions */}
              {isReady && build?.signing_mode === "release" && !build?.aab_download_url && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-amber-600 dark:text-amber-400">
                    <AlertTriangle size={14} /> AAB generation failed
                  </div>
                  <p className="text-xs text-muted-foreground">
                    The signed APK above works for sideload, but Play Store needs an .aab.
                    Rebuild and check the GitHub log if it persists — most often a Gradle plugin mismatch.
                  </p>
                  {build?.github_run_url && (
                    <a href={build.github_run_url} target="_blank" rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                      <ExternalLink size={11} /> Open GitHub log
                    </a>
                  )}
                </div>
              )}

              {/* Expired: GitHub Actions artifacts vanish after 30 days */}
              {build?.status === "ready" && isExpired && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-amber-600 dark:text-amber-400">
                    <XCircle size={16} /> Download link expired
                  </div>
                  <p className="text-xs text-muted-foreground">
                    GitHub Actions keeps APK artifacts for {ARTIFACT_TTL_DAYS} days. Rebuild to get a fresh download link &amp; QR code.
                  </p>
                  <Button size="sm" onClick={() => { setBuildId(null); startBuild(); }} disabled={starting}>
                    <RotateCw size={14} className="mr-1.5" /> Rebuild APK
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
      {build && (
        <PlayStoreGuideModal
          open={playGuideOpen}
          onOpenChange={setPlayGuideOpen}
          appName={build.app_name}
          packageId={build.package_id}
          versionName={build.version_name}
          versionCode={build.version_code}
          aabUrl={build.aab_download_url}
          apkUrl={build.download_url}
          keystoreSha1={build.keystore_sha1}
        />
      )}
    </Dialog>
  );
}

function StepRow({ step }: { step: { step_key: string; label: string; status: string; detail: string | null } }) {
  const Icon =
    step.status === "done" ? CheckCircle2 :
    step.status === "failed" ? XCircle :
    step.status === "running" ? Loader2 : Circle;

  const color =
    step.status === "done" ? "text-emerald-500" :
    step.status === "failed" ? "text-destructive" :
    step.status === "running" ? "text-primary" : "text-muted-foreground/50";

  return (
    <li className="flex items-start gap-2.5 text-sm">
      <Icon size={15} className={cn("mt-0.5 shrink-0", color, step.status === "running" && "animate-spin")} />
      <div className="flex-1 min-w-0">
        <div className={cn("text-xs", step.status === "pending" ? "text-muted-foreground" : "text-foreground")}>
          {step.label}
        </div>
        {step.detail && (
          <div className="text-[10px] font-mono text-muted-foreground mt-0.5 truncate">
            {step.detail}
          </div>
        )}
      </div>
    </li>
  );
}
