// ─────────────────────────────────────────────────────────────────────
// Phase 3: Curated Premium Component Library
//
// Pre-built reference components the agent can COPY OR ADAPT during a
// scratch build. Compact, self-contained, Tailwind + lucide-react + framer-
// motion only (matches the project's allowed deps).
//
// Token economy:
//   - Snippets are appended to the domain hint ONLY on iter 0 of a scratch
//     build (same gate as renderDomainHint).
//   - Each domain ships with 2-3 signature snippets (~150-300 tokens each).
//   - Domains we don't have specific snippets for fall through to SHARED.
//
// Naming convention: snippets use generic identifiers (e.g. PrimaryCard,
// SectionHeader). The agent is instructed to RENAME + RESKIN them to fit
// the user's brief — never copy verbatim.
// ─────────────────────────────────────────────────────────────────────

export interface Snippet {
  name: string;        // human label, e.g. "Sticky mini-player with scrub bar"
  why: string;         // one line: why this matters for the domain
  code: string;        // self-contained JSX (no imports — listed in `uses`)
  uses?: string[];     // npm deps + lucide icons used
}

// ─── Shared snippets — used as fallback for domains without specifics ───
const HERO_GRADIENT: Snippet = {
  name: "Gradient hero card with focal CTA",
  why: "Every premium app opens with a single hero with clear focal contrast.",
  uses: ["framer-motion", "lucide-react: ArrowRight"],
  code: `function HeroCard({ title, subtitle, cta = "Get started", onCta }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      className="relative overflow-hidden rounded-3xl p-6 sm:p-8
        bg-gradient-to-br from-primary via-primary/90 to-primary/60
        text-primary-foreground shadow-[0_20px_60px_-20px_hsl(var(--primary)/0.5)]">
      <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-3xl" />
      <p className="text-xs uppercase tracking-[0.2em] opacity-80">{subtitle}</p>
      <h1 className="mt-2 text-3xl sm:text-4xl font-bold leading-tight">{title}</h1>
      <button onClick={onCta}
        className="mt-6 inline-flex items-center gap-2 rounded-full bg-white text-primary
          px-5 py-2.5 text-sm font-semibold hover:scale-[1.02] transition">
        {cta} <ArrowRight className="h-4 w-4" />
      </button>
    </motion.section>
  );
}`,
};

const STAT_PILL: Snippet = {
  name: "Stat pill row (3-up KPI strip)",
  why: "Numbers-at-a-glance row gives instant authority. Use sparingly — 3 max.",
  code: `function StatPills({ items }) {
  // items: [{ label, value, delta? }]
  return (
    <div className="grid grid-cols-3 gap-3">
      {items.map((s) => (
        <div key={s.label}
          className="rounded-2xl border border-border bg-card/60 backdrop-blur p-3">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{s.label}</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{s.value}</p>
          {s.delta && <p className="text-xs text-emerald-500 font-medium">{s.delta}</p>}
        </div>
      ))}
    </div>
  );
}`,
};

const SECTION_HEADER: Snippet = {
  name: "Section header with action",
  why: "Every horizontal carousel / grid needs a titled header — never a plain string.",
  uses: ["lucide-react: ChevronRight"],
  code: `function SectionHeader({ title, action = "See all", onAction }) {
  return (
    <header className="flex items-end justify-between mb-3">
      <h2 className="text-lg font-bold tracking-tight">{title}</h2>
      {onAction && (
        <button onClick={onAction}
          className="text-xs font-medium text-primary inline-flex items-center gap-0.5 hover:gap-1 transition-all">
          {action} <ChevronRight className="h-3.5 w-3.5" />
        </button>
      )}
    </header>
  );
}`,
};

const BOTTOM_NAV: Snippet = {
  name: "Premium bottom nav (mobile)",
  why: "Mobile-first apps need a sticky bottom nav with 4-5 tabs and an active indicator.",
  uses: ["lucide-react: any 4 icons"],
  code: `function BottomNav({ tabs, active, onChange }) {
  // tabs: [{ id, label, Icon }]
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md
      border-t border-border bg-background/85 backdrop-blur-lg">
      <ul className="grid grid-cols-4">
        {tabs.map((t) => {
          const on = active === t.id;
          return (
            <li key={t.id}>
              <button onClick={() => onChange(t.id)}
                className="flex w-full flex-col items-center gap-0.5 py-2.5">
                <t.Icon className={\`h-5 w-5 \${on ? "text-primary" : "text-muted-foreground"}\`} />
                <span className={\`text-[10px] font-medium \${on ? "text-primary" : "text-muted-foreground"}\`}>{t.label}</span>
                {on && <span className="absolute -top-px h-0.5 w-8 bg-primary rounded-full" />}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}`,
};

