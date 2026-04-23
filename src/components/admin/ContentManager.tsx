import { useEffect, useMemo, useState } from "react";
import { Plus, Pencil, Trash2, Megaphone, HelpCircle, Eye, EyeOff, Calendar, Sparkles, Info, AlertTriangle, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

// ============== Types ==============
type Announcement = {
  id: string;
  title: string;
  body: string;
  variant: "info" | "success" | "warning" | "promo" | "danger";
  link_url: string;
  link_label: string;
  is_active: boolean;
  starts_at: string;
  expires_at: string | null;
  sort_order: number;
};

type Faq = {
  id: string;
  question: string;
  answer: string;
  category: string;
  is_active: boolean;
  sort_order: number;
};

type EditAnn = Partial<Announcement> & { _new?: boolean };
type EditFaq = Partial<Faq> & { _new?: boolean };

const VARIANT_OPTIONS = [
  { value: "info", label: "Info", icon: <Info size={12} className="text-sky-300" /> },
  { value: "success", label: "Success", icon: <CheckCircle2 size={12} className="text-emerald-300" /> },
  { value: "warning", label: "Warning", icon: <AlertTriangle size={12} className="text-amber-300" /> },
  { value: "danger", label: "Danger", icon: <AlertTriangle size={12} className="text-red-300" /> },
  { value: "promo", label: "Promo", icon: <Sparkles size={12} className="text-fuchsia-300" /> },
];

const VARIANT_BADGE: Record<string, string> = {
  info: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  success: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  warning: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  danger: "bg-red-500/15 text-red-300 border-red-500/30",
  promo: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30",
};

const toLocalInput = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  const local = new Date(d.getTime() - off * 60000);
  return local.toISOString().slice(0, 16);
};
const fromLocalInput = (val: string): string | null => {
  if (!val) return null;
  return new Date(val).toISOString();
};

