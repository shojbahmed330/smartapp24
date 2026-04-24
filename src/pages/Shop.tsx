import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, Check, Sparkles, ShieldCheck, Coins, Clock, History } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useCredits } from "@/hooks/useCredits";
import { useUserRole } from "@/hooks/useUserRole";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { UserMenu } from "@/components/UserMenu";
import { NotificationBell } from "@/components/NotificationBell";
import { UserInvoices } from "@/components/UserInvoices";
import { AnnouncementsBar } from "@/components/AnnouncementsBar";
import { FaqSection } from "@/components/FaqSection";
import { TiltCard } from "@/components/shop/TiltCard";
import { AnimatedCounter } from "@/components/shop/AnimatedCounter";
import { PaymentMethodPicker } from "@/components/shop/PaymentMethodPicker";
import { PromoInput, type AppliedPromo } from "@/components/shop/PromoInput";
import { OrderConfirmation, type ConfirmationData } from "@/components/shop/OrderConfirmation";
import { PaymentLogo } from "@/components/shop/PaymentLogo";

type Package = {
  id: string;
  name: string;
  description: string;
  price: number;
  credits: number;
  is_popular: boolean;
};

type PaymentMethod = {
  id: string;
  type: "bkash" | "nagad" | "rocket" | "crypto";
  label: string;
  account_number: string;
  instructions: string;
};

type Order = {
  id: string;
  package_name: string;
  amount: number;
  credits: number;
  payment_method: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  admin_notes: string;
};

