import type { Snippet } from "./types.ts";

export const KOKO_PRICING_CARD: Snippet = {
  name: "Premium pricing card with glow + featured badge",
  why: "SaaS/subscription/upgrade screens need a 3-tier pricing block with one tier glowing.",
  uses: ["lucide-react: Check, Sparkles"],
  code: `function PricingCard({ plan, featured }) {
  return (
    <article className={\`relative rounded-3xl p-6 border transition
      \${featured
        ? "bg-gradient-to-br from-primary/15 via-card to-card border-primary/40 shadow-[0_20px_60px_-20px_hsl(var(--primary)/0.5)]"
        : "bg-card border-border hover:border-primary/30"}\`}>
      {featured && (
        <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full
          bg-primary px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-primary-foreground">
          <Sparkles className="h-3 w-3" /> Popular
        </span>
      )}
      <p className="text-sm font-semibold text-muted-foreground">{plan.name}</p>
      <p className="mt-3 flex items-baseline gap-1">
        <span className="text-4xl font-bold tabular-nums">\${plan.price}</span>
        <span className="text-sm text-muted-foreground">/ {plan.period}</span>
      </p>
      <p className="mt-2 text-sm text-muted-foreground">{plan.tagline}</p>
      <ul className="mt-5 space-y-2.5">
        {plan.features.map((f) => (
          <li key={f} className="flex items-start gap-2 text-sm">
            <Check className="h-4 w-4 mt-0.5 text-primary shrink-0" strokeWidth={3} />
            <span>{f}</span>
          </li>
        ))}
      </ul>
      <button className={\`mt-6 w-full rounded-full py-2.5 text-sm font-semibold transition
        \${featured
          ? "bg-primary text-primary-foreground hover:scale-[1.02]"
          : "bg-muted hover:bg-muted/70"}\`}>
        {plan.cta || "Choose plan"}
      </button>
    </article>
  );
}`,
};

export const KOKO_ACTION_LIST: Snippet = {
  name: "Action list with icon tiles + chevron",
  why: "Settings/profile/menu screens need iconed-tile action rows, never plain links.",
  uses: ["lucide-react: ChevronRight, any tile icons"],
  code: `function ActionList({ items }) {
  // items: [{ id, label, sub?, Icon, tone?: 'primary'|'rose'|'emerald'|'amber'|'violet', onClick }]
  const tones = {
    primary: "bg-primary/10 text-primary",
    rose:    "bg-rose-500/10 text-rose-500",
    emerald: "bg-emerald-500/10 text-emerald-500",
    amber:   "bg-amber-500/10 text-amber-500",
    violet:  "bg-violet-500/10 text-violet-500",
  };
  return (
    <ul className="rounded-2xl bg-card border border-border/60 divide-y divide-border/60 overflow-hidden">
      {items.map((it) => (
        <li key={it.id}>
          <button onClick={it.onClick}
            className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition text-left">
            <div className={\`grid h-9 w-9 place-items-center rounded-xl \${tones[it.tone || "primary"]}\`}>
              <it.Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{it.label}</p>
              {it.sub && <p className="text-xs text-muted-foreground">{it.sub}</p>}
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        </li>
      ))}
    </ul>
  );
}`,
};

export const KOKO_ANIMATED_NUMBER_CARD: Snippet = {
  name: "Stat card with delta indicator + sparkline",
  why: "Dashboards need rich stat cards: label + huge tabular number + ▲/▼ delta + sparkline.",
  uses: ["lucide-react: TrendingUp, TrendingDown"],
  code: `function StatCard({ stat }) {
  // stat: { label, value, delta, spark: number[] }
  const up = stat.delta >= 0;
  const max = Math.max(...stat.spark), min = Math.min(...stat.spark);
  const points = stat.spark.map((v, i) =>
    \`\${(i / (stat.spark.length - 1)) * 80},\${28 - ((v - min) / (max - min || 1)) * 24}\`
  ).join(" ");
  return (
    <article className="rounded-2xl bg-card border border-border/60 p-4
      hover:shadow-md hover:-translate-y-0.5 transition">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{stat.label}</p>
      <div className="mt-1 flex items-end justify-between">
        <p className="text-2xl font-bold tabular-nums">{stat.value}</p>
        <svg width="80" height="28" className={up ? "text-emerald-500" : "text-rose-500"}>
          <polyline fill="none" stroke="currentColor" strokeWidth="1.5" points={points} />
        </svg>
      </div>
      <p className={\`mt-1 inline-flex items-center gap-1 text-xs font-medium
        \${up ? "text-emerald-500" : "text-rose-500"}\`}>
        {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
        {up ? "+" : ""}{stat.delta}% vs last week
      </p>
    </article>
  );
}`,
};