const SHARED: Snippet[] = [HERO_GRADIENT, SECTION_HEADER, STAT_PILL, BOTTOM_NAV];

// ─── Domain-specific snippet libraries ──────────────────────────────────

const PODCAST_PLAYER: Snippet = {
  name: "Sticky mini-player with scrub bar",
  why: "The defining UX of any audio app. Persists across navigation; tap expands.",
  uses: ["lucide-react: Play, Pause, SkipForward"],
  code: `function MiniPlayer({ track, playing, progress, onToggle, onNext }) {
  // progress: 0..1
  return (
    <div className="fixed inset-x-2 bottom-16 z-40 mx-auto max-w-md
      rounded-2xl border border-white/10 bg-zinc-900/90 backdrop-blur-xl
      shadow-[0_20px_50px_-15px_rgba(0,0,0,0.6)] overflow-hidden">
      <div className="h-1 bg-white/10">
        <div className="h-full bg-gradient-to-r from-fuchsia-500 to-orange-400"
          style={{ width: \`\${progress * 100}%\` }} />
      </div>
      <div className="flex items-center gap-3 p-3">
        <img src={track.cover} alt="" className="h-10 w-10 rounded-lg object-cover" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">{track.title}</p>
          <p className="truncate text-xs text-white/60">{track.show}</p>
        </div>
        <button onClick={onToggle} className="grid h-9 w-9 place-items-center rounded-full bg-white text-zinc-900">
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-px" />}
        </button>
        <button onClick={onNext} className="grid h-8 w-8 place-items-center rounded-full text-white/80 hover:text-white">
          <SkipForward className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}`,
};

const PODCAST_SHOWCARD: Snippet = {
  name: "Show carousel card (square cover + title + host)",
  why: "Horizontal show carousels are the spine of podcast discovery — never plain text lists.",
  code: `function ShowCard({ show }) {
  return (
    <button className="group w-36 shrink-0 text-left">
      <div className="relative aspect-square overflow-hidden rounded-2xl">
        <img src={show.cover} alt="" className="h-full w-full object-cover
          transition-transform duration-500 group-hover:scale-110" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
        <span className="absolute bottom-2 left-2 rounded-full bg-white/20 backdrop-blur px-2 py-0.5
          text-[10px] font-medium text-white">{show.episodes} EP</span>
      </div>
      <p className="mt-2 truncate text-sm font-semibold">{show.title}</p>
      <p className="truncate text-xs text-muted-foreground">{show.host}</p>
    </button>
  );
}`,
};

const ECOM_PRODUCT_CARD: Snippet = {
  name: "Product card with wishlist + price",
  why: "Product cards must show image, name, price, AND a heart/wishlist micro-action.",
  uses: ["lucide-react: Heart"],
  code: `function ProductCard({ product, onWishlist, wished }) {
  return (
    <article className="group rounded-2xl bg-card overflow-hidden border border-border/50
      hover:shadow-lg hover:-translate-y-0.5 transition-all">
      <div className="relative aspect-[4/5] overflow-hidden bg-muted">
        <img src={product.image} alt={product.name}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
        <button onClick={() => onWishlist(product.id)}
          className="absolute top-2 right-2 grid h-9 w-9 place-items-center rounded-full
            bg-background/85 backdrop-blur shadow-sm">
          <Heart className={\`h-4 w-4 \${wished ? "fill-rose-500 text-rose-500" : "text-foreground"}\`} />
        </button>
        {product.badge && (
          <span className="absolute top-2 left-2 rounded-full bg-foreground text-background
            px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">{product.badge}</span>
        )}
      </div>
      <div className="p-3">
        <p className="text-xs text-muted-foreground">{product.brand}</p>
        <h3 className="mt-0.5 text-sm font-semibold line-clamp-1">{product.name}</h3>
        <p className="mt-1 text-base font-bold">\${product.price}</p>
      </div>
    </article>
  );
}`,
};

const FITNESS_RING: Snippet = {
  name: "Circular progress ring (Apple-Fitness style)",
  why: "The signature visual of any health/fitness app — animated SVG ring beats a plain number.",
  code: `function ProgressRing({ value = 0, max = 100, size = 140, label, sub }) {
  const r = (size - 14) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.min(value / max, 1);
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size/2} cy={size/2} r={r} strokeWidth="10"
          className="fill-none stroke-muted" />
        <circle cx={size/2} cy={size/2} r={r} strokeWidth="10" strokeLinecap="round"
          className="fill-none stroke-primary transition-[stroke-dashoffset] duration-700"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="text-3xl font-bold tabular-nums">{Math.round(pct * 100)}%</p>
          <p className="text-xs text-muted-foreground">{label}</p>
          {sub && <p className="text-[10px] text-muted-foreground mt-0.5">{sub}</p>}
        </div>
      </div>
    </div>
  );
}`,
};