// ============== Component ==============
export const ContentManager = () => {
  const [tab, setTab] = useState<"announcements" | "faqs">("announcements");

  // Announcements
  const [anns, setAnns] = useState<Announcement[]>([]);
  const [editAnn, setEditAnn] = useState<EditAnn | null>(null);

  // FAQs
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const [editFaq, setEditFaq] = useState<EditFaq | null>(null);

  const refresh = async () => {
    const [{ data: a }, { data: f }] = await Promise.all([
      (supabase as any).from("announcements").select("*").order("sort_order", { ascending: true }).order("created_at", { ascending: false }),
      (supabase as any).from("faqs").select("*").order("category", { ascending: true }).order("sort_order", { ascending: true }),
    ]);
    setAnns((a ?? []) as Announcement[]);
    setFaqs((f ?? []) as Faq[]);
  };

  useEffect(() => {
    refresh();
  }, []);

  // ---------- Announcement actions ----------
  const newAnn = () =>
    setEditAnn({
      _new: true,
      title: "",
      body: "",
      variant: "promo",
      link_url: "",
      link_label: "",
      is_active: true,
      starts_at: new Date().toISOString(),
      expires_at: null,
      sort_order: 0,
    });

  const saveAnn = async () => {
    if (!editAnn) return;
    if (!editAnn.title?.trim()) return toast.error("Title required");
    const payload = {
      title: editAnn.title,
      body: editAnn.body ?? "",
      variant: editAnn.variant ?? "info",
      link_url: editAnn.link_url ?? "",
      link_label: editAnn.link_label ?? "",
      is_active: editAnn.is_active ?? true,
      starts_at: editAnn.starts_at ?? new Date().toISOString(),
      expires_at: editAnn.expires_at ?? null,
      sort_order: editAnn.sort_order ?? 0,
    };
    const q = editAnn._new
      ? (supabase as any).from("announcements").insert(payload)
      : (supabase as any).from("announcements").update(payload).eq("id", editAnn.id);
    const { error } = await q;
    if (error) return toast.error(error.message);
    toast.success("Saved");
    setEditAnn(null);
    refresh();
  };

  const removeAnn = async (id: string) => {
    if (!confirm("Delete this announcement?")) return;
    const { error } = await (supabase as any).from("announcements").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Deleted");
    refresh();
  };

  const toggleAnnActive = async (a: Announcement) => {
    const { error } = await (supabase as any)
      .from("announcements")
      .update({ is_active: !a.is_active })
      .eq("id", a.id);
    if (error) return toast.error(error.message);
    refresh();
  };

  // ---------- FAQ actions ----------
  const newFaq = () =>
    setEditFaq({ _new: true, question: "", answer: "", category: "general", is_active: true, sort_order: 0 });

  const saveFaq = async () => {
    if (!editFaq) return;
    if (!editFaq.question?.trim() || !editFaq.answer?.trim())
      return toast.error("Question & answer required");
    const payload = {
      question: editFaq.question,
      answer: editFaq.answer,
      category: editFaq.category || "general",
      is_active: editFaq.is_active ?? true,
      sort_order: editFaq.sort_order ?? 0,
    };
    const q = editFaq._new
      ? (supabase as any).from("faqs").insert(payload)
      : (supabase as any).from("faqs").update(payload).eq("id", editFaq.id);
    const { error } = await q;
    if (error) return toast.error(error.message);
    toast.success("Saved");
    setEditFaq(null);
    refresh();
  };

  const removeFaq = async (id: string) => {
    if (!confirm("Delete this FAQ?")) return;
    const { error } = await (supabase as any).from("faqs").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Deleted");
    refresh();
  };

  const toggleFaqActive = async (f: Faq) => {
    const { error } = await (supabase as any).from("faqs").update({ is_active: !f.is_active }).eq("id", f.id);
    if (error) return toast.error(error.message);
    refresh();
  };

  // ---------- Stats ----------
  const stats = useMemo(() => {
    const now = new Date();
    const liveAnn = anns.filter(
      (a) => a.is_active && new Date(a.starts_at) <= now && (!a.expires_at || new Date(a.expires_at) > now),
    ).length;
    const activeFaq = faqs.filter((f) => f.is_active).length;
    return { liveAnn, totalAnn: anns.length, activeFaq, totalFaq: faqs.length };
  }, [anns, faqs]);

  return (
    <div className="space-y-6">
      <Tabs value={tab} onValueChange={(v) => setTab(v as "announcements" | "faqs")}>
        <TabsList className="w-full sm:w-auto overflow-x-auto">
          <TabsTrigger value="announcements" className="gap-1.5 flex-1 sm:flex-none">
            <Megaphone size={14} /> <span className="hidden xs:inline">Announcements</span><span className="xs:hidden">News</span>
            <Badge variant="outline" className="ml-1 text-[10px]">{stats.liveAnn}/{stats.totalAnn}</Badge>
          </TabsTrigger>
          <TabsTrigger value="faqs" className="gap-1.5 flex-1 sm:flex-none">
            <HelpCircle size={14} /> FAQs
            <Badge variant="outline" className="ml-1 text-[10px]">{stats.activeFaq}/{stats.totalFaq}</Badge>
          </TabsTrigger>
        </TabsList>

        {/* ============= ANNOUNCEMENTS ============= */}
        <TabsContent value="announcements" className="mt-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs sm:text-sm text-muted-foreground">
              Shop page e top e dekhabe — schedule, expiry, variant set kora jay.
            </p>
            <Button onClick={newAnn} leftIcon={<Plus size={14} />} className="shrink-0 w-full sm:w-auto">
              <span className="sm:inline">New<span className="hidden sm:inline"> announcement</span></span>
            </Button>
          </div>

          {anns.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[hsl(0_0%_100%/0.1)] p-10 text-center text-sm text-muted-foreground">
              <Megaphone size={28} className="mx-auto mb-3 opacity-50" />
              Kono announcement nei. "EID offer 50% off" ei rokom kichu post korun.
            </div>
          ) : (
            <div className="space-y-2">
              {anns.map((a) => {
                const now = new Date();
                const live =
                  a.is_active &&
                  new Date(a.starts_at) <= now &&
                  (!a.expires_at || new Date(a.expires_at) > now);
                const expired = a.expires_at && new Date(a.expires_at) <= now;
                const scheduled = new Date(a.starts_at) > now;
                return (
                  <div
                    key={a.id}
                    className="flex flex-col sm:flex-row sm:items-start gap-3 p-4 rounded-lg bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)]"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <Badge className={VARIANT_BADGE[a.variant] ?? VARIANT_BADGE.info}>
                          {a.variant}
                        </Badge>
                        {live && (
                          <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
                            ● Live
                          </Badge>
                        )}
                        {!a.is_active && <Badge variant="outline">Disabled</Badge>}
                        {expired && <Badge variant="outline" className="text-red-300 border-red-500/30">Expired</Badge>}
                        {scheduled && a.is_active && (
                          <Badge variant="outline" className="text-sky-300 border-sky-500/30">Scheduled</Badge>
                        )}
                      </div>
                      <div className="font-semibold">{a.title}</div>
                      {a.body && (
                        <div className="text-sm text-muted-foreground mt-1 line-clamp-2 whitespace-pre-wrap">{a.body}</div>
                      )}
                      <div className="flex flex-wrap gap-3 mt-2 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Calendar size={11} />
                          From {new Date(a.starts_at).toLocaleString()}
                        </span>
                        {a.expires_at && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar size={11} />
                            Until {new Date(a.expires_at).toLocaleString()}
                          </span>
                        )}
                        {a.link_url && <span className="truncate max-w-[200px]">→ {a.link_url}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button size="icon-sm" variant="ghost" onClick={() => toggleAnnActive(a)} aria-label="Toggle active">
                        {a.is_active ? <Eye size={14} /> : <EyeOff size={14} className="text-muted-foreground" />}
                      </Button>
                      <Button size="icon-sm" variant="ghost" onClick={() => setEditAnn(a)} aria-label="Edit">
                        <Pencil size={14} />
                      </Button>
                      <Button size="icon-sm" variant="ghost" onClick={() => removeAnn(a.id)} aria-label="Delete">
                        <Trash2 size={14} className="text-destructive" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ============= FAQs ============= */}
        <TabsContent value="faqs" className="mt-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs sm:text-sm text-muted-foreground">Shop page e bottom e dekhabe. Category diye group hobe.</p>
            <Button onClick={newFaq} leftIcon={<Plus size={14} />} className="shrink-0 w-full sm:w-auto">New FAQ</Button>
          </div>

          {faqs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[hsl(0_0%_100%/0.1)] p-10 text-center text-sm text-muted-foreground">
              <HelpCircle size={28} className="mx-auto mb-3 opacity-50" />
              Kono FAQ nei. Common questions add korun.
            </div>
          ) : (
            <div className="space-y-2">
              {faqs.map((f) => (
                <div
                  key={f.id}
                  className="flex flex-col sm:flex-row sm:items-start gap-3 p-4 rounded-lg bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)]"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <Badge variant="outline" className="text-[10px] uppercase">{f.category}</Badge>
                      {!f.is_active && <Badge variant="outline">Hidden</Badge>}
                    </div>
                    <div className="font-medium">{f.question}</div>
                    <div className="text-sm text-muted-foreground mt-1 line-clamp-2 whitespace-pre-wrap">
                      {f.answer}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button size="icon-sm" variant="ghost" onClick={() => toggleFaqActive(f)} aria-label="Toggle">
                      {f.is_active ? <Eye size={14} /> : <EyeOff size={14} className="text-muted-foreground" />}
                    </Button>
                    <Button size="icon-sm" variant="ghost" onClick={() => setEditFaq(f)} aria-label="Edit">
                      <Pencil size={14} />
                    </Button>
                    <Button size="icon-sm" variant="ghost" onClick={() => removeFaq(f.id)} aria-label="Delete">
                      <Trash2 size={14} className="text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* ============= ANNOUNCEMENT DIALOG ============= */}
      <Dialog open={!!editAnn} onOpenChange={(o) => !o && setEditAnn(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editAnn?._new ? "New announcement" : "Edit announcement"}</DialogTitle>
          </DialogHeader>
          {editAnn && (
            <div className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
              <div>
                <Label className="text-xs">Title</Label>
                <Input
                  value={editAnn.title ?? ""}
                  onChange={(e) => setEditAnn({ ...editAnn, title: e.target.value })}
                  placeholder="EID offer — 50% off all packages 🎉"
                />
              </div>
              <div>
                <Label className="text-xs">Body (optional)</Label>
                <Textarea
                  rows={3}
                  value={editAnn.body ?? ""}
                  onChange={(e) => setEditAnn({ ...editAnn, body: e.target.value })}
                  placeholder="Use code EID50 at checkout. Limited time only."
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Variant</Label>
                  <Select
                    value={editAnn.variant ?? "info"}
                    onValueChange={(v) => setEditAnn({ ...editAnn, variant: v as Announcement["variant"] })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {VARIANT_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          <span className="inline-flex items-center gap-2">{o.icon}{o.label}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Sort order</Label>
                  <Input
                    type="number"
                    value={editAnn.sort_order ?? 0}
                    onChange={(e) => setEditAnn({ ...editAnn, sort_order: parseInt(e.target.value) || 0 })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Link URL (optional)</Label>
                  <Input
                    value={editAnn.link_url ?? ""}
                    onChange={(e) => setEditAnn({ ...editAnn, link_url: e.target.value })}
                    placeholder="/shop or https://…"
                  />
                </div>
                <div>
                  <Label className="text-xs">Link label</Label>
                  <Input
                    value={editAnn.link_label ?? ""}
                    onChange={(e) => setEditAnn({ ...editAnn, link_label: e.target.value })}
                    placeholder="Claim now"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Starts at</Label>
                  <Input
                    type="datetime-local"
                    value={toLocalInput(editAnn.starts_at)}
                    onChange={(e) => setEditAnn({ ...editAnn, starts_at: fromLocalInput(e.target.value) ?? new Date().toISOString() })}
                  />
                </div>
                <div>
                  <Label className="text-xs">Expires at (optional)</Label>
                  <Input
                    type="datetime-local"
                    value={toLocalInput(editAnn.expires_at)}
                    onChange={(e) => setEditAnn({ ...editAnn, expires_at: fromLocalInput(e.target.value) })}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm pt-1">
                <Switch
                  checked={editAnn.is_active ?? true}
                  onCheckedChange={(v) => setEditAnn({ ...editAnn, is_active: v })}
                />
                Active
              </label>
              <Button className="w-full" onClick={saveAnn}>Save announcement</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ============= FAQ DIALOG ============= */}
      <Dialog open={!!editFaq} onOpenChange={(o) => !o && setEditFaq(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editFaq?._new ? "New FAQ" : "Edit FAQ"}</DialogTitle>
          </DialogHeader>
          {editFaq && (
            <div className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
              <div>
                <Label className="text-xs">Question</Label>
                <Input
                  value={editFaq.question ?? ""}
                  onChange={(e) => setEditFaq({ ...editFaq, question: e.target.value })}
                  placeholder="How long does order approval take?"
                />
              </div>
              <div>
                <Label className="text-xs">Answer</Label>
                <Textarea
                  rows={5}
                  value={editFaq.answer ?? ""}
                  onChange={(e) => setEditFaq({ ...editFaq, answer: e.target.value })}
                  placeholder="Usually within 1-2 hours during business hours…"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Category</Label>
                  <Input
                    value={editFaq.category ?? "general"}
                    onChange={(e) => setEditFaq({ ...editFaq, category: e.target.value })}
                    placeholder="general, payment, credits…"
                  />
                </div>
                <div>
                  <Label className="text-xs">Sort order</Label>
                  <Input
                    type="number"
                    value={editFaq.sort_order ?? 0}
                    onChange={(e) => setEditFaq({ ...editFaq, sort_order: parseInt(e.target.value) || 0 })}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm pt-1">
                <Switch
                  checked={editFaq.is_active ?? true}
                  onCheckedChange={(v) => setEditFaq({ ...editFaq, is_active: v })}
                />
                Visible to users
              </label>
              <Button className="w-full" onClick={saveFaq}>Save FAQ</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