export const KOKO_PROFILE_HEADER: Snippet = {
  name: "Profile header with cover + avatar + stats",
  why: "Profile screens need cover image, big circular avatar overlap, name, and 3-stat row.",
  uses: ["lucide-react: Settings, MoreHorizontal"],
  code: `function ProfileHeader({ user }) {
  // user: { name, handle, bio, cover, avatar, stats: [{label,value}] }
  return (
    <section className="rounded-3xl overflow-hidden bg-card border border-border/60">
      <div className="relative h-28 bg-gradient-to-br from-fuchsia-400 via-pink-500 to-amber-400">
        <img src={user.cover} alt="" className="h-full w-full object-cover mix-blend-overlay opacity-90" />
        <button className="absolute top-3 right-3 grid h-8 w-8 place-items-center rounded-full bg-black/30 backdrop-blur text-white">
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </div>
      <div className="px-5 pb-5">
        <img src={user.avatar} alt="" className="-mt-10 h-20 w-20 rounded-full ring-4 ring-card object-cover" />
        <h2 className="mt-3 text-xl font-bold">{user.name}</h2>
        <p className="text-sm text-muted-foreground">@{user.handle}</p>
        <p className="mt-2 text-sm leading-relaxed">{user.bio}</p>
        <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-muted/50 p-3">
          {user.stats.map((s) => (
            <div key={s.label} className="text-center">
              <p className="text-lg font-bold tabular-nums">{s.value}</p>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{s.label}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}`,
};

export const KOKO_FILE_UPLOAD: Snippet = {
  name: "Drag-and-drop file upload zone with progress list",
  why: "Upload UIs need a dashed dropzone + active uploading list with per-file progress bars.",
  uses: ["lucide-react: UploadCloud, File, X, Check"],
  code: `function UploadZone({ uploads, onPick }) {
  // uploads: [{ id, name, size, progress, done? }]
  return (
    <div className="space-y-3">
      <label className="block rounded-2xl border-2 border-dashed border-border bg-muted/30
        hover:bg-muted/50 hover:border-primary/40 transition p-8 text-center cursor-pointer">
        <input type="file" className="sr-only" multiple onChange={onPick} />
        <UploadCloud className="mx-auto h-8 w-8 text-muted-foreground" />
        <p className="mt-2 text-sm font-medium">Drop files here or <span className="text-primary">browse</span></p>
        <p className="text-xs text-muted-foreground">PNG, JPG, PDF up to 10 MB</p>
      </label>
      {uploads.length > 0 && (
        <ul className="rounded-2xl bg-card border border-border/60 divide-y divide-border/60 overflow-hidden">
          {uploads.map((u) => (
            <li key={u.id} className="flex items-center gap-3 p-3">
              <File className="h-5 w-5 text-muted-foreground shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-sm font-medium">{u.name}</p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">{u.size}</p>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                  <div className={\`h-full transition-all duration-300 \${u.done ? "bg-emerald-500" : "bg-primary"}\`}
                    style={{ width: \`\${u.progress}%\` }} />
                </div>
              </div>
              {u.done
                ? <Check className="h-4 w-4 text-emerald-500" strokeWidth={3} />
                : <button><X className="h-4 w-4 text-muted-foreground" /></button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}`,
};

export const KOKO_NOTIFICATION: Snippet = {
  name: "Notification list item with dot + actor + relative time",
  why: "Notifications need an actor avatar, an action verb, an optional thumbnail, and an unread dot.",
  uses: ["lucide-react: any verb icon"],
  code: `function NotificationItem({ n }) {
  // n: { id, actor: {name, avatar}, verb, target?, thumb?, time, unread }
  return (
    <li className={\`relative flex gap-3 px-4 py-3 hover:bg-muted/40 transition
      \${n.unread ? "bg-primary/5" : ""}\`}>
      {n.unread && <span className="absolute left-1.5 top-1/2 -translate-y-1/2 h-2 w-2 rounded-full bg-primary" />}
      <img src={n.actor.avatar} alt="" className="h-9 w-9 rounded-full object-cover" />
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug">
          <span className="font-semibold">{n.actor.name}</span>{" "}
          <span className="text-muted-foreground">{n.verb}</span>
          {n.target && <span className="font-medium"> {n.target}</span>}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">{n.time}</p>
      </div>
      {n.thumb && <img src={n.thumb} alt="" className="h-10 w-10 rounded-lg object-cover" />}
    </li>
  );
}`,
};