const BANKING_BALANCE: Snippet = {
  name: "Glassmorphic balance card with quick actions",
  why: "Hero of any banking/wallet app — big balance, mini chart, send/receive/topup buttons.",
  uses: ["lucide-react: ArrowUpRight, ArrowDownLeft, Plus, Eye"],
  code: `function BalanceCard({ balance, currency = "$", onSend, onReceive, onTopup }) {
  return (
    <div className="relative overflow-hidden rounded-3xl p-5
      bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-700 text-white
      shadow-[0_20px_60px_-20px_rgba(79,70,229,0.6)]">
      <div className="absolute -right-10 -bottom-10 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
      <div className="flex items-center justify-between">
        <p className="text-xs uppercase tracking-[0.2em] opacity-70">Total balance</p>
        <Eye className="h-4 w-4 opacity-70" />
      </div>
      <p className="mt-2 text-4xl font-bold tabular-nums">
        {currency}{balance.toLocaleString()}
      </p>
      <div className="mt-5 grid grid-cols-3 gap-2">
        {[
          { Icon: ArrowUpRight, label: "Send", on: onSend },
          { Icon: ArrowDownLeft, label: "Receive", on: onReceive },
          { Icon: Plus, label: "Top up", on: onTopup },
        ].map((a) => (
          <button key={a.label} onClick={a.on}
            className="flex flex-col items-center gap-1 rounded-xl bg-white/15 backdrop-blur py-2.5
              hover:bg-white/25 transition">
            <a.Icon className="h-4 w-4" />
            <span className="text-[11px] font-medium">{a.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}`,
};

const BANKING_TX: Snippet = {
  name: "Transaction row with category icon",
  why: "Transactions list with avatar/icon + amount sign + category — never plain rows of strings.",
  uses: ["lucide-react: any category icon e.g. Coffee, ShoppingBag"],
  code: `function TxRow({ tx }) {
  // tx: { id, name, category, amount, when, Icon, incoming? }
  return (
    <li className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-muted/50 transition">
      <div className="grid h-10 w-10 place-items-center rounded-full bg-muted">
        <tx.Icon className="h-4 w-4 text-foreground/70" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{tx.name}</p>
        <p className="text-xs text-muted-foreground">{tx.category} · {tx.when}</p>
      </div>
      <span className={\`text-sm font-bold tabular-nums \${tx.incoming ? "text-emerald-500" : "text-foreground"}\`}>
        {tx.incoming ? "+" : "-"}\${Math.abs(tx.amount).toFixed(2)}
      </span>
    </li>
  );
}`,
};

const FOOD_DISH_CARD: Snippet = {
  name: "Dish card with rating + delivery time",
  why: "Food apps live or die on appetizing imagery + clear rating + ETA.",
  uses: ["lucide-react: Star, Clock"],
  code: `function DishCard({ dish }) {
  return (
    <article className="group flex gap-3 rounded-2xl bg-card p-2.5 border border-border/40
      hover:shadow-md transition">
      <img src={dish.image} alt={dish.name}
        className="h-20 w-20 rounded-xl object-cover" />
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className="truncate text-sm font-semibold">{dish.name}</h3>
        <p className="line-clamp-1 text-xs text-muted-foreground">{dish.desc}</p>
        <div className="mt-auto flex items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 text-amber-500 font-medium">
            <Star className="h-3 w-3 fill-amber-500" /> {dish.rating}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" /> {dish.eta} min
          </span>
        </div>
      </div>
      <p className="self-start text-sm font-bold">\${dish.price}</p>
    </article>
  );
}`,
};

const CHAT_BUBBLE: Snippet = {
  name: "Asymmetric chat bubble (sent/received)",
  why: "Chat apps need a clear bubble shape difference + tail + timestamp on hover.",
  code: `function Bubble({ msg, mine }) {
  return (
    <div className={\`flex \${mine ? "justify-end" : "justify-start"}\`}>
      <div className={\`max-w-[78%] rounded-2xl px-3.5 py-2 text-sm leading-snug
        \${mine
          ? "bg-primary text-primary-foreground rounded-br-md"
          : "bg-muted text-foreground rounded-bl-md"}\`}>
        <p>{msg.text}</p>
        <p className={\`mt-1 text-[10px] \${mine ? "text-primary-foreground/70" : "text-muted-foreground"} text-right\`}>
          {msg.time}
        </p>
      </div>
    </div>
  );
}`,
};

