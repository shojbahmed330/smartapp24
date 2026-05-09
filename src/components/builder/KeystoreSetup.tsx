// Keystore setup + status panel for the BuildAPKDialog "Signing" tab.
// First-time users fill the form; afterwards they see fingerprints +
// a backup-download button. Deletion is intentionally hidden behind a
// confirm because losing the key permanently locks the Play Store app.

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Download, Loader2, ShieldCheck, KeyRound, Trash2, AlertTriangle } from "lucide-react";
import { isBackupAcked, markBackupAcked } from "./keystoreBackupAck";

type Info = {
  exists: boolean; status?: string; alias?: string;
  sha1?: string | null; sha256?: string | null;
  generated_at?: string | null; full_name?: string;
  org_name?: string; country?: string; validity_years?: number;
  download_url?: string | null;
};

export function KeystoreSetup() {
  const [info, setInfo] = useState<Info | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    alias: "app", storePassword: "", keyPassword: "",
    fullName: "", orgName: "", country: "US", validityYears: 30,
  });

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.functions.invoke("keystore-info", { method: "GET" as any });
    if (error) toast.error(error.message);
    setInfo(data as Info);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (form.storePassword.length < 6) return toast.error("Store password must be ≥6 chars");
    if (!form.fullName.trim()) return toast.error("Owner name required");
    setSaving(true);
    const { data, error } = await supabase.functions.invoke("keystore-init", {
      body: { ...form, keyPassword: form.keyPassword || form.storePassword },
    });
    setSaving(false);
    if (error || (data as any)?.error) return toast.error((data as any)?.error ?? error?.message ?? "Failed");
    toast.success("Keystore saved. It will be generated on your next release build.");
    load();
  };

  const remove = async () => {
    if (!confirm("Delete keystore? Play Store apps signed with this key cannot be updated again. Make sure you have a backup.")) return;
    const { error } = await supabase.functions.invoke("keystore-info", { method: "DELETE" as any });
    if (error) return toast.error(error.message);
    toast.success("Keystore deleted");
    load();
  };

  if (loading) return <div className="p-6 flex justify-center"><Loader2 className="animate-spin" size={20} /></div>;

  if (info?.exists && info.status === "ready") {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-medium text-emerald-600 dark:text-emerald-400">
            <ShieldCheck size={16} /> Keystore ready — Play Store builds enabled
          </div>
          <div className="grid grid-cols-1 gap-1 text-xs text-muted-foreground font-mono">
            <div>alias: <span className="text-foreground">{info.alias}</span></div>
            {info.sha1 && <div className="break-all">SHA-1: <span className="text-foreground">{info.sha1}</span></div>}
            {info.sha256 && <div className="break-all">SHA-256: <span className="text-foreground">{info.sha256}</span></div>}
            <div>owner: <span className="text-foreground">{info.full_name} · {info.org_name} · {info.country}</span></div>
          </div>
        </div>
        <div className="flex gap-2">
          {info.download_url && (
            <Button asChild size="sm" variant="outline" className="flex-1"
              onClick={() => { markBackupAcked(info.sha1); setTimeout(load, 100); }}>
              <a href={info.download_url} target="_blank" rel="noreferrer">
                <Download size={14} className="mr-1.5" /> Download keystore backup
              </a>
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={remove} className="text-destructive">
            <Trash2 size={14} />
          </Button>
        </div>
        {!isBackupAcked(info.sha1) ? (
          <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive flex gap-2">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>
              <strong>Backup not yet downloaded.</strong> If you lose this keystore, your Play Store app
              can never be updated again — Google requires the same key for every release. Click "Download keystore backup"
              and store the .jks file somewhere safe (password manager, cloud drive).
            </span>
          </div>
        ) : (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs text-emerald-700 dark:text-emerald-400 flex gap-2">
            <ShieldCheck size={14} className="shrink-0 mt-0.5" />
            <span>Backup downloaded. Keep at least 2 copies in different places — losing this key permanently locks Play Store updates.</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground flex gap-2">
        <KeyRound size={14} className="shrink-0 mt-0.5" />
        <span>Configure once — every release build will be signed with this key. Play Store requires the same key for all updates.</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Alias" v={form.alias} onChange={(v) => setForm({ ...form, alias: v })} />
        <Field label="Validity (years)" v={String(form.validityYears)} onChange={(v) => setForm({ ...form, validityYears: Number(v) || 30 })} />
        <Field label="Store password" type="password" v={form.storePassword} onChange={(v) => setForm({ ...form, storePassword: v })} />
        <Field label="Key password (optional)" type="password" v={form.keyPassword} onChange={(v) => setForm({ ...form, keyPassword: v })} />
        <Field label="Owner full name" v={form.fullName} onChange={(v) => setForm({ ...form, fullName: v })} />
        <Field label="Organization" v={form.orgName} onChange={(v) => setForm({ ...form, orgName: v })} />
        <Field label="Country (2-letter)" v={form.country} onChange={(v) => setForm({ ...form, country: v.toUpperCase().slice(0, 2) })} />
      </div>
      <Button onClick={save} disabled={saving} className="w-full">
        {saving ? <Loader2 className="animate-spin mr-2" size={14} /> : <ShieldCheck size={14} className="mr-2" />}
        Save keystore config
      </Button>
    </div>
  );
}

function Field({ label, v, onChange, type }: { label: string; v: string; onChange: (v: string) => void; type?: string }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input type={type} value={v} onChange={(e) => onChange(e.target.value)} className="h-8 text-xs" />
    </div>
  );
}