const METHOD_META: Record<PaymentMethod["type"], { label: string; color: string }> = {
  bkash: { label: "bKash", color: "bg-pink-500/15 text-pink-300 border-pink-500/30" },
  nagad: { label: "Nagad", color: "bg-orange-500/15 text-orange-300 border-orange-500/30" },
  rocket: { label: "Rocket", color: "bg-purple-500/15 text-purple-300 border-purple-500/30" },
  crypto: { label: "Crypto", color: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
};

const STATUS_META: Record<Order["status"], { label: string; cls: string }> = {
  pending: { label: "Pending", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  approved: { label: "Approved", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  rejected: { label: "Rejected", cls: "bg-red-500/15 text-red-300 border-red-500/30" },
};

const Shop = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { balance, totalPurchased } = useCredits();
  const { isAdmin } = useUserRole();

  const [packages, setPackages] = useState<Package[]>([]);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  const [selected, setSelected] = useState<Package | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(null);
  const [senderAccount, setSenderAccount] = useState("");
  const [transactionId, setTransactionId] = useState("");
  const [cryptoCurrency, setCryptoCurrency] = useState("USDT");
  const [submitting, setSubmitting] = useState(false);

  // Promo state
  const [promoInput, setPromoInput] = useState("");
  const [promoApplied, setPromoApplied] = useState<{
    code: string;
    discount: number;
    bonus: number;
    final: number;
  } | null>(null);
  const [promoChecking, setPromoChecking] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth", { replace: true });
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const [pkg, pm, ord] = await Promise.all([
        supabase.from("packages").select("*").eq("is_active", true).order("sort_order"),
        supabase.from("payment_methods").select("*").eq("is_active", true).order("type"),
        supabase
          .from("orders")
          .select("id, package_name, amount, credits, payment_method, status, created_at, admin_notes")
          .order("created_at", { ascending: false })
          .limit(20),
      ]);
      setPackages((pkg.data ?? []) as Package[]);
      setMethods((pm.data ?? []) as PaymentMethod[]);
      setOrders((ord.data ?? []) as Order[]);
      setLoading(false);
    })();
  }, [user]);

  const methodsForSelection = useMemo(() => methods, [methods]);

  const closeDialog = () => {
    setSelected(null);
    setSelectedMethod(null);
    setSenderAccount("");
    setTransactionId("");
    setCryptoCurrency("USDT");
    setPromoInput("");
    setPromoApplied(null);
  };

  const applyPromo = async () => {
    if (!selected) return;
    const code = promoInput.trim();
    if (!code) return;
    setPromoChecking(true);
    const { data, error } = await supabase.rpc("validate_promo", {
      _code: code,
      _package_id: selected.id,
      _amount: selected.price,
    });
    setPromoChecking(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    const row = (data ?? [])[0] as { promo_id: string | null; discount_amount: number; bonus_credits: number; final_amount: number; message: string } | undefined;
    if (!row || !row.promo_id) {
      toast.error(row?.message ?? "Invalid code");
      return;
    }
    setPromoApplied({
      code: code.toUpperCase(),
      discount: Number(row.discount_amount),
      bonus: Number(row.bonus_credits),
      final: Number(row.final_amount),
    });
    toast.success(`Code applied! ৳${row.discount_amount} off`);
  };


  const handleSubmitOrder = async () => {
    if (!selected || !selectedMethod || !user) return;
    if (!transactionId.trim()) {
      toast.error("Transaction ID din");
      return;
    }
    if (selectedMethod.type !== "crypto" && !senderAccount.trim()) {
      toast.error("Apnar account number din");
      return;
    }
    setSubmitting(true);
    const finalAmount = promoApplied ? promoApplied.final : selected.price;

    // Best-effort IP capture for fraud detection (non-blocking)
    let ipAddress: string | null = null;
    try {
      const r = await fetch("https://api.ipify.org?format=json", { signal: AbortSignal.timeout(2500) });
      if (r.ok) ipAddress = (await r.json())?.ip ?? null;
    } catch {
      /* IP capture optional */
    }

    const { error } = await supabase.from("orders").insert({
      user_id: user.id,
      package_id: selected.id,
      package_name: selected.name,
      amount: finalAmount,
      credits: selected.credits,
      payment_method: selectedMethod.type,
      sender_account: senderAccount.trim(),
      transaction_id: transactionId.trim(),
      crypto_currency: selectedMethod.type === "crypto" ? cryptoCurrency : "",
      status: "pending",
      promo_code: promoApplied?.code ?? null,
      promo_discount: promoApplied?.discount ?? 0,
      promo_bonus_credits: promoApplied?.bonus ?? 0,
      ip_address: ipAddress,
      user_agent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 500) : null,
    });
    setSubmitting(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Order submitted! Admin approval er por credit add hobe.");
    closeDialog();
    // Refresh order history
    const { data } = await supabase
      .from("orders")
      .select("id, package_name, amount, credits, payment_method, status, created_at, admin_notes")
      .order("created_at", { ascending: false })
      .limit(20);
    setOrders((data ?? []) as Order[]);
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-[100dvh] grid place-items-center bg-background text-muted-foreground">
        Loading shop…
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      {/* Header */}
      <header className="sticky top-0 z-30 backdrop-blur-xl bg-background/70 border-b border-[hsl(0_0%_100%/0.06)]">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => navigate(-1)}
              aria-label="Back"
              className="shrink-0"
            >
              <ArrowLeft size={16} />
            </Button>
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles size={16} className="text-primary shrink-0" />
              <span className="font-semibold tracking-tight truncate">Shop</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 h-8 rounded-full bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)]">
              <Coins size={13} className="text-primary" />
              <span className="text-xs sm:text-sm font-medium tabular-nums">{balance}</span>
              <span className="text-[10px] sm:text-xs text-muted-foreground hidden xs:inline">credits</span>
            </div>
            {isAdmin && (
              <Button asChild variant="secondary" size="sm" className="hidden sm:inline-flex">
                <Link to="/admin">
                  <ShieldCheck size={14} />
                  Admin
                </Link>
              </Button>
            )}
            {isAdmin && (
              <Button asChild variant="ghost" size="icon-sm" className="sm:hidden" aria-label="Admin">
                <Link to="/admin">
                  <ShieldCheck size={16} />
                </Link>
              </Button>
            )}
            <NotificationBell />
            <UserMenu variant="compact" />
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        {/* Hero / balance */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center mb-10"
        >
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight">
            Power up your <span className="text-primary">builds</span>
          </h1>
          <p className="mt-3 text-muted-foreground max-w-xl mx-auto">
            Bangladeshi mobile banking ba crypto diye easy payment. Admin approval er por instantly credit add hoye jabe.
          </p>
          <div className="mt-6 inline-flex items-center gap-6 px-6 py-3 rounded-2xl bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)]">
            <div className="text-center">
              <div className="text-2xl font-bold text-primary">{balance}</div>
              <div className="text-xs text-muted-foreground">Available</div>
            </div>
            <div className="h-8 w-px bg-[hsl(0_0%_100%/0.08)]" />
            <div className="text-center">
              <div className="text-2xl font-bold">{totalPurchased}</div>
              <div className="text-xs text-muted-foreground">Lifetime</div>
            </div>
          </div>
        </motion.div>

        {/* Announcements (managed by admin) */}
        <AnnouncementsBar />

        {/* Packages */}
        {packages.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            Kono package nei. {isAdmin && "Admin panel theke add korun."}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {packages.map((p, i) => (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
                className={`relative rounded-2xl p-5 border transition-all hover:scale-[1.02] ${
                  p.is_popular
                    ? "bg-gradient-to-b from-primary/10 to-transparent border-primary/40"
                    : "bg-[hsl(var(--bg-elevated))] border-[hsl(0_0%_100%/0.08)]"
                }`}
              >
                {p.is_popular && (
                  <div className="absolute -top-2.5 left-1/2 -translate-x-1/2">
                    <Badge className="bg-primary text-primary-foreground border-0">
                      Most Popular
                    </Badge>
                  </div>
                )}
                <div className="text-sm font-medium text-muted-foreground">{p.name}</div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-3xl font-bold">৳{p.price}</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-primary">
                  <Coins size={14} />
                  <span className="font-semibold">{p.credits.toLocaleString()} credits</span>
                </div>
                {p.description && (
                  <p className="mt-3 text-sm text-muted-foreground min-h-[40px]">{p.description}</p>
                )}
                <ul className="mt-4 space-y-1.5 text-sm">
                  <li className="flex items-center gap-2">
                    <Check size={14} className="text-primary" /> Instant after approval
                  </li>
                  <li className="flex items-center gap-2">
                    <Check size={14} className="text-primary" /> No expiry
                  </li>
                  <li className="flex items-center gap-2">
                    <Check size={14} className="text-primary" /> Use across all projects
                  </li>
                </ul>
                <Button
                  className="mt-5 w-full"
                  variant={p.is_popular ? "primary" : "secondary"}
                  onClick={() => setSelected(p)}
                >
                  Buy now
                </Button>
              </motion.div>
            ))}
          </div>
        )}

        {/* Invoices (auto-generated on approved orders) */}
        <UserInvoices />

        {/* Order history */}
        <section className="mt-14">
          <div className="flex items-center gap-2 mb-4">
            <History size={16} className="text-muted-foreground" />
            <h2 className="text-lg font-semibold">Order history</h2>
          </div>
          {orders.length === 0 ? (
            <div className="text-sm text-muted-foreground bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)] rounded-xl p-6 text-center">
              Akhono kono order nei.
            </div>
          ) : (
            <div className="rounded-xl border border-[hsl(0_0%_100%/0.08)] overflow-hidden">
              {orders.map((o, i) => (
                <div
                  key={o.id}
                  className={`flex flex-wrap items-center gap-3 p-4 text-sm ${
                    i !== orders.length - 1 ? "border-b border-[hsl(0_0%_100%/0.06)]" : ""
                  } bg-[hsl(var(--bg-elevated))]`}
                >
                  <div className="flex-1 min-w-[160px]">
                    <div className="font-medium">{o.package_name}</div>
                    <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                      <Clock size={11} /> {new Date(o.created_at).toLocaleString()}
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={METHOD_META[o.payment_method as PaymentMethod["type"]]?.color}
                  >
                    {METHOD_META[o.payment_method as PaymentMethod["type"]]?.label ?? o.payment_method}
                  </Badge>
                  <div className="text-right">
                    <div>৳{o.amount}</div>
                    <div className="text-xs text-primary">+{o.credits} credits</div>
                  </div>
                  <Badge variant="outline" className={STATUS_META[o.status].cls}>
                    {STATUS_META[o.status].label}
                  </Badge>
                  {o.status === "rejected" && o.admin_notes && (
                    <div className="basis-full text-xs text-red-300/80 pl-1">
                      Note: {o.admin_notes}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* FAQ section (managed by admin) */}
        <FaqSection />
      </main>

      {/* Buy dialog */}
      <Dialog open={!!selected} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Buy {selected?.name}</DialogTitle>
            <DialogDescription>
              ৳{selected?.price} = <span className="text-primary">{selected?.credits} credits</span>
            </DialogDescription>
          </DialogHeader>

          {!selectedMethod ? (
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Choose payment method</Label>
              <div className="grid grid-cols-2 gap-2">
                {methodsForSelection.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setSelectedMethod(m)}
                    className="text-left rounded-lg p-3 border border-[hsl(0_0%_100%/0.08)] bg-[hsl(var(--bg-elevated))] hover:border-primary/40 transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-sm">{METHOD_META[m.type].label}</span>
                      <Badge variant="outline" className={METHOD_META[m.type].color}>
                        {m.type}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1 truncate">{m.label}</div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-lg p-3 bg-[hsl(var(--bg-elevated))] border border-primary/20">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{METHOD_META[selectedMethod.type].label}</span>
                  <button
                    onClick={() => setSelectedMethod(null)}
                    className="text-xs text-primary hover:underline"
                  >
                    Change
                  </button>
                </div>
                <div className="mt-2 text-xs text-muted-foreground">{selectedMethod.label}</div>
                <div className="mt-2 p-2 rounded bg-background/40 font-mono text-sm break-all select-all">
                  {selectedMethod.account_number}
                </div>
                {selectedMethod.instructions && (
                  <p className="mt-2 text-xs text-muted-foreground">{selectedMethod.instructions}</p>
                )}
                <div className="mt-2 space-y-1 text-sm">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Subtotal</span>
                    <span>৳{selected?.price}</span>
                  </div>
                  {promoApplied && (
                    <>
                      <div className="flex items-center justify-between text-emerald-300">
                        <span className="flex items-center gap-1.5">
                          <Tag size={12} /> {promoApplied.code}
                        </span>
                        <span>-৳{promoApplied.discount}</span>
                      </div>
                      {promoApplied.bonus > 0 && (
                        <div className="flex items-center justify-between text-pink-300 text-xs">
                          <span>Bonus credits</span>
                          <span>+{promoApplied.bonus}</span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex items-center justify-between font-semibold pt-1 border-t border-[hsl(0_0%_100%/0.08)]">
                    <span>Total to pay</span>
                    <span className="text-base">৳{promoApplied ? promoApplied.final : selected?.price}</span>
                  </div>
                </div>
              </div>

              {/* Promo code input */}
              <div>
                <Label className="text-xs flex items-center gap-1">
                  <Tag size={12} /> Promo code (optional)
                </Label>
                {promoApplied ? (
                  <div className="flex items-center gap-2 mt-1.5 p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                    <Check size={14} className="text-emerald-300" />
                    <span className="font-mono text-sm font-semibold text-emerald-300">
                      {promoApplied.code}
                    </span>
                    <span className="text-xs text-muted-foreground ml-auto">
                      -৳{promoApplied.discount}
                      {promoApplied.bonus > 0 && ` · +${promoApplied.bonus}c`}
                    </span>
                    <button
                      onClick={() => {
                        setPromoApplied(null);
                        setPromoInput("");
                      }}
                      className="text-muted-foreground hover:text-foreground"
                      aria-label="Remove promo"
                    >
                      <XIcon size={14} />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2 mt-1.5">
                    <Input
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                      placeholder="SAVE10"
                      className="font-mono uppercase"
                    />
                    <Button
                      variant="secondary"
                      onClick={applyPromo}
                      loading={promoChecking}
                      disabled={!promoInput.trim()}
                    >
                      Apply
                    </Button>
                  </div>
                )}
              </div>

              {selectedMethod.type === "crypto" ? (
                <div>
                  <Label htmlFor="crypto" className="text-xs">
                    Currency
                  </Label>
                  <Input
                    id="crypto"
                    value={cryptoCurrency}
                    onChange={(e) => setCryptoCurrency(e.target.value)}
                    placeholder="USDT, BTC, etc."
                  />
                </div>
              ) : (
                <div>
                  <Label htmlFor="sender" className="text-xs">
                    Apnar {METHOD_META[selectedMethod.type].label} number
                  </Label>
                  <Input
                    id="sender"
                    value={senderAccount}
                    onChange={(e) => setSenderAccount(e.target.value)}
                    placeholder="01XXXXXXXXX"
                  />
                </div>
              )}

              <div>
                <Label htmlFor="txid" className="text-xs">
                  Transaction ID {selectedMethod.type === "crypto" && "(TX hash)"}
                </Label>
                <Textarea
                  id="txid"
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value)}
                  placeholder={
                    selectedMethod.type === "crypto"
                      ? "0x... ba TRC20 hash"
                      : "TXID e.g. AB12CD34"
                  }
                  rows={2}
                />
              </div>

              <Button
                className="w-full"
                onClick={handleSubmitOrder}
                loading={submitting}
              >
                Submit order for review
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Shop;