const SOCIAL_FEED_POST: Snippet = {
  name: "Feed post with double-tap heart + actions",
  why: "Social posts need avatar header, full-bleed media, and a like/comment/share row.",
  uses: ["lucide-react: Heart, MessageCircle, Send, Bookmark"],
  code: `function FeedPost({ post, liked, onLike }) {
  return (
    <article className="rounded-2xl bg-card border border-border/40 overflow-hidden">
      <header className="flex items-center gap-3 p-3">
        <img src={post.user.avatar} alt="" className="h-9 w-9 rounded-full object-cover" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-tight">{post.user.name}</p>
          <p className="text-[11px] text-muted-foreground">{post.location}</p>
        </div>
      </header>
      <img src={post.image} alt="" className="aspect-square w-full object-cover" />
      <div className="flex items-center gap-4 px-3 py-2.5">
        <button onClick={onLike}>
          <Heart className={\`h-6 w-6 \${liked ? "fill-rose-500 text-rose-500" : ""}\`} />
        </button>
        <MessageCircle className="h-6 w-6" />
        <Send className="h-6 w-6" />
        <Bookmark className="ml-auto h-6 w-6" />
      </div>
      <p className="px-3 pb-1 text-sm font-semibold">{post.likes.toLocaleString()} likes</p>
      <p className="px-3 pb-3 text-sm">
        <span className="font-semibold">{post.user.name}</span> {post.caption}
      </p>
    </article>
  );
}`,
};

const TRAVEL_DESTINATION: Snippet = {
  name: "Destination card with overlay + price",
  why: "Travel/hotel apps demand cinematic full-bleed imagery with price overlaid.",
  uses: ["lucide-react: MapPin, Star"],
  code: `function DestinationCard({ place }) {
  return (
    <article className="group relative aspect-[3/4] overflow-hidden rounded-3xl">
      <img src={place.image} alt={place.name}
        className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
      <div className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full
        bg-black/40 backdrop-blur px-2 py-1 text-[11px] text-white">
        <Star className="h-3 w-3 fill-amber-400 text-amber-400" /> {place.rating}
      </div>
      <div className="absolute inset-x-3 bottom-3 text-white">
        <p className="inline-flex items-center gap-1 text-[11px] opacity-80">
          <MapPin className="h-3 w-3" /> {place.country}
        </p>
        <h3 className="text-lg font-bold">{place.name}</h3>
        <p className="mt-0.5 text-sm">
          <span className="text-base font-bold">\${place.price}</span>
          <span className="opacity-70"> / night</span>
        </p>
      </div>
    </article>
  );
}`,
};

const NEWS_HEADLINE: Snippet = {
  name: "Editorial news card (image + meta + title)",
  why: "News apps need editorial typography hierarchy + category tag + read-time.",
  uses: ["lucide-react: Clock"],
  code: `function NewsCard({ article }) {
  return (
    <article className="group grid grid-cols-[1fr_88px] gap-3 py-3 border-b border-border/50">
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-wider font-semibold text-primary">{article.category}</p>
        <h3 className="mt-1 text-base font-bold leading-snug line-clamp-3 group-hover:underline">
          {article.title}
        </h3>
        <p className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Clock className="h-3 w-3" /> {article.readMin} min · {article.source}
        </p>
      </div>
      <img src={article.image} alt="" className="h-22 w-22 rounded-xl object-cover" />
    </article>
  );
}`,
};

const CRYPTO_TICKER: Snippet = {
  name: "Crypto ticker row with sparkline + change %",
  why: "Crypto/finance apps need monospaced numerals, color-coded change, mini sparkline.",
  code: `function CoinRow({ coin }) {
  // coin: { id, symbol, name, price, change, sparkline: number[] }
  const up = coin.change >= 0;
  const max = Math.max(...coin.sparkline), min = Math.min(...coin.sparkline);
  const points = coin.sparkline.map((v, i) =>
    \`\${(i / (coin.sparkline.length - 1)) * 60},\${20 - ((v - min) / (max - min || 1)) * 18}\`
  ).join(" ");
  return (
    <li className="flex items-center gap-3 px-2 py-3 rounded-xl hover:bg-muted/50">
      <div className="grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-primary text-xs font-bold">
        {coin.symbol.slice(0, 3)}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{coin.name}</p>
        <p className="text-xs text-muted-foreground">{coin.symbol.toUpperCase()}</p>
      </div>
      <svg width="60" height="20" className={up ? "text-emerald-500" : "text-rose-500"}>
        <polyline fill="none" stroke="currentColor" strokeWidth="1.5" points={points} />
      </svg>
      <div className="text-right tabular-nums">
        <p className="text-sm font-bold">\${coin.price.toLocaleString()}</p>
        <p className={\`text-xs font-medium \${up ? "text-emerald-500" : "text-rose-500"}\`}>
          {up ? "+" : ""}{coin.change.toFixed(2)}%
        </p>
      </div>
    </li>
  );
}`,
};