export const KOKO_ONBOARDING_STEP: Snippet = {
  name: "Onboarding hero with progress dots + skip",
  why: "First-launch onboarding needs full-bleed illustration, headline, dots indicator, primary CTA + skip.",
  uses: ["framer-motion", "lucide-react: ArrowRight"],
  code: `function OnboardingStep({ step, total, illustration, title, body, onNext, onSkip }) {
  return (
    <motion.section
      initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
      className="flex h-full flex-col p-6">
      <button onClick={onSkip} className="self-end text-sm text-muted-foreground hover:text-foreground">Skip</button>
      <div className="my-6 grid place-items-center">
        <img src={illustration} alt="" className="max-h-72" />
      </div>
      <h1 className="text-3xl font-bold leading-tight tracking-tight">{title}</h1>
      <p className="mt-3 text-base leading-relaxed text-muted-foreground">{body}</p>
      <div className="mt-auto pt-6">
        <div className="flex items-center justify-center gap-1.5">
          {Array.from({ length: total }).map((_, i) => (
            <span key={i} className={\`h-1.5 rounded-full transition-all
              \${i === step ? "w-6 bg-primary" : "w-1.5 bg-muted"}\`} />
          ))}
        </div>
        <button onClick={onNext}
          className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-full
            bg-primary text-primary-foreground py-3.5 text-sm font-semibold hover:scale-[1.01] transition">
          {step === total - 1 ? "Get started" : "Continue"}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </motion.section>
  );
}`,
};

export const KOKO_SEARCH_BAR: Snippet = {
  name: "Premium search bar with filter chips",
  why: "Search/discover screens need a pill input + horizontally scrolling filter chips below it.",
  uses: ["lucide-react: Search, SlidersHorizontal"],
  code: `function SearchBar({ value, onChange, chips, active, onChip }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-full bg-muted px-4 py-2.5
        focus-within:ring-2 focus-within:ring-primary/40 transition">
        <Search className="h-4 w-4 text-muted-foreground shrink-0" />
        <input value={value} onChange={(e) => onChange(e.target.value)}
          placeholder="Search…"
          className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
        <button className="grid h-7 w-7 place-items-center rounded-full bg-background">
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 scrollbar-none">
        {chips.map((c) => {
          const on = active === c;
          return (
            <button key={c} onClick={() => onChip(c)}
              className={\`whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition
                \${on
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card border-border hover:border-primary/40"}\`}>
              {c}
            </button>
          );
        })}
      </div>
    </div>
  );
}`,
};

export const KOKO_TIMELINE: Snippet = {
  name: "Vertical timeline with status dots + relative time",
  why: "Order tracking, activity logs, audit trails — all need a left-rail timeline with colored dots.",
  uses: ["lucide-react: any status icons"],
  code: `function Timeline({ events }) {
  // events: [{ id, title, body?, time, done?, Icon }]
  return (
    <ol className="relative ml-3 border-l-2 border-border space-y-5 pl-5">
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span className={\`absolute -left-[27px] top-0 grid h-6 w-6 place-items-center rounded-full ring-4 ring-background
            \${e.done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}\`}>
            <e.Icon className="h-3 w-3" strokeWidth={3} />
          </span>
          <p className="text-sm font-semibold leading-tight">{e.title}</p>
          {e.body && <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{e.body}</p>}
          <p className="mt-1 text-[11px] text-muted-foreground">{e.time}</p>
        </li>
      ))}
    </ol>
  );
}`,
};

