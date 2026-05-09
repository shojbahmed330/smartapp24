// Step-by-step Play Console upload guide. Shown after a successful release
// build. Tells the user exactly what to do with the .aab they just generated.

import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CheckCircle2, ExternalLink, Copy, Download, ChevronRight, ChevronLeft, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  appName: string;
  packageId: string;
  versionName: string;
  versionCode: number;
  aabUrl: string | null;
  apkUrl: string | null;
  keystoreSha1: string | null;
};

const STEPS = [
  { title: "Download your AAB", body: "download" },
  { title: "Create a Play Console app", body: "create" },
  { title: "Upload AAB to Internal testing", body: "upload" },
  { title: "Fill store listing", body: "listing" },
  { title: "Submit for review", body: "submit" },
] as const;

export function PlayStoreGuideModal({
  open, onOpenChange, appName, packageId, versionName, versionCode, aabUrl, apkUrl, keystoreSha1,
}: Props) {
  const [step, setStep] = useState(0);
  const total = STEPS.length;
  const current = STEPS[step];

  const copy = (txt: string, label: string) => {
    navigator.clipboard.writeText(txt);
    toast.success(`${label} copied`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <div className="bg-gradient-to-br from-emerald-500/15 via-transparent to-transparent px-6 pt-6 pb-4 border-b border-border/50">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-emerald-500/15 flex items-center justify-center">
                <ShieldCheck size={20} className="text-emerald-500" />
              </div>
              <div>
                <DialogTitle className="text-base">Submit to Google Play</DialogTitle>
                <DialogDescription className="text-xs">
                  Step {step + 1} of {total} — {current.title}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        {/* Progress dots */}
        <div className="px-6 pt-4">
          <div className="flex gap-1.5">
            {STEPS.map((_, i) => (
              <div key={i} className={cn(
                "h-1 flex-1 rounded-full transition-colors",
                i <= step ? "bg-emerald-500" : "bg-muted",
              )} />
            ))}
          </div>
        </div>

        <div className="px-6 py-5 max-h-[55vh] overflow-y-auto text-sm space-y-4">
          {/* Step content */}
          {current.body === "download" && (
            <div className="space-y-3">
              <p className="text-muted-foreground text-xs">
                Play Store accepts <strong>.aab</strong> (Android App Bundle), not .apk. Your build produced both — use the AAB for submission.
              </p>
              <div className="rounded-lg border border-border/60 bg-muted/30 p-3 space-y-2">
                {aabUrl ? (
                  <Button asChild className="w-full" size="sm">
                    <a href={aabUrl} target="_blank" rel="noreferrer">
                      <Download size={14} className="mr-1.5" /> Download {appName}.aab
                    </a>
                  </Button>
                ) : (
                  <p className="text-xs text-amber-600">AAB not available yet — wait for build to finish.</p>
                )}
                {apkUrl && (
                  <Button asChild variant="outline" className="w-full" size="sm">
                    <a href={apkUrl} target="_blank" rel="noreferrer">
                      <Download size={14} className="mr-1.5" /> Also download signed .apk (for sideload testing)
                    </a>
                  </Button>
                )}
              </div>
              {keystoreSha1 && (
                <div className="rounded-lg border border-border/60 bg-muted/20 p-2.5 text-[11px]">
                  <div className="text-muted-foreground mb-1">Signing certificate fingerprint (SHA-1):</div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 font-mono break-all">{keystoreSha1}</code>
                    <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => copy(keystoreSha1, "SHA-1")}>
                      <Copy size={11} />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {current.body === "create" && (
            <div className="space-y-3">
              <ol className="list-decimal pl-5 space-y-2 text-xs">
                <li>Go to <a className="text-primary underline" href="https://play.google.com/console" target="_blank" rel="noreferrer">Google Play Console</a> and sign in (one-time $25 developer fee if new).</li>
                <li>Click <strong>Create app</strong>.</li>
                <li>Fill in the form using the values below.</li>
              </ol>
              <div className="rounded-lg border border-border/60 bg-muted/30 p-3 space-y-2 text-xs">
                <Field label="App name" value={appName} onCopy={() => copy(appName, "App name")} />
                <Field label="Package name" value={packageId} mono onCopy={() => copy(packageId, "Package id")} />
                <Field label="App or game" value="App" />
                <Field label="Free or paid" value="Free" />
              </div>
              <p className="text-[10px] text-muted-foreground">
                ⚠ Package name <strong>cannot be changed later</strong>. Make sure it matches what you've configured in Branding.
              </p>
            </div>
          )}

          {current.body === "upload" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Start with <strong>Internal testing</strong> — it's the fastest way to get your app live (a few hours review).
              </p>
              <ol className="list-decimal pl-5 space-y-2 text-xs">
                <li>In the left sidebar, open <strong>Testing → Internal testing</strong>.</li>
                <li>Click <strong>Create new release</strong>.</li>
                <li>If prompted, opt in to <strong>Play App Signing</strong> (recommended — Google manages your distribution key).</li>
                <li>Drag &amp; drop your <code className="px-1 rounded bg-muted">.aab</code> file into the upload area.</li>
                <li>Add a release name (e.g. <code className="px-1 rounded bg-muted">{versionName} ({versionCode})</code>) and release notes.</li>
                <li>Click <strong>Save</strong> → <strong>Review release</strong> → <strong>Start rollout</strong>.</li>
              </ol>
            </div>
          )}

          {current.body === "listing" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                In the sidebar, complete every item under <strong>"Set up your app"</strong>:
              </p>
              <ul className="space-y-1.5 text-xs">
                {[
                  "App access (full access — no login wall)",
                  "Ads (declare if you show ads)",
                  "Content rating (questionnaire)",
                  "Target audience and content",
                  "Data safety (what user data you collect)",
                  "Privacy policy URL",
                  "Store listing — short + full description, screenshots (min 2), 512×512 icon, feature graphic 1024×500",
                ].map((it) => (
                  <li key={it} className="flex items-start gap-2">
                    <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-muted-foreground" />
                    <span>{it}</span>
                  </li>
                ))}
              </ul>
              <p className="text-[10px] text-muted-foreground">
                💡 You can reuse the same icon you uploaded in the Branding tab — just resize to 512×512.
              </p>
            </div>
          )}

          {current.body === "submit" && (
            <div className="space-y-3">
              <p className="text-xs">Once every dashboard checkbox is green:</p>
              <ol className="list-decimal pl-5 space-y-2 text-xs">
                <li>Go back to <strong>Internal testing → Releases</strong>.</li>
                <li>Click <strong>Send for review</strong>.</li>
                <li>Review usually takes <strong>a few hours to 3 days</strong>.</li>
                <li>Once approved, share the <strong>opt-in link</strong> with testers, or promote to <strong>Production</strong> from the same release page.</li>
              </ol>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs flex items-start gap-2">
                <CheckCircle2 size={14} className="text-emerald-500 mt-0.5 shrink-0" />
                <span>For future updates, increment the version (we do this automatically) and rebuild — Play Store will diff and roll out the new build.</span>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-border/50 px-6 py-3 flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
            <ChevronLeft size={14} className="mr-1" /> Back
          </Button>
          <span className="text-[11px] text-muted-foreground">{step + 1} / {total}</span>
          {step < total - 1 ? (
            <Button size="sm" onClick={() => setStep((s) => s + 1)}>
              Next <ChevronRight size={14} className="ml-1" />
            </Button>
          ) : (
            <Button size="sm" onClick={() => onOpenChange(false)}>
              Done <CheckCircle2 size={14} className="ml-1" />
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, value, mono, onCopy }: { label: string; value: string; mono?: boolean; onCopy?: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted-foreground w-28 shrink-0">{label}</span>
      <code className={cn("flex-1 truncate", mono && "font-mono")}>{value}</code>
      {onCopy && (
        <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={onCopy}>
          <Copy size={11} />
        </Button>
      )}
    </div>
  );
}