const TODO_TASK: Snippet = {
  name: "Animated checkbox task row",
  why: "Productivity apps need delightful micro-interactions on completion (strike-through + fade).",
  uses: ["framer-motion", "lucide-react: Check"],
  code: `function TaskRow({ task, onToggle }) {
  return (
    <motion.li layout
      className="group flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-muted/40">
      <button onClick={() => onToggle(task.id)}
        className={\`grid h-5 w-5 place-items-center rounded-md border-2 transition
          \${task.done
            ? "bg-primary border-primary text-primary-foreground"
            : "border-border hover:border-primary"}\`}>
        {task.done && <Check className="h-3 w-3" strokeWidth={3} />}
      </button>
      <span className={\`flex-1 text-sm transition
        \${task.done ? "text-muted-foreground line-through" : ""}\`}>
        {task.title}
      </span>
      {task.priority && (
        <span className="rounded-full bg-amber-500/15 text-amber-600 text-[10px] font-semibold px-2 py-0.5">
          {task.priority}
        </span>
      )}
    </motion.li>
  );
}`,
};

const WEATHER_HERO: Snippet = {
  name: "Weather hero with temperature + condition",
  why: "Weather apps need a giant temperature, location, and an evocative gradient matching the condition.",
  uses: ["lucide-react: Sun, Cloud, MapPin"],
  code: `function WeatherHero({ city, temp, condition, high, low }) {
  return (
    <section className="relative overflow-hidden rounded-3xl p-6 text-white
      bg-gradient-to-br from-sky-400 via-sky-500 to-indigo-600
      shadow-[0_20px_60px_-20px_rgba(56,189,248,0.5)]">
      <div className="flex items-center gap-1 text-sm opacity-90">
        <MapPin className="h-3.5 w-3.5" /> {city}
      </div>
      <div className="mt-3 flex items-end gap-3">
        <p className="text-7xl font-thin leading-none tabular-nums">{temp}°</p>
        <Sun className="mb-2 h-10 w-10 opacity-90" />
      </div>
      <p className="mt-1 text-base font-medium">{condition}</p>
      <p className="mt-1 text-sm opacity-80">H:{high}°  L:{low}°</p>
    </section>
  );
}`,
};

const KANBAN_COLUMN: Snippet = {
  name: "Kanban column with task cards + WIP count",
  why: "Kanban apps need column headers with count + draggable-feeling card stacks.",
  code: `function KanbanColumn({ title, tasks, accent = "primary" }) {
  return (
    <section className="w-72 shrink-0 rounded-2xl bg-muted/40 p-3">
      <header className="mb-3 flex items-center gap-2">
        <span className={\`h-2 w-2 rounded-full bg-\${accent}\`} />
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="ml-auto rounded-full bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {tasks.length}
        </span>
      </header>
      <ul className="space-y-2">
        {tasks.map((t) => (
          <li key={t.id} className="rounded-xl bg-background border border-border/50 p-3
            shadow-sm hover:shadow-md hover:-translate-y-0.5 transition cursor-grab active:cursor-grabbing">
            <p className="text-sm font-medium leading-snug">{t.title}</p>
            <div className="mt-2 flex items-center gap-2">
              {t.tags?.map((tag) => (
                <span key={tag} className="rounded bg-primary/10 text-primary text-[10px] px-1.5 py-0.5 font-medium">{tag}</span>
              ))}
              {t.assignee && (
                <img src={t.assignee.avatar} alt="" className="ml-auto h-5 w-5 rounded-full" />
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}`,
};