export const KOKO_OTP_INPUT: Snippet = {
  name: "OTP / verification code input row",
  why: "Auth/2FA flows need 6 individual code boxes that auto-advance, not one long input.",
  code: `function OtpInput({ length = 6, value, onChange }) {
  const refs = React.useRef([]);
  const handle = (i, v) => {
    const next = value.split("");
    next[i] = v.slice(-1);
    onChange(next.join(""));
    if (v && i < length - 1) refs.current[i + 1]?.focus();
  };
  return (
    <div className="flex justify-center gap-2">
      {Array.from({ length }).map((_, i) => (
        <input key={i} ref={(el) => (refs.current[i] = el)}
          inputMode="numeric" maxLength={1}
          value={value[i] || ""} onChange={(e) => handle(i, e.target.value)}
          className="h-12 w-10 rounded-xl border-2 border-border bg-card text-center text-lg font-bold
            tabular-nums outline-none focus:border-primary focus:ring-4 focus:ring-primary/20 transition" />
      ))}
    </div>
  );
}`,
};

export const KOKO_TOAST: Snippet = {
  name: "Animated toast notification",
  why: "Feedback needs a slide-in toast with icon + message + dismiss, not a browser alert.",
  uses: ["framer-motion", "lucide-react: CheckCircle2, X"],
  code: `function Toast({ message, kind = "success", onDismiss }) {
  const tones = {
    success: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    error:   "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30",
    info:    "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/30",
  };
  return (
    <motion.div
      initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }}
      className={\`fixed top-4 inset-x-4 z-50 flex items-center gap-3 rounded-2xl border backdrop-blur
        px-4 py-3 shadow-lg \${tones[kind]}\`}>
      <CheckCircle2 className="h-5 w-5 shrink-0" />
      <p className="flex-1 text-sm font-medium">{message}</p>
      <button onClick={onDismiss}><X className="h-4 w-4 opacity-70" /></button>
    </motion.div>
  );
}`,
};

export const KOKO_BOTTOM_SHEET: Snippet = {
  name: "Bottom sheet modal with drag handle",
  why: "Mobile actions/details should slide up from bottom with a handle — not a centered web modal.",
  uses: ["framer-motion"],
  code: `function BottomSheet({ open, onClose, title, children }) {
  if (!open) return null;
  return (
    <>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={onClose} className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" />
      <motion.div
        initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
        transition={{ type: "spring", damping: 30, stiffness: 300 }}
        className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-md rounded-t-3xl bg-card
          border-t border-border shadow-[0_-20px_60px_-15px_rgba(0,0,0,0.3)]">
        <div className="grid place-items-center pt-2.5 pb-1">
          <span className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
        </div>
        {title && <h3 className="px-5 py-3 text-base font-bold border-b border-border/50">{title}</h3>}
        <div className="p-5">{children}</div>
      </motion.div>
    </>
  );
}`,
};

export const KOKO_EMPTY_STATE: Snippet = {
  name: "Illustrated empty state with CTA",
  why: "Empty lists must be designed: icon-in-circle + headline + helper + primary action — never blank.",
  uses: ["lucide-react: any topic icon"],
  code: `function EmptyState({ Icon, title, body, ctaLabel, onCta }) {
  return (
    <div className="grid place-items-center py-16 px-6 text-center">
      <div className="grid h-16 w-16 place-items-center rounded-2xl bg-primary/10 text-primary">
        <Icon className="h-7 w-7" />
      </div>
      <h3 className="mt-4 text-base font-bold">{title}</h3>
      <p className="mt-1 max-w-xs text-sm text-muted-foreground leading-relaxed">{body}</p>
      {ctaLabel && (
        <button onClick={onCta}
          className="mt-5 rounded-full bg-primary text-primary-foreground px-5 py-2.5 text-sm font-semibold
            hover:scale-[1.02] transition">
          {ctaLabel}
        </button>
      )}
    </div>
  );
}`,
};

export const KOKO_SEGMENTED_CONTROL: Snippet = {
  name: "iOS-style segmented control",
  why: "Tab-style filters (All/Today/Week) inside content need a pill segmented control, not browser tabs.",
  code: `function Segmented({ options, value, onChange }) {
  return (
    <div className="inline-flex rounded-full bg-muted p-1">
      {options.map((opt) => {
        const on = value === opt.id;
        return (
          <button key={opt.id} onClick={() => onChange(opt.id)}
            className={\`relative rounded-full px-4 py-1.5 text-xs font-semibold transition
              \${on ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"}\`}>
            {on && (
              <motion.span layoutId="segmentedActive"
                className="absolute inset-0 rounded-full bg-primary -z-10" />
            )}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}`,
};

