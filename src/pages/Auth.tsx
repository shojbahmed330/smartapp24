import { useEffect, useMemo, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft, Check, Eye, EyeOff, Loader2, Lock, Mail,
  Quote, ShieldCheck, Sparkles, X, Zap,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";

/* ─────────── Validation ─────────── */
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface PasswordCheck {
  id: string;
  label: string;
  pass: boolean;
}
const evaluatePassword = (pw: string): { score: number; checks: PasswordCheck[] } => {
  const checks: PasswordCheck[] = [
    { id: "len", label: "8+ characters", pass: pw.length >= 8 },
    { id: "case", label: "Upper & lowercase", pass: /[a-z]/.test(pw) && /[A-Z]/.test(pw) },
    { id: "num", label: "A number", pass: /\d/.test(pw) },
    { id: "sym", label: "A symbol", pass: /[^A-Za-z0-9]/.test(pw) },
  ];
  return { score: checks.filter((c) => c.pass).length, checks };
};

const STRENGTH_META = [
  { label: "Too weak", color: "bg-destructive", text: "text-destructive" },
  { label: "Weak", color: "bg-destructive", text: "text-destructive" },
  { label: "Okay", color: "bg-[hsl(var(--warning,38_92%_55%))]", text: "text-[hsl(var(--warning,38_92%_55%))]" },
  { label: "Good", color: "bg-primary", text: "text-primary" },
  { label: "Strong", color: "bg-[hsl(var(--success,145_60%_50%))]", text: "text-[hsl(var(--success,145_60%_50%))]" },
];

/* ─────────── Brand showcase content ─────────── */
const FEATURES = [
  { Icon: Sparkles, title: "AI builds with you", body: "Describe in plain English — get a live, working app in minutes." },
  { Icon: Zap, title: "Ship to native APK", body: "One-click Android builds, no Android Studio required." },
  { Icon: ShieldCheck, title: "Secure by default", body: "Row-level security and auth wired up from day one." },
];

const TESTIMONIALS = [
  { name: "Rashed K.", role: "Indie founder", quote: "From idea to APK in one afternoon. This is the future of building." },
  { name: "Mehzabin A.", role: "Product designer", quote: "I don't write code. I shipped my first SaaS prototype this week." },
  { name: "Tanvir H.", role: "Backend engineer", quote: "The Supabase wiring saved me a full sprint. Genuinely magic." },
];

const Auth = () => {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);

  // Touched + submission tracking for validation UX
  const [touched, setTouched] = useState<{ email: boolean; password: boolean }>({ email: false, password: false });
  const [shake, setShake] = useState<{ email: boolean; password: boolean }>({ email: false, password: false });

  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<"google" | "github" | null>(null);

  // Rotating testimonial
  const [tIdx, setTIdx] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTIdx((i) => (i + 1) % TESTIMONIALS.length), 5500);
    return () => clearInterval(t);
  }, []);

  const navigate = useNavigate();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading || !user) return;
    navigate("/dashboard", { replace: true });
  }, [user, loading, navigate]);

  /* ─── Validation ─── */
  const emailError = useMemo(() => {
    if (!email) return "Email is required";
    if (!emailRegex.test(email)) return "Enter a valid email address";
    return null;
  }, [email]);

  const pwInfo = useMemo(() => evaluatePassword(password), [password]);

  const passwordError = useMemo(() => {
    if (!password) return "Password is required";
    if (mode === "signup" && pwInfo.score < 2) return "Please pick a stronger password";
    if (mode === "signin" && password.length < 6) return "Password is too short";
    return null;
  }, [password, mode, pwInfo.score]);

  const triggerShake = (field: "email" | "password") => {
    setShake((s) => ({ ...s, [field]: true }));
    setTimeout(() => setShake((s) => ({ ...s, [field]: false })), 450);
  };

  /* ─── Logging ─── */
  const logAuth = async (action: string, success: boolean, extra?: Record<string, unknown>) => {
    try {
      await supabase.rpc("log_auth_event", {
        _action: action,
        _email: email,
        _success: success,
        _metadata: extra ? (extra as any) : null,
      });
    } catch { /* ignore */ }
  };

  /* ─── Submit ─── */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched({ email: true, password: true });

    if (emailError || passwordError) {
      if (emailError) triggerShake("email");
      if (passwordError) triggerShake("password");
      toast.error("Please fix the highlighted fields");
      return;
    }

    setBusy(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/dashboard` },
        });
        if (error) throw error;
        await logAuth("signup", true);
        toast.success("Account created!", { description: "Check your email if confirmation is required." });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await logAuth("login", true);
        toast.success("Welcome back!");
      }
    } catch (err: any) {
      await logAuth(mode === "signup" ? "signup_failed" : "login_failed", false, { error: err?.message });
      toast.error("Authentication failed", { description: err.message });
      triggerShake("password");
    } finally {
      setBusy(false);
    }
  };

  /* ─── OAuth ─── */
  const oauth = async (provider: "google" | "github") => {
    setOauthBusy(provider);
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    if (error) {
      toast.error(error.message);
      setOauthBusy(null);
    }
  };

  /* ─── Render ─── */
  const showEmailErr = touched.email && emailError;
  const showPwErr = touched.password && passwordError;
  const strength = STRENGTH_META[pwInfo.score];

  return (
    <div className="min-h-[100dvh] bg-background text-foreground relative overflow-hidden">
      {/* ambient backdrop (visible on small screens too) */}
      <div className="absolute inset-0 grid-bg opacity-20 pointer-events-none" aria-hidden />
      <div className="absolute -top-32 -left-32 w-[40rem] h-[40rem] bg-primary/20 rounded-full blur-3xl pointer-events-none" aria-hidden />
      <div className="absolute -bottom-32 -right-32 w-[40rem] h-[40rem] bg-accent/15 rounded-full blur-3xl pointer-events-none" aria-hidden />

      <Link
        to="/"
        className="absolute top-4 sm:top-6 left-4 sm:left-6 z-20 inline-flex items-center gap-1.5 text-[13px] text-[hsl(var(--foreground-muted))] hover:text-foreground transition-colors"
      >
        <ArrowLeft size={15} /> Back
      </Link>

      <div className="relative z-10 grid lg:grid-cols-2 min-h-[100dvh]">
        {/* ─── LEFT: Brand showcase ─── */}
        <aside className="hidden lg:flex relative flex-col justify-between p-12 xl:p-16 overflow-hidden">
          <div className="absolute inset-0 bg-[var(--gradient-mesh)] opacity-90" aria-hidden />
          <div className="absolute inset-0 bg-gradient-to-br from-primary/15 via-transparent to-accent/10" aria-hidden />

          <div className="relative">
            <Logo size="lg" />
          </div>

          <div className="relative space-y-12 max-w-md">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-primary/15 border border-primary/25 text-primary text-[11px] font-semibold uppercase tracking-wider px-3 py-1.5 mb-5">
                <Sparkles size={12} /> Build apps by describing them
              </div>
              <h2 className="text-4xl xl:text-5xl font-bold leading-[1.1] tracking-tight">
                Ship a real app{" "}
                <span className="bg-clip-text text-transparent bg-gradient-to-r from-primary to-primary-glow">
                  before lunch.
                </span>
              </h2>
              <p className="mt-4 text-[15px] text-[hsl(var(--foreground-muted))] leading-relaxed">
                One prompt away from a working product. Your stack, your data — fully yours.
              </p>
            </div>

            <ul className="space-y-4">
              {FEATURES.map(({ Icon, title, body }, i) => (
                <motion.li
                  key={title}
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.15 + i * 0.08, duration: 0.4 }}
                  className="flex items-start gap-3"
                >
                  <span className="shrink-0 size-9 rounded-lg bg-primary/15 border border-primary/20 grid place-items-center text-primary">
                    <Icon size={16} />
                  </span>
                  <div>
                    <div className="text-sm font-semibold">{title}</div>
                    <div className="text-[12.5px] text-[hsl(var(--foreground-muted))] leading-relaxed">{body}</div>
                  </div>
                </motion.li>
              ))}
            </ul>
          </div>

          {/* Rotating testimonial */}
          <div className="relative">
            <div className="rounded-2xl border border-border bg-[hsl(var(--bg-elevated))]/60 backdrop-blur-md p-5 max-w-md shadow-[0_10px_40px_-10px_hsl(var(--primary)/0.25)]">
              <Quote className="text-primary mb-2" size={18} />
              <div className="relative h-[88px]">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={tIdx}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.4 }}
                    className="absolute inset-0"
                  >
                    <p className="text-[13.5px] leading-relaxed text-foreground/90">
                      "{TESTIMONIALS[tIdx].quote}"
                    </p>
                    <div className="mt-3 text-[12px] text-[hsl(var(--foreground-muted))]">
                      <span className="font-semibold text-foreground">{TESTIMONIALS[tIdx].name}</span>
                      <span className="mx-1.5">·</span>
                      {TESTIMONIALS[tIdx].role}
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
              <div className="flex gap-1.5 mt-2">
                {TESTIMONIALS.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-label={`Testimonial ${i + 1}`}
                    onClick={() => setTIdx(i)}
                    className={cn(
                      "h-1 rounded-full transition-all",
                      i === tIdx ? "w-6 bg-primary" : "w-1.5 bg-border hover:bg-[hsl(var(--foreground-subtle))]",
                    )}
                  />
                ))}
              </div>
            </div>
          </div>
        </aside>

        {/* ─── RIGHT: Form ─── */}
        <main className="flex items-center justify-center px-4 sm:px-6 py-16 lg:py-12">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="w-full max-w-md"
          >
            <div className="lg:hidden flex justify-center mb-6">
              <Logo size="lg" />
            </div>

            <div className="glass-strong rounded-2xl sm:rounded-3xl border border-border p-6 sm:p-8 shadow-elegant">
              {/* Mode toggle */}
              <div className="relative inline-flex w-full items-center bg-[hsl(var(--bg-muted))] border border-border rounded-xl p-1 mb-6">
                {(["signin", "signup"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => { setMode(m); setTouched({ email: false, password: false }); }}
                    className={cn(
                      "relative flex-1 text-[12.5px] font-semibold py-2 rounded-lg transition-colors",
                      mode === m ? "text-primary-foreground" : "text-[hsl(var(--foreground-muted))] hover:text-foreground",
                    )}
                  >
                    {mode === m && (
                      <motion.span
                        layoutId="auth-mode-pill"
                        className="absolute inset-0 rounded-lg bg-gradient-to-br from-primary to-primary-glow shadow-[0_4px_14px_-4px_hsl(var(--primary)/0.55)]"
                        transition={{ type: "spring", stiffness: 380, damping: 30 }}
                      />
                    )}
                    <span className="relative z-10">{m === "signin" ? "Sign in" : "Sign up"}</span>
                  </button>
                ))}
              </div>

              <div className="text-center mb-5">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                  {mode === "signin" ? "Welcome back" : "Create your account"}
                </h1>
                <p className="text-[13px] text-[hsl(var(--foreground-muted))] mt-1">
                  {mode === "signin" ? "Sign in to continue building" : "Start shipping with AI today"}
                </p>
              </div>

              {/* OAuth */}
              <div className="grid grid-cols-2 gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || oauthBusy !== null}
                  onClick={() => oauth("google")}
                  className="h-11 group"
                >
                  {oauthBusy === "google" ? (
                    <Loader2 className="size-4 mr-2 animate-spin" />
                  ) : (
                    <svg className="w-4 h-4 mr-2" viewBox="0 0 24 24" aria-hidden>
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                    </svg>
                  )}
                  Google
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || oauthBusy !== null}
                  onClick={() => oauth("github")}
                  className="h-11"
                >
                  {oauthBusy === "github" ? (
                    <Loader2 className="size-4 mr-2 animate-spin" />
                  ) : (
                    <svg className="w-4 h-4 mr-2" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/>
                    </svg>
                  )}
                  GitHub
                </Button>
              </div>

              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border" /></div>
                <div className="relative flex justify-center text-[10px] tracking-[0.2em]">
                  <span className="bg-card px-2 text-[hsl(var(--foreground-subtle))]">OR CONTINUE WITH EMAIL</span>
                </div>
              </div>

              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                {/* Email */}
                <motion.div animate={shake.email ? { x: [0, -8, 8, -6, 6, -3, 3, 0] } : { x: 0 }} transition={{ duration: 0.4 }}>
                  <Label htmlFor="email" className="text-[11px] uppercase tracking-wider text-[hsl(var(--foreground-subtle))] mb-1.5 block">
                    Email
                  </Label>
                  <div className="relative">
                    <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[hsl(var(--foreground-subtle))] pointer-events-none" />
                    <Input
                      id="email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onBlur={() => setTouched((t) => ({ ...t, email: true }))}
                      placeholder="you@example.com"
                      aria-invalid={!!showEmailErr}
                      aria-describedby={showEmailErr ? "email-err" : undefined}
                      className={cn(
                        "bg-input/50 border-border h-11 pl-9 pr-9 transition-colors",
                        showEmailErr && "border-destructive focus-visible:ring-destructive/40",
                        touched.email && !emailError && "border-[hsl(var(--success,145_60%_50%))]/60",
                      )}
                    />
                    {touched.email && !emailError && (
                      <Check size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-[hsl(var(--success,145_60%_50%))]" />
                    )}
                    {showEmailErr && (
                      <X size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-destructive" />
                    )}
                  </div>
                  <AnimatePresence>
                    {showEmailErr && (
                      <motion.p
                        id="email-err"
                        initial={{ opacity: 0, y: -4, height: 0 }}
                        animate={{ opacity: 1, y: 0, height: "auto" }}
                        exit={{ opacity: 0, y: -4, height: 0 }}
                        className="text-[11.5px] text-destructive mt-1.5 ml-0.5"
                      >
                        {emailError}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </motion.div>

                {/* Password */}
                <motion.div animate={shake.password ? { x: [0, -8, 8, -6, 6, -3, 3, 0] } : { x: 0 }} transition={{ duration: 0.4 }}>
                  <div className="flex items-center justify-between mb-1.5">
                    <Label htmlFor="password" className="text-[11px] uppercase tracking-wider text-[hsl(var(--foreground-subtle))]">
                      Password
                    </Label>
                    {mode === "signin" && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!email || emailError) {
                            toast.error("Enter your email first");
                            triggerShake("email");
                            setTouched((t) => ({ ...t, email: true }));
                            return;
                          }
                          const { error } = await supabase.auth.resetPasswordForEmail(email, {
                            redirectTo: `${window.location.origin}/auth`,
                          });
                          if (error) toast.error(error.message);
                          else toast.success("Reset email sent", { description: `Check ${email} for the link.` });
                        }}
                        className="text-[11px] text-primary hover:underline"
                      >
                        Forgot?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[hsl(var(--foreground-subtle))] pointer-events-none" />
                    <Input
                      id="password"
                      type={showPw ? "text" : "password"}
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                      placeholder="••••••••"
                      aria-invalid={!!showPwErr}
                      aria-describedby={showPwErr ? "pw-err" : undefined}
                      className={cn(
                        "bg-input/50 border-border h-11 pl-9 pr-10 transition-colors",
                        showPwErr && "border-destructive focus-visible:ring-destructive/40",
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((s) => !s)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-[hsl(var(--foreground-subtle))] hover:text-foreground hover:bg-[hsl(var(--bg-muted))] transition-colors"
                      aria-label={showPw ? "Hide password" : "Show password"}
                    >
                      {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>

                  {/* Strength meter (signup only) */}
                  <AnimatePresence>
                    {mode === "signup" && password.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="mt-3 space-y-2">
                          <div className="flex gap-1.5">
                            {[0, 1, 2, 3].map((i) => (
                              <div
                                key={i}
                                className={cn(
                                  "h-1.5 flex-1 rounded-full bg-border overflow-hidden",
                                )}
                              >
                                <motion.div
                                  initial={{ scaleX: 0 }}
                                  animate={{ scaleX: i < pwInfo.score ? 1 : 0 }}
                                  transition={{ duration: 0.3, delay: i * 0.05 }}
                                  style={{ originX: 0 }}
                                  className={cn("h-full rounded-full", strength.color)}
                                />
                              </div>
                            ))}
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className={cn("font-medium", strength.text)}>{strength.label}</span>
                            <span className="text-[hsl(var(--foreground-subtle))]">{pwInfo.score}/4</span>
                          </div>
                          <ul className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1">
                            {pwInfo.checks.map((c) => (
                              <li
                                key={c.id}
                                className={cn(
                                  "flex items-center gap-1.5 text-[11px] transition-colors",
                                  c.pass ? "text-[hsl(var(--success,145_60%_50%))]" : "text-[hsl(var(--foreground-subtle))]",
                                )}
                              >
                                {c.pass ? <Check size={11} /> : <span className="size-[11px] rounded-full border border-current opacity-60" />}
                                {c.label}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <AnimatePresence>
                    {showPwErr && mode === "signin" && (
                      <motion.p
                        id="pw-err"
                        initial={{ opacity: 0, y: -4, height: 0 }}
                        animate={{ opacity: 1, y: 0, height: "auto" }}
                        exit={{ opacity: 0, y: -4, height: 0 }}
                        className="text-[11.5px] text-destructive mt-1.5 ml-0.5"
                      >
                        {passwordError}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </motion.div>

                <Button
                  type="submit"
                  disabled={busy || oauthBusy !== null}
                  className="w-full bg-gradient-primary hover:opacity-90 text-primary-foreground font-semibold h-11 shadow-glow"
                >
                  {busy ? (
                    <><Loader2 className="size-4 mr-2 animate-spin" /> Please wait…</>
                  ) : mode === "signin" ? "Sign in" : "Create account"}
                </Button>
              </form>

              <p className="mt-5 text-center text-[11.5px] text-[hsl(var(--foreground-subtle))] leading-relaxed">
                By continuing you agree to our{" "}
                <Link to="/" className="underline hover:text-foreground">Terms</Link> and{" "}
                <Link to="/" className="underline hover:text-foreground">Privacy Policy</Link>.
              </p>
            </div>
          </motion.div>
        </main>
      </div>
    </div>
  );
};

export default Auth;
