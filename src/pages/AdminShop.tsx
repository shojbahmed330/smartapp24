import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Plus, Trash2, Pencil, Package as PkgIcon, CreditCard, ListChecks, Users, Receipt, Tag, BarChart3, ShieldCheck } from "lucide-react";
import { UserManagement } from "@/components/admin/UserManagement";
import { CreditTransactionsLog } from "@/components/admin/CreditTransactionsLog";
import { PromoCodesManager } from "@/components/admin/PromoCodesManager";
import { AnalyticsDashboard } from "@/components/admin/AnalyticsDashboard";
import { OrdersManager } from "@/components/admin/OrdersManager";
import { PackagesManager } from "@/components/admin/PackagesManager";
import { NotificationBell } from "@/components/NotificationBell";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useUserRole } from "@/hooks/useUserRole";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";

type Package = {
  id: string;
  name: string;
  description: string;
  price: number;
  credits: number;
  is_popular: boolean;
  is_active: boolean;
  sort_order: number;
};

type PaymentMethod = {
  id: string;
  type: "bkash" | "nagad" | "rocket" | "crypto";
  label: string;
  account_number: string;
  instructions: string;
  is_active: boolean;
};

type Order = {
  id: string;
  user_id: string;
  package_name: string;
  amount: number;
  credits: number;
  payment_method: string;
  sender_account: string;
  transaction_id: string;
  crypto_currency: string;
  status: "pending" | "approved" | "rejected";
  admin_notes: string;
  created_at: string;
};

const emptyPackage: Omit<Package, "id"> = {
  name: "",
  description: "",
  price: 0,
  credits: 0,
  is_popular: false,
  is_active: true,
  sort_order: 0,
};

const emptyMethod: Omit<PaymentMethod, "id"> = {
  type: "bkash",
  label: "",
  account_number: "",
  instructions: "",
  is_active: true,
};