export const KOKO_LEADERBOARD: Snippet = {
  name: "Leaderboard row with rank medal + score",
  why: "Gamified apps (fitness, learning, gaming) need leaderboards with gold/silver/bronze styling.",
  uses: ["lucide-react: Trophy"],
  code: `function LeaderRow({ entry, rank, mine }) {
  const medal = rank === 1
    ? "bg-gradient-to-br from-amber-300 to-amber-500 text-amber-900"
    : rank === 2 ? "bg-gradient-to-br from-zinc-200 to-zinc-400 text-zinc-800"
    : rank === 3 ? "bg-gradient-to-br from-orange-300 to-orange-500 text-orange-900"
    : "bg-muted text-muted-foreground";
  return (
    <li className={\`flex items-center gap-3 rounded-2xl px-3 py-2.5 transition
      \${mine ? "bg-primary/10 ring-2 ring-primary/30" : "hover:bg-muted/40"}\`}>
      <div className={\`grid h-9 w-9 place-items-center rounded-xl text-sm font-bold tabular-nums \${medal}\`}>
        {rank <= 3 ? <Trophy className="h-4 w-4" /> : rank}
      </div>
      <img src={entry.avatar} alt="" className="h-9 w-9 rounded-full object-cover" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{entry.name} {mine && <span className="text-xs text-primary">(You)</span>}</p>
        <p className="text-xs text-muted-foreground">{entry.streak} day streak</p>
      </div>
      <p className="text-base font-bold tabular-nums">{entry.score.toLocaleString()}</p>
    </li>
  );
}`,
};

export const KOKO_BADGE_GRID: Snippet = {
  name: "Achievement badge grid (locked / unlocked)",
  why: "Learning/fitness/gaming apps need achievement grids with locked greyscale + unlocked colored states.",
  uses: ["lucide-react: Lock, any achievement icons"],
  code: `function BadgeGrid({ badges }) {
  // badges: [{ id, name, Icon, unlocked, progress? }]
  return (
    <div className="grid grid-cols-3 gap-3">
      {badges.map((b) => (
        <div key={b.id} className="text-center">
          <div className={\`relative mx-auto grid h-20 w-20 place-items-center rounded-2xl transition
            \${b.unlocked
              ? "bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 text-white shadow-lg shadow-amber-500/30"
              : "bg-muted text-muted-foreground grayscale"}\`}>
            {b.unlocked ? <b.Icon className="h-8 w-8" /> : <Lock className="h-6 w-6" />}
          </div>
          <p className="mt-2 text-xs font-semibold leading-tight">{b.name}</p>
          {!b.unlocked && b.progress != null && (
            <div className="mt-1 mx-auto h-1 w-12 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary" style={{ width: \`\${b.progress}%\` }} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}`,
};

export const KOKO_INVOICE_LINE: Snippet = {
  name: "Invoice line item editor row",
  why: "Invoicing/billing apps need editable line rows: description, qty, rate, total, delete.",
  uses: ["lucide-react: Trash2"],
  code: `function InvoiceLine({ line, onChange, onDelete }) {
  const total = (line.qty * line.rate).toFixed(2);
  return (
    <div className="grid grid-cols-[1fr_60px_70px_80px_32px] items-center gap-2 rounded-xl
      bg-card border border-border/60 p-2">
      <input value={line.desc} onChange={(e) => onChange({ ...line, desc: e.target.value })}
        placeholder="Description"
        className="bg-transparent text-sm outline-none px-2 py-1.5 rounded" />
      <input type="number" value={line.qty} onChange={(e) => onChange({ ...line, qty: +e.target.value })}
        className="bg-muted/40 text-sm tabular-nums outline-none px-2 py-1.5 rounded text-right" />
      <input type="number" value={line.rate} onChange={(e) => onChange({ ...line, rate: +e.target.value })}
        className="bg-muted/40 text-sm tabular-nums outline-none px-2 py-1.5 rounded text-right" />
      <p className="text-sm font-bold tabular-nums text-right">\${total}</p>
      <button onClick={onDelete} className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10">
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}`,
};