const DATING_SWIPE: Snippet = {
  name: "Swipeable profile card with overlay",
  why: "Dating apps need full-bleed photo cards with name+age overlay and stack effect.",
  uses: ["lucide-react: Heart, X, MapPin"],
  code: `function ProfileCard({ profile }) {
  return (
    <div className="relative aspect-[3/4] w-full max-w-sm overflow-hidden rounded-3xl
      shadow-[0_30px_60px_-20px_rgba(0,0,0,0.4)] mx-auto">
      <img src={profile.photo} alt={profile.name}
        className="h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
      <div className="absolute inset-x-5 bottom-20 text-white">
        <h2 className="text-2xl font-bold">{profile.name}, <span className="font-light">{profile.age}</span></h2>
        <p className="mt-1 inline-flex items-center gap-1 text-sm opacity-90">
          <MapPin className="h-3.5 w-3.5" /> {profile.distance} km away
        </p>
        <p className="mt-2 text-sm line-clamp-2 opacity-90">{profile.bio}</p>
      </div>
      <div className="absolute inset-x-0 bottom-5 flex justify-center gap-6">
        <button className="grid h-14 w-14 place-items-center rounded-full bg-white shadow-lg">
          <X className="h-6 w-6 text-rose-500" strokeWidth={3} />
        </button>
        <button className="grid h-14 w-14 place-items-center rounded-full bg-rose-500 shadow-lg">
          <Heart className="h-6 w-6 text-white fill-white" />
        </button>
      </div>
    </div>
  );
}`,
};

const AICHAT_MESSAGE: Snippet = {
  name: "AI chat message with streaming cursor + actions",
  why: "AI apps need clear user/assistant differentiation + copy/regenerate hover actions.",
  uses: ["lucide-react: Copy, RotateCw, ThumbsUp"],
  code: `function AiMessage({ msg, streaming }) {
  const isUser = msg.role === "user";
  return (
    <div className={\`group flex gap-3 \${isUser ? "flex-row-reverse" : ""}\`}>
      <div className={\`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-xs font-bold
        \${isUser ? "bg-primary text-primary-foreground" : "bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white"}\`}>
        {isUser ? "U" : "AI"}
      </div>
      <div className={\`max-w-[80%] \${isUser ? "text-right" : ""}\`}>
        <div className={\`inline-block rounded-2xl px-4 py-2.5 text-sm leading-relaxed
          \${isUser
            ? "bg-primary text-primary-foreground rounded-br-md"
            : "bg-muted rounded-bl-md"}\`}>
          {msg.content}
          {streaming && <span className="ml-0.5 inline-block h-3 w-1.5 align-middle bg-current animate-pulse" />}
        </div>
        {!isUser && !streaming && (
          <div className="mt-1 flex gap-1 opacity-0 group-hover:opacity-100 transition">
            <button className="rounded p-1 hover:bg-muted"><Copy className="h-3.5 w-3.5" /></button>
            <button className="rounded p-1 hover:bg-muted"><RotateCw className="h-3.5 w-3.5" /></button>
            <button className="rounded p-1 hover:bg-muted"><ThumbsUp className="h-3.5 w-3.5" /></button>
          </div>
        )}
      </div>
    </div>
  );
}`,
};

const MEDITATION_SESSION: Snippet = {
  name: "Meditation session card with duration + breathing orb",
  why: "Meditation apps need calming gradients, soft shadows, breathing-orb visualization.",
  uses: ["lucide-react: Play"],
  code: `function SessionCard({ session }) {
  return (
    <article className="relative overflow-hidden rounded-3xl p-5
      bg-gradient-to-br from-emerald-300 via-teal-400 to-cyan-500 text-white">
      <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/20 blur-2xl animate-pulse" />
      <p className="text-[11px] uppercase tracking-[0.2em] opacity-80">{session.category}</p>
      <h3 className="mt-1 text-xl font-bold">{session.title}</h3>
      <p className="mt-1 text-sm opacity-90">{session.duration} min · {session.guide}</p>
      <button className="mt-4 inline-flex items-center gap-2 rounded-full bg-white text-emerald-700
        px-4 py-2 text-sm font-semibold hover:scale-[1.02] transition">
        <Play className="h-4 w-4 fill-current" /> Begin
      </button>
    </article>
  );
}`,
};

const PORTFOLIO_PROJECT: Snippet = {
  name: "Portfolio project tile with hover reveal",
  why: "Portfolio sites need editorial project tiles — image + title slides up on hover.",
  uses: ["lucide-react: ArrowUpRight"],
  code: `function ProjectTile({ project }) {
  return (
    <a href={project.url} className="group relative block aspect-[4/3] overflow-hidden rounded-2xl">
      <img src={project.image} alt={project.title}
        className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent
        opacity-90 group-hover:opacity-100" />
      <div className="absolute inset-x-5 bottom-5 text-white">
        <p className="text-[11px] uppercase tracking-[0.2em] opacity-80">{project.category}</p>
        <h3 className="mt-1 text-xl font-bold">{project.title}</h3>
        <span className="mt-2 inline-flex items-center gap-1 text-sm font-medium opacity-0
          translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition">
          View case study <ArrowUpRight className="h-4 w-4" />
        </span>
      </div>
    </a>
  );
}`,
};

