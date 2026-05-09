// Publish dialog — gives the user a one-stop view of where the current
// project lives on the web. Shows the live preview URL with copy/open
// shortcuts, lets them set a custom domain, and toggle between Production
// and Preview environments. Each environment has its own row in
// `project_publish_configs` so settings are independent.

import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Globe,
  Copy,
  ExternalLink,
  Rocket,
  Loader2,
  Check,
  CircleDot,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  projectName: string;
}

type Env = "production" | "preview";

interface Config {
  id?: string;
  custom_domain: string;
  is_published: boolean;
  last_published_at: string | null;
  notes: string;
}

const EMPTY_CONFIG: Config = {
  custom_domain: "",
  is_published: false,
  last_published_at: null,
  notes: "",
};

const previewBaseUrl = (projectId: string, env: Env) => {
  const slug = projectId.slice(0, 8);
  return env === "production"
    ? `https://${slug}.smartapp24.app`
    : `https://${slug}-preview.smartapp24.app`;
};

export const PublishDialog = ({ open, onOpenChange, projectId, projectName }: Props) => {
  const [env, setEnv] = useState<Env>("production");
  const [configs, setConfigs] = useState<Record<Env, Config>>({
    production: { ...EMPTY_CONFIG },
    preview: { ...EMPTY_CONFIG },
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [copied, setCopied] = useState(false);

  const cfg = configs[env];
  const liveUrl = useMemo(
    () => cfg.custom_domain.trim() ? `https://${cfg.custom_domain.replace(/^https?:\/\//, "")}` : previewBaseUrl(projectId, env),
    [cfg.custom_domain, projectId, env],
  );

  // Load both env configs on open
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from("project_publish_configs")
        .select("id, environment, custom_domain, is_published, last_published_at, notes")
        .eq("project_id", projectId);
      if (!cancelled) {
        if (error) toast.error(error.message);
        const next = { production: { ...EMPTY_CONFIG }, preview: { ...EMPTY_CONFIG } };
        for (const row of data ?? []) {
          const e = row.environment as Env;
          if (e === "production" || e === "preview") {
            next[e] = {
              id: row.id,
              custom_domain: row.custom_domain ?? "",
              is_published: !!row.is_published,
              last_published_at: row.last_published_at,
              notes: row.notes ?? "",
            };
          }
        }
        setConfigs(next);
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, projectId]);

  const updateField = <K extends keyof Config>(field: K, value: Config[K]) => {
    setConfigs((prev) => ({ ...prev, [env]: { ...prev[env], [field]: value } }));
  };

  const persist = async (overrides?: Partial<Config>) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      toast.error("Sign in required");
      return null;
    }
    const merged: Config = { ...cfg, ...(overrides ?? {}) };
    const payload = {
      project_id: projectId,
      user_id: user.id,
      environment: env,
      custom_domain: merged.custom_domain.trim(),
      is_published: merged.is_published,
      last_published_at: merged.last_published_at,
      notes: merged.notes,
    };
    const { data, error } = await supabase
      .from("project_publish_configs")
      .upsert(payload, { onConflict: "project_id,environment" })
      .select("id")
      .single();
    if (error) {
      toast.error(error.message);
      return null;
    }
    setConfigs((prev) => ({ ...prev, [env]: { ...merged, id: data?.id ?? merged.id } }));
    return data?.id;
  };

  const handleSave = async () => {
    setSaving(true);
    const id = await persist();
    setSaving(false);
    if (id) toast.success("Settings saved");
  };

  const handlePublish = async () => {
    setPublishing(true);
    const ts = new Date().toISOString();
    const id = await persist({ is_published: true, last_published_at: ts });
    setPublishing(false);
    if (id) toast.success(`Published to ${env}`, { description: liveUrl });
  };

  const handleUnpublish = async () => {
    setPublishing(true);
    const id = await persist({ is_published: false });
    setPublishing(false);
    if (id) toast.message("Unpublished", { description: `${env} is now offline` });
  };

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(liveUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Rocket size={16} className="text-primary" />
            Publish {projectName}
          </DialogTitle>
          <DialogDescription>
            Manage where your app goes live and which domain it serves from.
          </DialogDescription>
        </DialogHeader>

        {/* Environment toggle */}
        <div className="flex items-center rounded-lg border border-border p-1 text-xs">
          {(["production", "preview"] as Env[]).map((e) => {
            const active = env === e;
            const live = configs[e].is_published;
            return (
              <button
                key={e}
                type="button"
                onClick={() => setEnv(e)}
                className={cn(
                  "flex-1 flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 capitalize transition active:scale-95",
                  active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <CircleDot
                  size={11}
                  className={cn(live ? "text-emerald-500" : "opacity-40", active && "text-current")}
                />
                {e}
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="py-8 grid place-items-center text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : (
          <div className="space-y-4">
            {/* Live URL preview card */}
            <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Current URL
                </Label>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium",
                    cfg.is_published
                      ? "bg-emerald-500/15 text-emerald-600"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  <span className={cn("h-1.5 w-1.5 rounded-full", cfg.is_published ? "bg-emerald-500" : "bg-muted-foreground")} />
                  {cfg.is_published ? "Live" : "Offline"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Globe size={13} className="text-muted-foreground shrink-0" />
                <code className="flex-1 text-xs font-mono truncate">{liveUrl}</code>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 p-0"
                  onClick={copyUrl}
                  title="Copy URL"
                >
                  {copied ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 p-0"
                  onClick={() => window.open(liveUrl, "_blank", "noopener")}
                  title="Open in new tab"
                >
                  <ExternalLink size={13} />
                </Button>
              </div>
              {cfg.last_published_at && (
                <p className="text-[10px] text-muted-foreground">
                  Last published {new Date(cfg.last_published_at).toLocaleString()}
                </p>
              )}
            </div>

            {/* Custom domain */}
            <div className="space-y-1.5">
              <Label htmlFor="custom-domain" className="text-xs">Custom domain</Label>
              <Input
                id="custom-domain"
                placeholder="example.com"
                value={cfg.custom_domain}
                onChange={(e) => updateField("custom_domain", e.target.value)}
                className="h-9 text-sm"
              />
              <p className="text-[10px] text-muted-foreground leading-snug">
                Point an A record to <code className="font-mono">185.158.133.1</code> and add
                a TXT <code className="font-mono">_lovable</code> record to verify ownership.
              </p>
            </div>

            {/* Auto-publish toggle */}
            <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
              <div>
                <Label className="text-xs">Auto-deploy on changes</Label>
                <p className="text-[10px] text-muted-foreground">
                  Re-publish this environment whenever the agent ships a change.
                </p>
              </div>
              <Switch
                checked={cfg.is_published && env === "preview"}
                onCheckedChange={(v) => updateField("is_published", v)}
                aria-label="Auto-deploy"
              />
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          {cfg.is_published && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleUnpublish}
              disabled={publishing}
              className="mr-auto text-destructive hover:text-destructive"
            >
              Unpublish
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={handleSave} disabled={saving || loading}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
          </Button>
          <Button size="sm" onClick={handlePublish} disabled={publishing || loading}>
            {publishing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <>
                <Rocket size={13} className="mr-1.5" />
                {cfg.is_published ? "Re-publish" : "Publish"}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