export const KOKO_CART_ROW: Snippet = {
  name: "Cart line item with quantity stepper",
  why: "E-commerce carts need image + name + size/variant + qty +/- + price + remove.",
  uses: ["lucide-react: Minus, Plus, X"],
  code: `function CartRow({ item, onQty, onRemove }) {
  return (
    <li className="flex gap-3 rounded-2xl bg-card border border-border/50 p-3">
      <img src={item.image} alt={item.name} className="h-20 w-20 rounded-xl object-cover" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-semibold leading-snug line-clamp-2">{item.name}</h3>
          <button onClick={() => onRemove(item.id)} className="text-muted-foreground hover:text-rose-500">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{item.variant}</p>
        <div className="mt-2 flex items-center justify-between">
          <div className="inline-flex items-center rounded-full border border-border">
            <button onClick={() => onQty(item.id, Math.max(1, item.qty - 1))}
              className="grid h-7 w-7 place-items-center hover:bg-muted rounded-l-full">
              <Minus className="h-3 w-3" />
            </button>
            <span className="px-3 text-sm font-bold tabular-nums">{item.qty}</span>
            <button onClick={() => onQty(item.id, item.qty + 1)}
              className="grid h-7 w-7 place-items-center hover:bg-muted rounded-r-full">
              <Plus className="h-3 w-3" />
            </button>
          </div>
          <p className="text-base font-bold tabular-nums">\${(item.price * item.qty).toFixed(2)}</p>
        </div>
      </div>
    </li>
  );
}`,
};

export const KOKO_CHECKOUT_BAR: Snippet = {
  name: "Sticky checkout / cart summary bar",
  why: "Cart screens need a sticky bottom bar with total + 'Checkout' CTA — never scroll-only.",
  uses: ["lucide-react: ArrowRight"],
  code: `function CheckoutBar({ count, total, onCheckout }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md
      border-t border-border bg-background/90 backdrop-blur-lg p-3">
      <button onClick={onCheckout}
        className="flex w-full items-center justify-between rounded-2xl bg-primary text-primary-foreground
          px-4 py-3.5 hover:scale-[1.01] transition">
        <span className="inline-flex items-center gap-2 text-sm font-semibold">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-white/20 text-xs">{count}</span>
          Checkout
        </span>
        <span className="inline-flex items-center gap-2 text-base font-bold tabular-nums">
          \${total.toFixed(2)} <ArrowRight className="h-4 w-4" />
        </span>
      </button>
    </div>
  );
}`,
};

export const KOKO_REVIEW_CARD: Snippet = {
  name: "Customer review card with rating + verified badge",
  why: "Product/service apps need review cards with stars, body, and verified-purchase pill.",
  uses: ["lucide-react: Star, BadgeCheck"],
  code: `function ReviewCard({ review }) {
  return (
    <article className="rounded-2xl bg-card border border-border/60 p-4">
      <header className="flex items-center gap-3">
        <img src={review.user.avatar} alt="" className="h-9 w-9 rounded-full" />
        <div className="min-w-0">
          <p className="text-sm font-semibold flex items-center gap-1.5">
            {review.user.name}
            {review.verified && <BadgeCheck className="h-3.5 w-3.5 text-sky-500" />}
          </p>
          <p className="text-xs text-muted-foreground">{review.date}</p>
        </div>
        <div className="ml-auto flex gap-0.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Star key={i} className={\`h-3.5 w-3.5 \${i < review.rating ? "fill-amber-400 text-amber-400" : "text-muted"}\`} />
          ))}
        </div>
      </header>
      <h4 className="mt-3 text-sm font-bold">{review.title}</h4>
      <p className="mt-1 text-sm leading-relaxed text-foreground/80">{review.body}</p>
    </article>
  );
}`,
};

export const KOKO_FAQ_ACCORDION: Snippet = {
  name: "FAQ accordion with smooth expand",
  why: "Help/landing pages need accordion FAQs with chevron rotation + height animation.",
  uses: ["framer-motion", "lucide-react: ChevronDown"],
  code: `function FaqItem({ q, a }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="border-b border-border/60 last:border-0">
      <button onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between gap-4 py-4 text-left">
        <span className="text-sm font-semibold">{q}</span>
        <ChevronDown className={\`h-4 w-4 shrink-0 transition-transform \${open ? "rotate-180" : ""}\`} />
      </button>
      <motion.div initial={false} animate={{ height: open ? "auto" : 0, opacity: open ? 1 : 0 }}
        className="overflow-hidden">
        <p className="pb-4 text-sm leading-relaxed text-muted-foreground">{a}</p>
      </motion.div>
    </div>
  );
}`,
};