const EVENTS_TICKET: Snippet = {
  name: "Event ticket card with date block + venue",
  why: "Events apps need calendar-style date blocks + venue line, never plain rows.",
  uses: ["lucide-react: MapPin, Users"],
  code: `function EventTicket({ event }) {
  const [m, d] = event.date.split(" ");
  return (
    <article className="flex gap-4 rounded-2xl bg-card p-3 border border-border/50
      hover:shadow-lg transition">
      <div className="grid place-items-center w-16 shrink-0 rounded-xl bg-primary/10 text-primary py-2">
        <p className="text-[10px] uppercase font-bold tracking-wider">{m}</p>
        <p className="text-2xl font-bold leading-none">{d}</p>
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold line-clamp-1">{event.title}</h3>
        <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
          <MapPin className="h-3 w-3" /> {event.venue}
        </p>
        <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Users className="h-3 w-3" /> {event.attendees} going
        </p>
      </div>
      <span className="self-start rounded-full bg-foreground text-background text-[10px] font-bold uppercase px-2 py-1">
        {event.price === 0 ? "Free" : \`$\${event.price}\`}
      </span>
    </article>
  );
}`,
};

const NOTES_CARD: Snippet = {
  name: "Sticky-note card (masonry-friendly)",
  why: "Notes apps need colorful sticky-note feel with varied heights for a masonry grid.",
  code: `function NoteCard({ note }) {
  // note: { id, title, body, color: 'amber'|'rose'|'sky'|'violet'|'emerald', updated }
  const tones = {
    amber:   "bg-amber-100 text-amber-900",
    rose:    "bg-rose-100 text-rose-900",
    sky:     "bg-sky-100 text-sky-900",
    violet:  "bg-violet-100 text-violet-900",
    emerald: "bg-emerald-100 text-emerald-900",
  };
  return (
    <article className={\`break-inside-avoid rounded-2xl p-4 \${tones[note.color]}
      shadow-[0_4px_20px_-8px_rgba(0,0,0,0.15)] hover:-rotate-1 hover:shadow-lg transition\`}>
      <h3 className="text-sm font-bold">{note.title}</h3>
      <p className="mt-2 text-sm leading-relaxed whitespace-pre-line">{note.body}</p>
      <p className="mt-3 text-[10px] opacity-60">{note.updated}</p>
    </article>
  );
}`,
};

const VIDEO_THUMB: Snippet = {
  name: "Video thumbnail with duration + progress bar",
  why: "Video apps need 16:9 thumbs with duration overlay + watched-progress bar.",
  uses: ["lucide-react: Play"],
  code: `function VideoThumb({ video }) {
  return (
    <article className="group">
      <div className="relative aspect-video overflow-hidden rounded-xl bg-muted">
        <img src={video.thumb} alt={video.title}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
        <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-mono text-white">
          {video.duration}
        </span>
        {video.progress > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/30">
            <div className="h-full bg-rose-500" style={{ width: \`\${video.progress * 100}%\` }} />
          </div>
        )}
        <div className="absolute inset-0 grid place-items-center bg-black/0 group-hover:bg-black/30 transition">
          <Play className="h-12 w-12 text-white opacity-0 group-hover:opacity-100 fill-white" />
        </div>
      </div>
      <div className="mt-2 flex gap-3">
        <img src={video.channel.avatar} alt="" className="h-9 w-9 rounded-full" />
        <div className="min-w-0">
          <h3 className="text-sm font-semibold leading-snug line-clamp-2">{video.title}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{video.channel.name} · {video.views} views</p>
        </div>
      </div>
    </article>
  );
}`,
};