const AdminShop = () => {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { isAdmin, loading: roleLoading } = useUserRole();

  const [packages, setPackages] = useState<Package[]>([]);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);

  const [editingPkg, setEditingPkg] = useState<Package | (Omit<Package, "id"> & { id?: string }) | null>(null);
  const [editingMethod, setEditingMethod] = useState<PaymentMethod | (Omit<PaymentMethod, "id"> & { id?: string }) | null>(null);
  const [reviewOrder, setReviewOrder] = useState<Order | null>(null);
  const [adminNotes, setAdminNotes] = useState("");

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth", { replace: true });
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (!roleLoading && !isAdmin && user) {
      toast.error("Admins only");
      navigate("/shop", { replace: true });
    }
  }, [roleLoading, isAdmin, user, navigate]);

  const refresh = async () => {
    const [pkg, pm, ord] = await Promise.all([
      supabase.from("packages").select("*").order("sort_order"),
      supabase.from("payment_methods").select("*").order("type"),
      supabase.from("orders").select("*").order("created_at", { ascending: false }).limit(100),
    ]);
    setPackages((pkg.data ?? []) as Package[]);
    setMethods((pm.data ?? []) as PaymentMethod[]);
    setOrders((ord.data ?? []) as Order[]);
  };

  useEffect(() => {
    if (isAdmin) refresh();
  }, [isAdmin]);

  // ----- Packages -----
  const savePackage = async () => {
    if (!editingPkg) return;
    if (!editingPkg.name.trim()) {
      toast.error("Name dorkar");
      return;
    }
    const payload = {
      name: editingPkg.name,
      description: editingPkg.description,
      price: Number(editingPkg.price),
      credits: Number(editingPkg.credits),
      is_popular: editingPkg.is_popular,
      is_active: editingPkg.is_active,
      sort_order: Number(editingPkg.sort_order),
    };
    const { error } = editingPkg.id
      ? await supabase.from("packages").update(payload).eq("id", editingPkg.id)
      : await supabase.from("packages").insert(payload);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Saved");
    setEditingPkg(null);
    refresh();
  };

  const deletePackage = async (id: string) => {
    if (!confirm("Delete this package?")) return;
    const { error } = await supabase.from("packages").delete().eq("id", id);
    if (error) toast.error(error.message);
    else {
      toast.success("Deleted");
      refresh();
    }
  };

  // ----- Methods -----
  const saveMethod = async () => {
    if (!editingMethod) return;
    if (!editingMethod.label.trim() || !editingMethod.account_number.trim()) {
      toast.error("Label & account dorkar");
      return;
    }
    const payload = {
      type: editingMethod.type,
      label: editingMethod.label,
      account_number: editingMethod.account_number,
      instructions: editingMethod.instructions,
      is_active: editingMethod.is_active,
    };
    const { error } = editingMethod.id
      ? await supabase.from("payment_methods").update(payload).eq("id", editingMethod.id)
      : await supabase.from("payment_methods").insert(payload);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Saved");
    setEditingMethod(null);
    refresh();
  };

  const deleteMethod = async (id: string) => {
    if (!confirm("Delete this method?")) return;
    const { error } = await supabase.from("payment_methods").delete().eq("id", id);
    if (error) toast.error(error.message);
    else {
      toast.success("Deleted");
      refresh();
    }
  };

  // ----- Orders -----
  const decideOrder = async (status: "approved" | "rejected") => {
    if (!reviewOrder) return;
    const { error } = await supabase
      .from("orders")
      .update({ status, admin_notes: adminNotes })
      .eq("id", reviewOrder.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(status === "approved" ? "Approved & credits added" : "Rejected");
    setReviewOrder(null);
    setAdminNotes("");
    refresh();
  };

  if (authLoading || roleLoading) {
    return (
      <div className="min-h-[100dvh] grid place-items-center bg-background text-muted-foreground">
        Checking access…
      </div>
    );
  }

  if (!isAdmin) return null;

  const pendingCount = orders.filter((o) => o.status === "pending").length;

  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      {/* Decorative gradient backdrop */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] -z-10 opacity-60"
        style={{
          background:
            "radial-gradient(60% 60% at 30% 0%, hsl(var(--primary)/0.18), transparent 60%), radial-gradient(50% 50% at 80% 10%, hsl(280 90% 60% / 0.12), transparent 70%)",
        }}
      />

      <header className="sticky top-0 z-30 backdrop-blur-xl bg-background/70 border-b border-[hsl(0_0%_100%/0.06)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="icon-sm" onClick={() => navigate("/shop")} aria-label="Back">
              <ArrowLeft size={16} />
            </Button>
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-primary to-primary/40 grid place-items-center shrink-0">
                <ShieldCheck size={14} className="text-primary-foreground" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold tracking-tight leading-none truncate">Shop Admin</div>
                <div className="text-[10px] text-muted-foreground hidden sm:block">Control center</div>
              </div>
            </div>
          </div>
          {pendingCount > 0 && (
            <Badge className="bg-amber-500/15 text-amber-300 border-amber-500/30 animate-pulse shrink-0">
              {pendingCount} pending
            </Badge>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-6 py-6 sm:py-8">
        <Tabs defaultValue="analytics">
          {/* Mobile-friendly scrollable tab strip */}
          <div className="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0 pb-1">
            <TabsList className="inline-flex w-auto h-auto p-1 bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.06)]">
              <TabsTrigger value="analytics" className="gap-1.5 whitespace-nowrap">
                <BarChart3 size={14} /> Analytics
              </TabsTrigger>
              <TabsTrigger value="orders" className="gap-1.5 whitespace-nowrap relative">
                <ListChecks size={14} /> Orders
                {pendingCount > 0 && (
                  <span className="ml-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold rounded-full bg-amber-500 text-amber-950">
                    {pendingCount}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger value="users" className="gap-1.5 whitespace-nowrap">
                <Users size={14} /> Users
              </TabsTrigger>
              <TabsTrigger value="transactions" className="gap-1.5 whitespace-nowrap">
                <Receipt size={14} /> Credits Log
              </TabsTrigger>
              <TabsTrigger value="promos" className="gap-1.5 whitespace-nowrap">
                <Tag size={14} /> Promos
              </TabsTrigger>
              <TabsTrigger value="packages" className="gap-1.5 whitespace-nowrap">
                <PkgIcon size={14} /> Packages
              </TabsTrigger>
              <TabsTrigger value="methods" className="gap-1.5 whitespace-nowrap">
                <CreditCard size={14} /> Methods
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="analytics" className="mt-6">
            <AnalyticsDashboard />
          </TabsContent>

          <TabsContent value="users" className="mt-6">
            <UserManagement />
          </TabsContent>

          <TabsContent value="transactions" className="mt-6">
            <CreditTransactionsLog />
          </TabsContent>

          <TabsContent value="promos" className="mt-6">
            <PromoCodesManager />
          </TabsContent>

          {/* Orders */}
          <TabsContent value="orders" className="mt-6">
            {orders.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground">No orders yet.</div>
            ) : (
              <div className="space-y-2">
                {orders.map((o) => (
                  <div
                    key={o.id}
                    className="flex flex-wrap items-center gap-3 p-4 rounded-lg bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)]"
                  >
                    <div className="flex-1 min-w-[200px]">
                      <div className="font-medium">{o.package_name}</div>
                      <div className="text-xs text-muted-foreground">
                        {new Date(o.created_at).toLocaleString()} · user: {o.user_id.slice(0, 8)}…
                      </div>
                      <div className="text-xs mt-1 font-mono break-all text-muted-foreground">
                        TX: {o.transaction_id || "—"}
                        {o.sender_account && ` · From: ${o.sender_account}`}
                        {o.crypto_currency && ` · ${o.crypto_currency}`}
                      </div>
                    </div>
                    <Badge variant="outline">{o.payment_method}</Badge>
                    <div className="text-sm">
                      ৳{o.amount} <span className="text-primary">/ {o.credits}c</span>
                    </div>
                    {o.status === "pending" ? (
                      <Button
                        size="sm"
                        onClick={() => {
                          setReviewOrder(o);
                          setAdminNotes("");
                        }}
                      >
                        Review
                      </Button>
                    ) : (
                      <Badge
                        variant="outline"
                        className={
                          o.status === "approved"
                            ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                            : "bg-red-500/15 text-red-300 border-red-500/30"
                        }
                      >
                        {o.status}
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* Packages */}
          <TabsContent value="packages" className="mt-6">
            <div className="flex justify-end mb-4">
              <Button onClick={() => setEditingPkg({ ...emptyPackage })} leftIcon={<Plus size={14} />}>
                New package
              </Button>
            </div>
            <div className="space-y-2">
              {packages.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center gap-3 p-4 rounded-lg bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)]"
                >
                  <div className="flex-1 min-w-[160px]">
                    <div className="font-medium flex items-center gap-2">
                      {p.name}
                      {p.is_popular && <Badge variant="outline" className="text-[10px]">popular</Badge>}
                      {!p.is_active && <Badge variant="outline" className="text-[10px]">inactive</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground">{p.description}</div>
                  </div>
                  <div className="text-sm">৳{p.price}</div>
                  <div className="text-sm text-primary">{p.credits}c</div>
                  <Button size="icon-sm" variant="ghost" onClick={() => setEditingPkg(p)}>
                    <Pencil size={14} />
                  </Button>
                  <Button size="icon-sm" variant="ghost" onClick={() => deletePackage(p.id)}>
                    <Trash2 size={14} className="text-destructive" />
                  </Button>
                </div>
              ))}
            </div>
          </TabsContent>

          {/* Methods */}
          <TabsContent value="methods" className="mt-6">
            <div className="flex justify-end mb-4">
              <Button onClick={() => setEditingMethod({ ...emptyMethod })} leftIcon={<Plus size={14} />}>
                New method
              </Button>
            </div>
            <div className="space-y-2">
              {methods.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center gap-3 p-4 rounded-lg bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)]"
                >
                  <Badge variant="outline">{m.type}</Badge>
                  <div className="flex-1 min-w-[160px]">
                    <div className="font-medium">{m.label}</div>
                    <div className="text-xs font-mono text-muted-foreground break-all">{m.account_number}</div>
                  </div>
                  {!m.is_active && <Badge variant="outline">inactive</Badge>}
                  <Button size="icon-sm" variant="ghost" onClick={() => setEditingMethod(m)}>
                    <Pencil size={14} />
                  </Button>
                  <Button size="icon-sm" variant="ghost" onClick={() => deleteMethod(m.id)}>
                    <Trash2 size={14} className="text-destructive" />
                  </Button>
                </div>
              ))}
            </div>
          </TabsContent>
        </Tabs>
      </main>

      {/* Edit package dialog */}
      <Dialog open={!!editingPkg} onOpenChange={(o) => !o && setEditingPkg(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingPkg && "id" in editingPkg && editingPkg.id ? "Edit package" : "New package"}</DialogTitle>
          </DialogHeader>
          {editingPkg && (
            <div className="space-y-3">
              <div>
                <Label className="text-xs">Name</Label>
                <Input value={editingPkg.name} onChange={(e) => setEditingPkg({ ...editingPkg, name: e.target.value })} />
              </div>
              <div>
                <Label className="text-xs">Description</Label>
                <Textarea
                  rows={2}
                  value={editingPkg.description}
                  onChange={(e) => setEditingPkg({ ...editingPkg, description: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label className="text-xs">Price (BDT)</Label>
                  <Input
                    type="number"
                    value={editingPkg.price}
                    onChange={(e) => setEditingPkg({ ...editingPkg, price: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <Label className="text-xs">Credits</Label>
                  <Input
                    type="number"
                    value={editingPkg.credits}
                    onChange={(e) => setEditingPkg({ ...editingPkg, credits: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <Label className="text-xs">Sort</Label>
                  <Input
                    type="number"
                    value={editingPkg.sort_order}
                    onChange={(e) => setEditingPkg({ ...editingPkg, sort_order: Number(e.target.value) })}
                  />
                </div>
              </div>
              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 text-sm">
                  <Switch
                    checked={editingPkg.is_popular}
                    onCheckedChange={(v) => setEditingPkg({ ...editingPkg, is_popular: v })}
                  />
                  Popular
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Switch
                    checked={editingPkg.is_active}
                    onCheckedChange={(v) => setEditingPkg({ ...editingPkg, is_active: v })}
                  />
                  Active
                </label>
              </div>
              <Button className="w-full" onClick={savePackage}>Save</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit method dialog */}
      <Dialog open={!!editingMethod} onOpenChange={(o) => !o && setEditingMethod(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingMethod && "id" in editingMethod && editingMethod.id ? "Edit method" : "New method"}</DialogTitle>
          </DialogHeader>
          {editingMethod && (
            <div className="space-y-3">
              <div>
                <Label className="text-xs">Type</Label>
                <Select
                  value={editingMethod.type}
                  onValueChange={(v) => setEditingMethod({ ...editingMethod, type: v as PaymentMethod["type"] })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bkash">bKash</SelectItem>
                    <SelectItem value="nagad">Nagad</SelectItem>
                    <SelectItem value="rocket">Rocket</SelectItem>
                    <SelectItem value="crypto">Crypto</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Label</Label>
                <Input
                  value={editingMethod.label}
                  onChange={(e) => setEditingMethod({ ...editingMethod, label: e.target.value })}
                  placeholder="e.g. bKash Personal"
                />
              </div>
              <div>
                <Label className="text-xs">Account number / Wallet</Label>
                <Input
                  value={editingMethod.account_number}
                  onChange={(e) => setEditingMethod({ ...editingMethod, account_number: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">Instructions</Label>
                <Textarea
                  rows={2}
                  value={editingMethod.instructions}
                  onChange={(e) => setEditingMethod({ ...editingMethod, instructions: e.target.value })}
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={editingMethod.is_active}
                  onCheckedChange={(v) => setEditingMethod({ ...editingMethod, is_active: v })}
                />
                Active
              </label>
              <Button className="w-full" onClick={saveMethod}>Save</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Review order dialog */}
      <Dialog open={!!reviewOrder} onOpenChange={(o) => !o && setReviewOrder(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Review order</DialogTitle>
          </DialogHeader>
          {reviewOrder && (
            <div className="space-y-3 text-sm">
              <div className="rounded-lg p-3 bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)] space-y-1">
                <div><span className="text-muted-foreground">Package:</span> {reviewOrder.package_name}</div>
                <div><span className="text-muted-foreground">Amount:</span> ৳{reviewOrder.amount} → {reviewOrder.credits} credits</div>
                <div><span className="text-muted-foreground">Method:</span> {reviewOrder.payment_method} {reviewOrder.crypto_currency && `(${reviewOrder.crypto_currency})`}</div>
                <div><span className="text-muted-foreground">From:</span> <span className="font-mono">{reviewOrder.sender_account || "—"}</span></div>
                <div className="break-all"><span className="text-muted-foreground">TX ID:</span> <span className="font-mono">{reviewOrder.transaction_id}</span></div>
                <div className="text-xs text-muted-foreground">User: {reviewOrder.user_id}</div>
              </div>
              <div>
                <Label className="text-xs">Admin notes (visible to user if rejected)</Label>
                <Textarea
                  rows={2}
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Optional"
                />
              </div>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => decideOrder("approved")} leftIcon={<Check size={14} />}>
                  Approve & credit
                </Button>
                <Button
                  className="flex-1"
                  variant="destructive"
                  onClick={() => decideOrder("rejected")}
                  leftIcon={<X size={14} />}
                >
                  Reject
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminShop;