export const KOKO_INTEGRATION_CARD: Snippet = {
  name: "Integration / connected-app tile with status",
  why: "Settings → Integrations needs logo + name + connected/disconnected pill + manage button.",
  uses: ["lucide-react: any service icon"],
  code: `function IntegrationCard({ app, connected, onToggle }) {
  return (
    <article className="flex items-center gap-3 rounded-2xl bg-card border border-border/60 p-4">
      <div className="grid h-11 w-11 place-items-center rounded-xl bg-muted">
        <app.Icon className="h-6 w-6" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{app.name}</p>
        <p className="text-xs text-muted-foreground line-clamp-1">{app.description}</p>
      </div>
      <button onClick={onToggle}
        className={\`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition
          \${connected
            ? "bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20"
            : "bg-primary text-primary-foreground hover:scale-105"}\`}>
        {connected ? "Connected" : "Connect"}
      </button>
    </article>
  );
}`,
};

export const KOKO_GAME_HUD: Snippet = {
  name: "Game HUD bar (lives / coins / level)",
  why: "Casual game apps need a top HUD with hearts, coin count, and level pill.",
  uses: ["lucide-react: Heart, Coins"],
  code: `function GameHUD({ lives, coins, level }) {
  return (
    <header className="flex items-center justify-between gap-3 rounded-2xl
      bg-gradient-to-br from-indigo-500 via-violet-600 to-fuchsia-600 text-white px-4 py-2.5 shadow-lg">
      <div className="inline-flex items-center gap-1">
        {Array.from({ length: 3 }).map((_, i) => (
          <Heart key={i} className={\`h-5 w-5 \${i < lives ? "fill-rose-400 text-rose-400" : "text-white/30"}\`} />
        ))}
      </div>
      <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 backdrop-blur px-3 py-1">
        <Coins className="h-4 w-4 text-amber-300" />
        <span className="text-sm font-bold tabular-nums">{coins.toLocaleString()}</span>
      </div>
      <div className="rounded-full bg-white text-indigo-700 px-3 py-1 text-xs font-bold uppercase tracking-wide">
        Lv {level}
      </div>
    </header>
  );
}`,
};

export const KOKO_DOC_CARD: Snippet = {
  name: "Document/file card with type icon + meta",
  why: "Storage/drive apps need file cards with extension-tinted icon + size + modified date.",
  uses: ["lucide-react: FileText, MoreVertical"],
  code: `function DocCard({ doc }) {
  // doc: { id, name, ext, size, modified, color: 'rose'|'sky'|'emerald'|'amber' }
  const tones = {
    rose: "bg-rose-500/10 text-rose-500",
    sky: "bg-sky-500/10 text-sky-500",
    emerald: "bg-emerald-500/10 text-emerald-500",
    amber: "bg-amber-500/10 text-amber-500",
  };
  return (
    <article className="group rounded-2xl bg-card border border-border/60 p-4 hover:shadow-md transition">
      <div className="flex items-start gap-3">
        <div className={\`grid h-12 w-12 place-items-center rounded-xl \${tones[doc.color] || tones.sky}\`}>
          <FileText className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{doc.name}</p>
          <p className="mt-0.5 text-xs text-muted-foreground uppercase font-medium">{doc.ext}</p>
        </div>
        <button className="opacity-0 group-hover:opacity-100 transition">
          <MoreVertical className="h-4 w-4 text-muted-foreground" />
        </button>
      </div>
      <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{doc.size}</span>
        <span>{doc.modified}</span>
      </div>
    </article>
  );
}`,
};

export const KOKO_HABIT_HEATMAP: Snippet = {
  name: "Habit heatmap (GitHub-style contribution grid)",
  why: "Habit/streak apps need a 7×N grid of intensity-tinted squares — instantly readable progress.",
  code: `function HabitHeatmap({ data }) {
  // data: number[][] — rows × cols of 0-4 intensity
  const tones = [
    "bg-muted",
    "bg-emerald-500/30",
    "bg-emerald-500/55",
    "bg-emerald-500/80",
    "bg-emerald-500",
  ];
  return (
    <div className="rounded-2xl bg-card border border-border/60 p-4">
      <div className="grid grid-flow-col grid-rows-7 gap-1">
        {data.flatMap((col, ci) =>
          col.map((v, ri) => (
            <span key={\`\${ci}-\${ri}\`}
              className={\`h-3 w-3 rounded-sm \${tones[v]}\`}
              title={\`\${v} sessions\`} />
          ))
        )}
      </div>
      <div className="mt-3 flex items-center justify-end gap-1 text-[10px] text-muted-foreground">
        <span>Less</span>
        {tones.map((t, i) => <span key={i} className={\`h-2.5 w-2.5 rounded-sm \${t}\`} />)}
        <span>More</span>
      </div>
    </div>
  );
}`,
};