// ─── Domain → snippets mapping ──────────────────────────────────────────
// Domains not listed here fall through to SHARED only.
const DOMAIN_SNIPPETS: Record<string, Snippet[]> = {
  podcast:      [PODCAST_PLAYER, PODCAST_SHOWCARD, SECTION_HEADER],
  music:        [PODCAST_PLAYER, PODCAST_SHOWCARD, SECTION_HEADER],
  video:        [VIDEO_THUMB, SECTION_HEADER],
  shortvideo:   [VIDEO_THUMB, SOCIAL_FEED_POST],
  ecommerce:    [ECOM_PRODUCT_CARD, HERO_GRADIENT, SECTION_HEADER],
  marketplace:  [ECOM_PRODUCT_CARD, SECTION_HEADER, BOTTOM_NAV],
  "food-delivery":  [FOOD_DISH_CARD, SECTION_HEADER, BOTTOM_NAV],
  "restaurant-menu": [FOOD_DISH_CARD, SECTION_HEADER],
  recipe:       [FOOD_DISH_CARD, SECTION_HEADER],
  fitness:      [FITNESS_RING, STAT_PILL, BOTTOM_NAV],
  running:      [FITNESS_RING, STAT_PILL],
  meditation:   [MEDITATION_SESSION, SECTION_HEADER],
  sleep:        [MEDITATION_SESSION, STAT_PILL],
  habit:        [TODO_TASK, FITNESS_RING, STAT_PILL],
  todo:         [TODO_TASK, SECTION_HEADER],
  notes:        [NOTES_CARD, SECTION_HEADER],
  kanban:       [KANBAN_COLUMN, TODO_TASK],
  calendar:     [EVENTS_TICKET, SECTION_HEADER],
  "social-feed": [SOCIAL_FEED_POST, BOTTOM_NAV],
  chat:         [CHAT_BUBBLE, BOTTOM_NAV],
  dating:       [DATING_SWIPE, BOTTOM_NAV],
  community:    [SOCIAL_FEED_POST, SECTION_HEADER],
  banking:      [BANKING_BALANCE, BANKING_TX, STAT_PILL],
  crypto:       [CRYPTO_TICKER, BANKING_BALANCE, STAT_PILL],
  expenses:     [BANKING_TX, STAT_PILL, SECTION_HEADER],
  invoice:      [BANKING_TX, STAT_PILL],
  news:         [NEWS_HEADLINE, SECTION_HEADER],
  blog:         [NEWS_HEADLINE, SECTION_HEADER],
  weather:      [WEATHER_HERO, STAT_PILL],
  travel:       [TRAVEL_DESTINATION, SECTION_HEADER],
  flights:      [TRAVEL_DESTINATION, SECTION_HEADER],
  hotel:        [TRAVEL_DESTINATION, STAT_PILL],
  rideshare:    [HERO_GRADIENT, BOTTOM_NAV],
  courses:      [VIDEO_THUMB, SECTION_HEADER, STAT_PILL],
  language:     [TODO_TASK, FITNESS_RING, STAT_PILL],
  quiz:         [TODO_TASK, STAT_PILL],
  "ai-chat":    [AICHAT_MESSAGE],
  password:     [STAT_PILL, SECTION_HEADER],
  realestate:   [TRAVEL_DESTINATION, SECTION_HEADER],
  jobs:         [EVENTS_TICKET, SECTION_HEADER],
  events:       [EVENTS_TICKET, SECTION_HEADER, BOTTOM_NAV],
  portfolio:    [PORTFOLIO_PROJECT, HERO_GRADIENT],
  linkinbio:    [HERO_GRADIENT, PORTFOLIO_PROJECT],
  fundraising:  [HERO_GRADIENT, STAT_PILL],
  photo:        [PORTFOLIO_PROJECT, SECTION_HEADER],
};

/**
 * Render snippets for a matched domain as a markdown block to append to the
 * domain hint. Returns "" if the domain isn't in our library (the agent will
 * still get the domain DNA + signature elements from renderDomainHint).
 */
export function renderDomainSnippets(domainId: string): string {
  const list = DOMAIN_SNIPPETS[domainId] ?? SHARED.slice(0, 3);
  if (list.length === 0) return "";

  const blocks = list.map((s, i) => {
    const usesLine = s.uses?.length ? `\n_Uses: ${s.uses.join(", ")}_` : "";
    return `### Reference ${i + 1}: ${s.name}
**Why:** ${s.why}${usesLine}

\`\`\`tsx
${s.code}
\`\`\``;
  });

  return [
    ``,
    `---`,
    ``,
    `## Premium component references (curated, ${list.length} snippets)`,
    ``,
    `These are PRODUCTION-QUALITY reference patterns for this domain. **Adapt them — don't copy verbatim.** Rename identifiers, swap colors to match your chosen palette, and integrate with your project structure. The goal is to absorb the visual sophistication (real shadows, gradients, hierarchy, spacing) — not to ship duplicate code.`,
    ``,
    `Required imports for the patterns below (add as needed):`,
    `\`\`\`ts`,
    `import { motion } from "framer-motion";`,
    `import { /* lucide icons listed per snippet */ } from "lucide-react";`,
    `\`\`\``,
    ``,
    ...blocks,
    ``,
    `**How to use these references:**`,
    `1. Identify which snippet maps to a "must-have element" from the domain hint above.`,
    `2. Create your own component file (rename it to match your brief — e.g. ShowCard → EpisodeCard).`,
    `3. Adapt the styling to your palette + theme tokens (use semantic tokens from index.css, not raw colors).`,
    `4. Wire it to real props from your data layer.`,
    `5. NEVER ship a screen that's just "<div>{title}</div>" when one of these patterns fits — the user will notice.`,
  ].join("\n");
}
