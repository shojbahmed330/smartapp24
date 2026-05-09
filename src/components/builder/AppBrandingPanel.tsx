// App branding panel — shown inside BuildAPKDialog ("Branding" tab).
// Lets the user customize app name, package id, version, logo (512x512 PNG)
// and optional splash. Logo / splash are uploaded directly to the private
// 'app-branding' Storage bucket; the resulting paths are saved on the
// app_branding row via the branding-config edge function.

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Image as ImageIcon, Loader2, Upload, Palette, Package, Trash2 } from "lucide-react";

type Branding = {
  app_name: string;
  package_id: string;
  version_name: string;
  version_code: number;
  logo_path: string | null;
  splash_path: string | null;
  splash_bg_color: string;
  adaptive_bg_color: string;
};

type Props = { projectId: string };

export function AppBrandingPanel({ projectId }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [splashUrl, setSplashUrl] = useState<string | null>(null);
  const [form, setForm] = useState<Branding>({
    app_name: "", package_id: "", version_name: "1.0.0", version_code: 1,
    logo_path: null, splash_path: null,
    splash_bg_color: "#FFFFFF", adaptive_bg_color: "#FFFFFF",
  });
  const logoInput = useRef<HTMLInputElement>(null);
  const splashInput = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.functions.invoke(
      `branding-config?projectId=${projectId}`,
      { method: "GET" as any },
    );
    if (error) toast.error(error.message);
    const b = (data as any)?.branding;
    const def = (data as any)?.defaults ?? {};
    setForm({
      app_name: b?.app_name ?? def.app_name ?? "",
      package_id: b?.package_id ?? def.package_id ?? "",
      version_name: b?.version_name ?? "1.0.0",
      version_code: b?.version_code ?? 1,
      logo_path: b?.logo_path ?? null,
      splash_path: b?.splash_path ?? null,
      splash_bg_color: b?.splash_bg_color ?? "#FFFFFF",
      adaptive_bg_color: b?.adaptive_bg_color ?? "#FFFFFF",
    });
    setLogoUrl((data as any)?.logo_url ?? null);
    setSplashUrl((data as any)?.splash_url ?? null);
    setLoading(false);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [projectId]);

  const uploadAsset = async (file: File, kind: "logo" | "splash") => {
    if (!file.type.startsWith("image/")) return toast.error("Image files only");
    if (file.size > 10 * 1024 * 1024) return toast.error("Max 10MB");
    const { data: ud } = await supabase.auth.getUser();
    if (!ud.user) return toast.error("Sign in first");

    // Auto-square + resize logos to 512×512 PNG, downscale splashes to ≤2048px.
    // Guarantees Android won't reject odd sizes and Play Store icon meets spec.
    let blob: Blob;
    try {
      const { processImageForUpload } = await import("./imageProcess");
      const processed = await processImageForUpload(file, kind);
      blob = processed.blob;
      processed.warned.forEach((w) => toast.message(w));
    } catch (e: any) {
      return toast.error(`Could not process image: ${e?.message ?? "decode failed"}`);
    }

    const path = `${ud.user.id}/${projectId}/${kind}.png`;
    const { error } = await supabase.storage.from("app-branding").upload(path, blob, {
      upsert: true, contentType: "image/png",
    });
    if (error) return toast.error(error.message);
    setForm((f) => ({ ...f, [kind === "logo" ? "logo_path" : "splash_path"]: path }));
    const { data } = await supabase.storage.from("app-branding").createSignedUrl(path, 60 * 30);
    if (kind === "logo") setLogoUrl(data?.signedUrl ?? null);
    else setSplashUrl(data?.signedUrl ?? null);
    toast.success(`${kind === "logo" ? "Logo" : "Splash"} uploaded`);
  };

  const clearAsset = (kind: "logo" | "splash") => {
    setForm((f) => ({ ...f, [kind === "logo" ? "logo_path" : "splash_path"]: null }));
    if (kind === "logo") setLogoUrl(null); else setSplashUrl(null);
  };

  const save = async () => {
    setSaving(true);
    const { data, error } = await supabase.functions.invoke("branding-config", {
      body: { projectId, ...form },
    });
    setSaving(false);
    if (error || (data as any)?.error) {
      return toast.error((data as any)?.error ?? error?.message ?? "Failed");
    }
    toast.success("Branding saved. It will apply to your next build.");
  };

  if (loading) {
    return <div className="py-10 flex justify-center"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-5">
      {/* Identity */}
      <div className="space-y-3">
        <div>
          <Label className="text-xs flex items-center gap-1.5"><Package size={12} /> App name</Label>
          <Input value={form.app_name} maxLength={40}
            onChange={(e) => setForm({ ...form, app_name: e.target.value })}
            placeholder="My Awesome App" />
        </div>
        <div>
          <Label className="text-xs">Package ID (Play Store identifier)</Label>
          <Input value={form.package_id}
            onChange={(e) => setForm({ ...form, package_id: e.target.value.toLowerCase() })}
            placeholder="com.yourname.appname" className="font-mono text-xs" />
          <p className="text-[10px] text-muted-foreground mt-1 leading-relaxed">
            Lowercase, dot-separated (e.g. <code>com.yourname.appname</code>).
            <strong> Cannot change after Play Store upload.</strong> Search&nbsp;
            <a className="underline hover:text-foreground" target="_blank" rel="noreferrer"
              href={`https://play.google.com/store/search?q=${encodeURIComponent(form.package_id)}&c=apps`}>
              Play Store
            </a>
            &nbsp;to verify nobody else has claimed this id.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label className="text-xs">Version name</Label>
            <Input value={form.version_name}
              onChange={(e) => setForm({ ...form, version_name: e.target.value })}
              placeholder="1.0.0" />
          </div>
          <div>
            <Label className="text-xs">Version code</Label>
            <Input type="number" min={1} value={form.version_code}
              onChange={(e) => setForm({ ...form, version_code: Math.max(1, Number(e.target.value) || 1) })} />
          </div>
        </div>
      </div>

      {/* Logo */}
      <div className="space-y-2 pt-2 border-t border-border/50">
        <Label className="text-xs flex items-center gap-1.5"><ImageIcon size={12} /> App logo (512×512 PNG)</Label>
        <div className="flex items-center gap-3">
          <div className="size-16 rounded-xl border border-border/60 bg-muted/30 flex items-center justify-center overflow-hidden">
            {logoUrl
              ? <img src={logoUrl} alt="logo" className="size-full object-cover" />
              : <ImageIcon size={20} className="text-muted-foreground" />}
          </div>
          <div className="flex-1 flex flex-col gap-1.5">
            <input ref={logoInput} type="file" accept="image/png,image/jpeg" className="hidden"
              onChange={(e) => e.target.files?.[0] && uploadAsset(e.target.files[0], "logo")} />
            <Button variant="outline" size="sm" onClick={() => logoInput.current?.click()}>
              <Upload size={12} className="mr-1.5" /> Upload logo
            </Button>
            {form.logo_path && (
              <Button variant="ghost" size="sm" className="text-destructive h-7" onClick={() => clearAsset("logo")}>
                <Trash2 size={12} className="mr-1.5" /> Remove
              </Button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Label className="text-[10px] text-muted-foreground flex items-center gap-1"><Palette size={10} /> Adaptive icon background</Label>
          <input type="color" value={form.adaptive_bg_color}
            onChange={(e) => setForm({ ...form, adaptive_bg_color: e.target.value.toUpperCase() })}
            className="size-6 rounded border border-border/60 cursor-pointer" />
          <span className="text-[10px] font-mono text-muted-foreground">{form.adaptive_bg_color}</span>
        </div>
      </div>

      {/* Splash */}
      <div className="space-y-2 pt-2 border-t border-border/50">
        <Label className="text-xs flex items-center gap-1.5"><ImageIcon size={12} /> Splash screen (optional)</Label>
        <div className="flex items-center gap-3">
          <div className="size-16 rounded-xl border border-border/60 bg-muted/30 flex items-center justify-center overflow-hidden"
            style={{ background: form.splash_bg_color }}>
            {splashUrl
              ? <img src={splashUrl} alt="splash" className="size-full object-contain" />
              : <ImageIcon size={20} className="text-muted-foreground" />}
          </div>
          <div className="flex-1 flex flex-col gap-1.5">
            <input ref={splashInput} type="file" accept="image/png,image/jpeg" className="hidden"
              onChange={(e) => e.target.files?.[0] && uploadAsset(e.target.files[0], "splash")} />
            <Button variant="outline" size="sm" onClick={() => splashInput.current?.click()}>
              <Upload size={12} className="mr-1.5" /> Upload splash
            </Button>
            {form.splash_path && (
              <Button variant="ghost" size="sm" className="text-destructive h-7" onClick={() => clearAsset("splash")}>
                <Trash2 size={12} className="mr-1.5" /> Remove
              </Button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Label className="text-[10px] text-muted-foreground flex items-center gap-1"><Palette size={10} /> Splash background</Label>
          <input type="color" value={form.splash_bg_color}
            onChange={(e) => setForm({ ...form, splash_bg_color: e.target.value.toUpperCase() })}
            className="size-6 rounded border border-border/60 cursor-pointer" />
          <span className="text-[10px] font-mono text-muted-foreground">{form.splash_bg_color}</span>
        </div>
      </div>

      <Button className="w-full" onClick={save} disabled={saving}>
        {saving ? <><Loader2 size={14} className="animate-spin mr-1.5" /> Saving…</> : "Save branding"}
      </Button>
    </div>
  );
}