export const KOKO_RIDE_DRIVER_CARD: Snippet = {
  name: "Ride-share driver-arriving card (map snippet feel)",
  why: "Ride/delivery apps need a driver card: avatar, vehicle, plate, ETA, call/message buttons.",
  uses: ["lucide-react: Phone, MessageCircle, Star"],
  code: `function DriverCard({ driver, eta }) {
  return (
    <section className="rounded-3xl bg-card border border-border/60 p-4 shadow-lg">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">Arriving in</p>
        <p className="text-2xl font-bold tabular-nums">{eta} <span className="text-sm font-medium">min</span></p>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <img src={driver.avatar} alt="" className="h-12 w-12 rounded-full object-cover ring-2 ring-primary/30" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{driver.name}</p>
          <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Star className="h-3 w-3 fill-amber-400 text-amber-400" /> {driver.rating} · {driver.trips} trips
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-bold">{driver.plate}</p>
          <p className="text-xs text-muted-foreground">{driver.vehicle}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className="inline-flex items-center justify-center gap-2 rounded-2xl bg-muted py-2.5 text-sm font-semibold hover:bg-muted/70">
          <MessageCircle className="h-4 w-4" /> Message
        </button>
        <button className="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary text-primary-foreground py-2.5 text-sm font-semibold hover:scale-[1.02] transition">
          <Phone className="h-4 w-4" /> Call
        </button>
      </div>
    </section>
  );
}`,
};

export const KOKO_PASSWORD_ENTRY: Snippet = {
  name: "Password manager vault entry",
  why: "Password apps need entry rows with site icon, masked password reveal, copy button.",
  uses: ["lucide-react: Eye, EyeOff, Copy, Globe"],
  code: `function VaultEntry({ entry }) {
  const [show, setShow] = React.useState(false);
  return (
    <li className="flex items-center gap-3 rounded-2xl bg-card border border-border/60 p-3">
      <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
        <Globe className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{entry.site}</p>
        <p className="text-xs text-muted-foreground">{entry.username}</p>
      </div>
      <p className="font-mono text-xs tabular-nums tracking-wider w-24 text-right">
        {show ? entry.password : "••••••••"}
      </p>
      <button onClick={() => setShow(!show)} className="text-muted-foreground hover:text-foreground">
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
      <button className="text-muted-foreground hover:text-primary">
        <Copy className="h-4 w-4" />
      </button>
    </li>
  );
}`,
};

export const KOKO_QUIZ_CARD: Snippet = {
  name: "Quiz question card with multi-choice + progress",
  why: "Quiz/learning apps need a big question + 4 selectable answer cards + progress bar above.",
  code: `function QuizCard({ question, choices, selected, onSelect, step, total }) {
  return (
    <section className="rounded-3xl bg-card border border-border/60 p-5">
      <div className="mb-4 flex items-center gap-2 text-xs">
        <span className="rounded-full bg-primary/10 text-primary px-2 py-0.5 font-bold">
          {step}/{total}
        </span>
        <div className="flex-1 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-all duration-500"
            style={{ width: \`\${(step / total) * 100}%\` }} />
        </div>
      </div>
      <h2 className="text-xl font-bold leading-snug">{question}</h2>
      <ul className="mt-5 space-y-2.5">
        {choices.map((c, i) => {
          const on = selected === c.id;
          const letter = String.fromCharCode(65 + i);
          return (
            <li key={c.id}>
              <button onClick={() => onSelect(c.id)}
                className={\`w-full flex items-center gap-3 rounded-2xl border-2 p-3.5 text-left transition
                  \${on
                    ? "border-primary bg-primary/10"
                    : "border-border hover:border-primary/40"}\`}>
                <span className={\`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold
                  \${on ? "bg-primary text-primary-foreground" : "bg-muted"}\`}>
                  {letter}
                </span>
                <span className="text-sm font-medium">{c.text}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}`,
};
