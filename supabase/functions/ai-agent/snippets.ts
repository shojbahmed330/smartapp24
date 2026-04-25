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

// ═══════════════════════════════════════════════════════════════════════
// KokonutUI-inspired premium snippets (Phase 3.5 expansion)
// Adapted patterns from kokonutui.com — Stripe-quality composed blocks.
// All converted to use semantic tokens (primary/muted/card) instead of raw
// colors so they auto-adapt to any theme the agent picks.
// ═══════════════════════════════════════════════════════════════════════

const KOKO_PRICING_CARD: Snippet = {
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

const KOKO_ACTION_LIST: Snippet = {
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

const KOKO_ANIMATED_NUMBER_CARD: Snippet = {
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

const KOKO_PROFILE_HEADER: Snippet = {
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

const KOKO_FILE_UPLOAD: Snippet = {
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

const KOKO_NOTIFICATION: Snippet = {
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

const KOKO_ONBOARDING_STEP: Snippet = {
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

const KOKO_SEARCH_BAR: Snippet = {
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

const KOKO_TIMELINE: Snippet = {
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

const KOKO_OTP_INPUT: Snippet = {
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

const KOKO_TOAST: Snippet = {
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

const KOKO_BOTTOM_SHEET: Snippet = {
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

const KOKO_EMPTY_STATE: Snippet = {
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

const KOKO_SEGMENTED_CONTROL: Snippet = {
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

const KOKO_LEADERBOARD: Snippet = {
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

const KOKO_BADGE_GRID: Snippet = {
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

const KOKO_INVOICE_LINE: Snippet = {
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

const KOKO_CART_ROW: Snippet = {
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

const KOKO_CHECKOUT_BAR: Snippet = {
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

const KOKO_REVIEW_CARD: Snippet = {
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

const KOKO_FAQ_ACCORDION: Snippet = {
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

const KOKO_INTEGRATION_CARD: Snippet = {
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

const KOKO_GAME_HUD: Snippet = {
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

const KOKO_DOC_CARD: Snippet = {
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

const KOKO_HABIT_HEATMAP: Snippet = {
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

const KOKO_RIDE_DRIVER_CARD: Snippet = {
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

const KOKO_PASSWORD_ENTRY: Snippet = {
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

const KOKO_QUIZ_CARD: Snippet = {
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

// ═══════════════════════════════════════════════════════════════════════
// ACETERNITY-STYLE: Hero + wow-effect snippets
// Big visual moments — landing heroes, glow CTAs, parallax cards, spotlight,
// aurora bg, bento grids, 3D tilt, animated borders.
// ═══════════════════════════════════════════════════════════════════════

const ACE_AURORA_HERO: Snippet = {
  name: "Aurora gradient hero with animated blobs",
  why: "Landing pages need an immediate 'wow' — soft animated aurora gradient is the modern Stripe/Linear signature.",
  uses: ["framer-motion", "lucide-react: ArrowRight, Sparkles"],
  code: `function AuroraHero({ eyebrow = "New", title, subtitle, cta = "Start free" }) {
  return (
    <section className="relative overflow-hidden rounded-3xl bg-background p-8 sm:p-14 text-center">
      <motion.div aria-hidden
        animate={{ x: [0, 40, -20, 0], y: [0, -30, 20, 0] }}
        transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
        className="absolute -top-32 left-1/4 h-96 w-96 rounded-full bg-primary/40 blur-[120px]" />
      <motion.div aria-hidden
        animate={{ x: [0, -50, 30, 0], y: [0, 40, -10, 0] }}
        transition={{ duration: 22, repeat: Infinity, ease: "easeInOut" }}
        className="absolute -bottom-32 right-1/4 h-96 w-96 rounded-full bg-accent/40 blur-[120px]" />
      <div className="relative">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/60 px-3 py-1 text-xs font-medium backdrop-blur">
          <Sparkles className="h-3 w-3 text-primary" /> {eyebrow}
        </span>
        <h1 className="mx-auto mt-5 max-w-3xl bg-gradient-to-br from-foreground via-foreground to-foreground/60 bg-clip-text text-4xl font-bold leading-[1.05] text-transparent sm:text-6xl">
          {title}
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-base text-muted-foreground sm:text-lg">{subtitle}</p>
        <button className="mt-7 inline-flex items-center gap-2 rounded-full bg-foreground px-5 py-3 text-sm font-semibold text-background shadow-[0_10px_40px_-10px_hsl(var(--foreground)/0.6)] transition hover:scale-[1.02]">
          {cta} <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}`,
};

const ACE_GLOW_CTA: Snippet = {
  name: "Glowing border CTA button (animated gradient ring)",
  why: "Premium products mark the primary action with an animated glowing border — drives conversion.",
  uses: ["framer-motion"],
  code: `function GlowCTA({ children = "Get started", onClick }) {
  return (
    <button onClick={onClick} className="group relative inline-flex overflow-hidden rounded-full p-[1.5px] focus:outline-none">
      <span className="absolute inset-[-1000%] animate-[spin_3s_linear_infinite] bg-[conic-gradient(from_90deg_at_50%_50%,hsl(var(--primary))_0%,hsl(var(--accent))_50%,hsl(var(--primary))_100%)]" />
      <span className="relative inline-flex h-full w-full items-center justify-center rounded-full bg-background px-6 py-2.5 text-sm font-semibold text-foreground backdrop-blur transition group-hover:bg-background/80">
        {children}
      </span>
    </button>
  );
}`,
};

const ACE_SPOTLIGHT_CARD: Snippet = {
  name: "Spotlight card with cursor-tracking glow",
  why: "Mouse-following spotlight on feature cards is the Linear/Vercel signature — feels alive without being noisy.",
  uses: ["lucide-react: any feature icon"],
  code: `function SpotlightCard({ icon: Icon, title, body }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const onMove = (e: React.MouseEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    ref.current!.style.setProperty("--x", \`\${e.clientX - r.left}px\`);
    ref.current!.style.setProperty("--y", \`\${e.clientY - r.top}px\`);
  };
  return (
    <div ref={ref} onMouseMove={onMove}
      className="group relative overflow-hidden rounded-2xl border border-border bg-card p-6 transition hover:border-primary/40">
      <div aria-hidden
        className="pointer-events-none absolute -inset-px opacity-0 transition duration-300 group-hover:opacity-100"
        style={{ background: "radial-gradient(400px circle at var(--x) var(--y), hsl(var(--primary)/0.12), transparent 40%)" }} />
      <div className="relative">
        {Icon && <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></div>}
        <h3 className="mt-4 text-base font-semibold">{title}</h3>
        <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}`,
};

const ACE_BENTO_GRID: Snippet = {
  name: "Bento-style asymmetric feature grid",
  why: "Apple/Linear-style bento grids communicate multiple features without feeling listy — the modern landing page standard.",
  uses: [],
  code: `function BentoGrid({ items }) {
  // items: [{ title, body, span?: 'lg' | 'md' | 'sm', accent?: boolean }]
  const spanClass = (s) => s === "lg" ? "md:col-span-2 md:row-span-2" : s === "md" ? "md:col-span-2" : "";
  return (
    <div className="grid auto-rows-[180px] grid-cols-1 gap-3 md:grid-cols-3">
      {items.map((it, i) => (
        <div key={i}
          className={\`group relative overflow-hidden rounded-2xl border border-border p-5 transition hover:-translate-y-0.5 \${spanClass(it.span)} \${it.accent ? "bg-gradient-to-br from-primary/15 via-card to-card" : "bg-card"}\`}>
          <div className="absolute -right-12 -top-12 h-32 w-32 rounded-full bg-primary/10 blur-2xl opacity-0 transition group-hover:opacity-100" />
          <h3 className="relative text-base font-semibold">{it.title}</h3>
          <p className="relative mt-1.5 text-sm text-muted-foreground">{it.body}</p>
        </div>
      ))}
    </div>
  );
}`,
};

const ACE_PARALLAX_PHONE: Snippet = {
  name: "Parallax phone mockup card",
  why: "Mobile-app landings need a phone showcase — subtle scroll/tilt parallax sells 'real product' without a screenshot.",
  uses: ["framer-motion"],
  code: `function ParallaxPhone({ children }) {
  const [t, setT] = React.useState({ x: 0, y: 0 });
  const onMove = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    setT({ x: ((e.clientX - r.left) / r.width - 0.5) * 14, y: ((e.clientY - r.top) / r.height - 0.5) * -14 });
  };
  return (
    <div onMouseMove={onMove} onMouseLeave={() => setT({ x: 0, y: 0 })}
      className="relative mx-auto w-[280px]" style={{ perspective: 1200 }}>
      <motion.div animate={{ rotateY: t.x, rotateX: t.y }} transition={{ type: "spring", stiffness: 120, damping: 14 }}
        className="rounded-[2.5rem] border-[10px] border-foreground/90 bg-background p-2 shadow-[0_40px_80px_-20px_hsl(var(--primary)/0.4)]"
        style={{ transformStyle: "preserve-3d" }}>
        <div className="h-1 w-16 mx-auto rounded-full bg-foreground/40 mb-2" />
        <div className="h-[480px] overflow-hidden rounded-[1.8rem] bg-card">{children}</div>
      </motion.div>
    </div>
  );
}`,
};

const ACE_FEATURE_LIST: Snippet = {
  name: "Animated feature list with check icons",
  why: "Marketing pages need a 'why us' section — staggered entrance + check icons = instant trust.",
  uses: ["framer-motion", "lucide-react: Check"],
  code: `function FeatureList({ title, items }) {
  return (
    <section className="rounded-3xl border border-border bg-card p-6 sm:p-8">
      <h2 className="text-2xl font-bold">{title}</h2>
      <ul className="mt-5 grid gap-3 sm:grid-cols-2">
        {items.map((it, i) => (
          <motion.li key={i}
            initial={{ opacity: 0, x: -8 }} whileInView={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.05 }} viewport={{ once: true }}
            className="flex items-start gap-3 rounded-xl border border-border/60 bg-background p-3.5">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
              <Check className="h-3.5 w-3.5" />
            </span>
            <div>
              <p className="text-sm font-semibold">{it.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{it.body}</p>
            </div>
          </motion.li>
        ))}
      </ul>
    </section>
  );
}`,
};

const ACE_TESTIMONIAL_GLOW: Snippet = {
  name: "Glowing testimonial card with avatar stack",
  why: "Social proof block with subtle glow + avatar stack reads as 'real people use this' — landing-page essential.",
  uses: ["lucide-react: Star, Quote"],
  code: `function TestimonialGlow({ quote, name, role, avatars = [] }) {
  return (
    <figure className="relative overflow-hidden rounded-3xl border border-border bg-card p-7">
      <div aria-hidden className="absolute -top-20 left-1/2 h-60 w-[120%] -translate-x-1/2 rounded-full bg-primary/15 blur-3xl" />
      <Quote className="relative h-8 w-8 text-primary/60" />
      <blockquote className="relative mt-3 text-lg font-medium leading-snug">"{quote}"</blockquote>
      <div className="relative mt-5 flex items-center justify-between">
        <figcaption>
          <p className="text-sm font-semibold">{name}</p>
          <p className="text-xs text-muted-foreground">{role}</p>
        </figcaption>
        <div className="flex -space-x-2">
          {avatars.slice(0, 4).map((a, i) => (
            <div key={i} className="h-8 w-8 rounded-full border-2 border-card bg-gradient-to-br from-primary to-accent" style={{ backgroundImage: a ? \`url(\${a})\` : undefined, backgroundSize: "cover" }} />
          ))}
        </div>
      </div>
      <div className="relative mt-3 flex gap-0.5">
        {[...Array(5)].map((_, i) => <Star key={i} className="h-3.5 w-3.5 fill-primary text-primary" />)}
      </div>
    </figure>
  );
}`,
};

const ACE_INFINITE_LOGOS: Snippet = {
  name: "Infinite scrolling logo strip ('trusted by')",
  why: "Auto-scrolling brand strip at top of landing = instant credibility, used by every YC/SaaS site.",
  uses: [],
  code: `function InfiniteLogos({ logos }) {
  // logos: array of strings (brand names or img URLs)
  const row = [...logos, ...logos];
  return (
    <div className="relative overflow-hidden py-6 [mask-image:linear-gradient(to_right,transparent,black_15%,black_85%,transparent)]">
      <div className="flex w-max animate-[marquee_28s_linear_infinite] gap-12 px-6">
        {row.map((l, i) => (
          <span key={i} className="text-lg font-bold tracking-tight text-muted-foreground/70 grayscale transition hover:text-foreground hover:grayscale-0">
            {l}
          </span>
        ))}
      </div>
      <style>{\`@keyframes marquee { from { transform: translateX(0) } to { transform: translateX(-50%) } }\`}</style>
    </div>
  );
}`,
};

// ═══════════════════════════════════════════════════════════════════════
// MAGIC UI-STYLE: Micro-animation snippets
// Number tickers, marquees, animated beams, shimmer text, particle bg,
// gradient text, blur fade, ripple buttons.
// ═══════════════════════════════════════════════════════════════════════

const MAGIC_NUMBER_TICKER: Snippet = {
  name: "Animated number ticker (counts up on view)",
  why: "Stat sections need numbers to count up when scrolled into view — instant 'premium' feel for metrics.",
  uses: ["framer-motion"],
  code: `function NumberTicker({ value = 0, duration = 1.4, prefix = "", suffix = "" }) {
  const [n, setN] = React.useState(0);
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    const obs = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      const start = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - start) / (duration * 1000));
        setN(Math.floor(value * (1 - Math.pow(1 - p, 3))));
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      obs.disconnect();
    }, { threshold: 0.4 });
    if (ref.current) obs.observe(ref.current);
    return () => obs.disconnect();
  }, [value, duration]);
  return <span ref={ref} className="tabular-nums">{prefix}{n.toLocaleString()}{suffix}</span>;
}`,
};

const MAGIC_GRADIENT_TEXT: Snippet = {
  name: "Animated gradient headline text",
  why: "Hero headlines pop 10× harder with a slow-shifting gradient — used by Vercel, Stripe, OpenAI.",
  uses: [],
  code: `function GradientText({ children, className = "" }) {
  return (
    <span className={\`inline-block bg-[linear-gradient(110deg,hsl(var(--primary)),45%,hsl(var(--accent)),55%,hsl(var(--primary)))] bg-[length:200%_100%] bg-clip-text text-transparent animate-[shine_5s_linear_infinite] \${className}\`}>
      {children}
      <style>{\`@keyframes shine { from { background-position: 200% 0 } to { background-position: -200% 0 } }\`}</style>
    </span>
  );
}`,
};

const MAGIC_MARQUEE: Snippet = {
  name: "Marquee row (tweet/review carousel)",
  why: "Horizontal infinite marquee of testimonials/reviews — fills space, conveys volume, requires zero JS scroll logic.",
  uses: [],
  code: `function Marquee({ children, reverse = false, speed = 30 }) {
  const items = React.Children.toArray(children);
  return (
    <div className="group relative overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]">
      <div className="flex w-max gap-4 group-hover:[animation-play-state:paused]"
        style={{ animation: \`marqueeX \${speed}s linear infinite\${reverse ? " reverse" : ""}\` }}>
        {[...items, ...items].map((c, i) => <div key={i} className="shrink-0">{c}</div>)}
      </div>
      <style>{\`@keyframes marqueeX { from { transform: translateX(0) } to { transform: translateX(-50%) } }\`}</style>
    </div>
  );
}`,
};

const MAGIC_PARTICLES_BG: Snippet = {
  name: "Particle background (canvas dots)",
  why: "Subtle floating particles on dark hero = 'AI/tech product' signature without heavy 3D libs.",
  uses: [],
  code: `function ParticlesBg({ count = 60, color = "hsl(var(--primary))" }) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  React.useEffect(() => {
    const c = ref.current; if (!c) return;
    const ctx = c.getContext("2d")!;
    const resize = () => { c.width = c.offsetWidth; c.height = c.offsetHeight; };
    resize(); window.addEventListener("resize", resize);
    const ps = Array.from({ length: count }, () => ({
      x: Math.random() * c.width, y: Math.random() * c.height,
      vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3,
      r: Math.random() * 1.6 + 0.4,
    }));
    let raf: number;
    const loop = () => {
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.fillStyle = color;
      ps.forEach(p => {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0 || p.x > c.width) p.vx *= -1;
        if (p.y < 0 || p.y > c.height) p.vy *= -1;
        ctx.globalAlpha = 0.6;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      });
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", resize); };
  }, [count, color]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden />;
}`,
};

const MAGIC_SHIMMER_BUTTON: Snippet = {
  name: "Shimmer button (sweep highlight on hover)",
  why: "Premium primary CTA with a light-sweep on hover — micro-delight that signals 'tap me'.",
  uses: [],
  code: `function ShimmerButton({ children = "Continue", onClick }) {
  return (
    <button onClick={onClick}
      className="group relative inline-flex items-center justify-center overflow-hidden rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-md transition hover:shadow-lg">
      <span className="relative z-10">{children}</span>
      <span aria-hidden
        className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/30 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
    </button>
  );
}`,
};

const MAGIC_BLUR_FADE: Snippet = {
  name: "Blur-fade reveal (staggered list entrance)",
  why: "Items blur-fade in as they appear — Apple's signature scroll reveal, drop-in replacement for plain lists.",
  uses: ["framer-motion"],
  code: `function BlurFadeList({ items, render }) {
  return (
    <div className="space-y-3">
      {items.map((it, i) => (
        <motion.div key={i}
          initial={{ opacity: 0, y: 14, filter: "blur(8px)" }}
          whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          viewport={{ once: true, margin: "-40px" }}
          transition={{ duration: 0.5, delay: i * 0.06, ease: [0.21, 0.47, 0.32, 0.98] }}>
          {render(it, i)}
        </motion.div>
      ))}
    </div>
  );
}`,
};

const MAGIC_ANIMATED_BEAM: Snippet = {
  name: "Animated connection beam (integrations diagram)",
  why: "SaaS landing pages show 'connects with X' via a node + animated dotted beam — visual storytelling.",
  uses: ["framer-motion"],
  code: `function AnimatedBeam({ left, center, right }) {
  // left/center/right: { icon, label }
  const Node = ({ icon: Icon, label }) => (
    <div className="flex flex-col items-center gap-1.5">
      <div className="grid h-14 w-14 place-items-center rounded-2xl border border-border bg-card shadow-md">
        {Icon && <Icon className="h-6 w-6 text-foreground" />}
      </div>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
    </div>
  );
  return (
    <div className="relative flex items-center justify-between gap-4 rounded-3xl border border-border bg-card p-8">
      <Node {...left} />
      <Node {...center} />
      <Node {...right} />
      <svg aria-hidden className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 30">
        <line x1="15" y1="15" x2="50" y2="15" stroke="hsl(var(--primary))" strokeWidth="0.4" strokeDasharray="1.5 1.5">
          <animate attributeName="stroke-dashoffset" from="0" to="-12" dur="1.5s" repeatCount="indefinite" />
        </line>
        <line x1="50" y1="15" x2="85" y2="15" stroke="hsl(var(--primary))" strokeWidth="0.4" strokeDasharray="1.5 1.5">
          <animate attributeName="stroke-dashoffset" from="0" to="-12" dur="1.5s" repeatCount="indefinite" />
        </line>
      </svg>
    </div>
  );
}`,
};

const MAGIC_DOCK: Snippet = {
  name: "macOS-style magnifying dock",
  why: "Bottom dock with hover-magnify icons — playful, tactile, perfect for app launchers / portfolio nav.",
  uses: [],
  code: `function MagnifyDock({ items }) {
  // items: [{ icon: Icon, label }]
  const [hover, setHover] = React.useState<number | null>(null);
  const scale = (i: number) => hover == null ? 1 : Math.max(1, 1.6 - Math.abs(hover - i) * 0.25);
  return (
    <div className="mx-auto inline-flex items-end gap-2 rounded-2xl border border-border bg-card/80 px-3 py-2 backdrop-blur-md shadow-lg"
      onMouseLeave={() => setHover(null)}>
      {items.map((it, i) => {
        const Icon = it.icon;
        return (
          <button key={i} onMouseEnter={() => setHover(i)}
            style={{ transform: \`scale(\${scale(i)})\` }}
            className="grid h-10 w-10 origin-bottom place-items-center rounded-xl bg-muted text-foreground transition-transform duration-200">
            {Icon && <Icon className="h-5 w-5" />}
          </button>
        );
      })}
    </div>
  );
}`,
};

// ─── Domain → snippets mapping ──────────────────────────────────────────
// Domains not listed here fall through to SHARED only.
const DOMAIN_SNIPPETS: Record<string, Snippet[]> = {
  // Media
  podcast:      [PODCAST_PLAYER, PODCAST_SHOWCARD, SECTION_HEADER, KOKO_SEARCH_BAR],
  music:        [PODCAST_PLAYER, PODCAST_SHOWCARD, SECTION_HEADER, KOKO_SEARCH_BAR],
  video:        [VIDEO_THUMB, SECTION_HEADER, KOKO_SEARCH_BAR],
  shortvideo:   [VIDEO_THUMB, SOCIAL_FEED_POST, KOKO_BOTTOM_SHEET],

  // Commerce
  ecommerce:    [ECOM_PRODUCT_CARD, KOKO_CART_ROW, KOKO_CHECKOUT_BAR, KOKO_SEARCH_BAR, KOKO_REVIEW_CARD],
  marketplace:  [ECOM_PRODUCT_CARD, KOKO_SEARCH_BAR, KOKO_CART_ROW, BOTTOM_NAV],
  "food-delivery":  [FOOD_DISH_CARD, KOKO_CART_ROW, KOKO_CHECKOUT_BAR, KOKO_SEARCH_BAR, BOTTOM_NAV],
  "restaurant-menu": [FOOD_DISH_CARD, SECTION_HEADER, KOKO_SEGMENTED_CONTROL],
  recipe:       [FOOD_DISH_CARD, SECTION_HEADER, KOKO_SEARCH_BAR],

  // Health & wellness
  fitness:      [FITNESS_RING, KOKO_ANIMATED_NUMBER_CARD, KOKO_LEADERBOARD, KOKO_BADGE_GRID, BOTTOM_NAV],
  running:      [FITNESS_RING, KOKO_ANIMATED_NUMBER_CARD, KOKO_LEADERBOARD],
  meditation:   [MEDITATION_SESSION, SECTION_HEADER, KOKO_HABIT_HEATMAP],
  sleep:        [MEDITATION_SESSION, KOKO_ANIMATED_NUMBER_CARD, KOKO_HABIT_HEATMAP],
  habit:        [TODO_TASK, KOKO_HABIT_HEATMAP, FITNESS_RING, KOKO_BADGE_GRID],

  // Productivity
  todo:         [TODO_TASK, SECTION_HEADER, KOKO_SEGMENTED_CONTROL, KOKO_EMPTY_STATE],
  notes:        [NOTES_CARD, SECTION_HEADER, KOKO_SEARCH_BAR],
  kanban:       [KANBAN_COLUMN, TODO_TASK, KOKO_SEGMENTED_CONTROL],
  calendar:     [EVENTS_TICKET, SECTION_HEADER, KOKO_SEGMENTED_CONTROL],

  // Social & communication
  "social-feed": [SOCIAL_FEED_POST, KOKO_NOTIFICATION, KOKO_PROFILE_HEADER, BOTTOM_NAV],
  chat:         [CHAT_BUBBLE, KOKO_NOTIFICATION, BOTTOM_NAV],
  dating:       [DATING_SWIPE, KOKO_PROFILE_HEADER, BOTTOM_NAV],
  community:    [SOCIAL_FEED_POST, KOKO_PROFILE_HEADER, KOKO_LEADERBOARD],

  // Finance
  banking:      [BANKING_BALANCE, BANKING_TX, KOKO_ANIMATED_NUMBER_CARD, KOKO_TIMELINE],
  crypto:       [CRYPTO_TICKER, BANKING_BALANCE, KOKO_ANIMATED_NUMBER_CARD],
  expenses:     [BANKING_TX, KOKO_ANIMATED_NUMBER_CARD, SECTION_HEADER, KOKO_SEGMENTED_CONTROL],
  invoice:      [KOKO_INVOICE_LINE, BANKING_TX, KOKO_ANIMATED_NUMBER_CARD],

  // News & content
  news:         [NEWS_HEADLINE, SECTION_HEADER, KOKO_SEGMENTED_CONTROL],
  blog:         [NEWS_HEADLINE, SECTION_HEADER, KOKO_FAQ_ACCORDION],

  // Lifestyle
  weather:      [WEATHER_HERO, KOKO_ANIMATED_NUMBER_CARD],
  travel:       [TRAVEL_DESTINATION, SECTION_HEADER, KOKO_SEARCH_BAR],
  flights:      [TRAVEL_DESTINATION, SECTION_HEADER, KOKO_SEARCH_BAR],
  hotel:        [TRAVEL_DESTINATION, KOKO_REVIEW_CARD, KOKO_SEARCH_BAR],
  rideshare:    [KOKO_RIDE_DRIVER_CARD, HERO_GRADIENT, BOTTOM_NAV],

  // Learning
  courses:      [VIDEO_THUMB, SECTION_HEADER, KOKO_BADGE_GRID, KOKO_LEADERBOARD],
  language:     [TODO_TASK, KOKO_BADGE_GRID, KOKO_LEADERBOARD, FITNESS_RING],
  quiz:         [KOKO_QUIZ_CARD, KOKO_LEADERBOARD, KOKO_BADGE_GRID],

  // Tools & utilities
  // "ai-chat" defined below with Aceternity/Magic additions
  password:     [KOKO_PASSWORD_ENTRY, KOKO_OTP_INPUT, KOKO_SEARCH_BAR],
  realestate:   [TRAVEL_DESTINATION, KOKO_REVIEW_CARD, KOKO_SEARCH_BAR],
  jobs:         [EVENTS_TICKET, SECTION_HEADER, KOKO_SEARCH_BAR],
  events:       [EVENTS_TICKET, SECTION_HEADER, KOKO_SEARCH_BAR, BOTTOM_NAV],

  // Creator / portfolio
  portfolio:    [ACE_AURORA_HERO, ACE_BENTO_GRID, PORTFOLIO_PROJECT, ACE_SPOTLIGHT_CARD, KOKO_PROFILE_HEADER, MAGIC_GRADIENT_TEXT, MAGIC_DOCK],
  linkinbio:    [ACE_AURORA_HERO, KOKO_PROFILE_HEADER, ACE_GLOW_CTA, MAGIC_SHIMMER_BUTTON, PORTFOLIO_PROJECT],
  fundraising:  [ACE_AURORA_HERO, MAGIC_NUMBER_TICKER, KOKO_ANIMATED_NUMBER_CARD, KOKO_TIMELINE, ACE_TESTIMONIAL_GLOW],
  photo:        [PORTFOLIO_PROJECT, SECTION_HEADER, KOKO_PROFILE_HEADER],

  // Generic / cross-cutting (KOKO + ACE + MAGIC mix)
  saas:         [ACE_AURORA_HERO, ACE_BENTO_GRID, ACE_FEATURE_LIST, KOKO_PRICING_CARD, KOKO_FAQ_ACCORDION, MAGIC_NUMBER_TICKER, ACE_INFINITE_LOGOS],
  subscription: [KOKO_PRICING_CARD, KOKO_FAQ_ACCORDION, ACE_FEATURE_LIST],
  dashboard:    [KOKO_ANIMATED_NUMBER_CARD, BANKING_TX, KOKO_TIMELINE, KOKO_SEGMENTED_CONTROL, MAGIC_NUMBER_TICKER],
  settings:     [KOKO_ACTION_LIST, KOKO_INTEGRATION_CARD, KOKO_PROFILE_HEADER],
  profile:      [KOKO_PROFILE_HEADER, KOKO_ACTION_LIST, KOKO_BADGE_GRID],
  onboarding:   [KOKO_ONBOARDING_STEP, KOKO_OTP_INPUT, ACE_GLOW_CTA, MAGIC_BLUR_FADE],
  auth:         [KOKO_OTP_INPUT, KOKO_TOAST, ACE_GLOW_CTA],
  storage:      [KOKO_DOC_CARD, KOKO_FILE_UPLOAD, KOKO_SEARCH_BAR],
  files:        [KOKO_DOC_CARD, KOKO_FILE_UPLOAD, KOKO_SEARCH_BAR],
  game:         [KOKO_GAME_HUD, KOKO_LEADERBOARD, KOKO_BADGE_GRID, MAGIC_NUMBER_TICKER],
  gaming:       [KOKO_GAME_HUD, KOKO_LEADERBOARD, KOKO_BADGE_GRID, MAGIC_NUMBER_TICKER],

  // ── Aceternity / Magic UI driven (landing & marketing surfaces) ──
  landing:      [ACE_AURORA_HERO, ACE_BENTO_GRID, ACE_SPOTLIGHT_CARD, ACE_TESTIMONIAL_GLOW, ACE_INFINITE_LOGOS, MAGIC_GRADIENT_TEXT, MAGIC_NUMBER_TICKER, ACE_GLOW_CTA],
  marketing:    [ACE_AURORA_HERO, ACE_FEATURE_LIST, ACE_TESTIMONIAL_GLOW, ACE_INFINITE_LOGOS, MAGIC_MARQUEE, MAGIC_SHIMMER_BUTTON],
  startup:      [ACE_AURORA_HERO, ACE_BENTO_GRID, ACE_PARALLAX_PHONE, MAGIC_ANIMATED_BEAM, MAGIC_NUMBER_TICKER, MAGIC_GRADIENT_TEXT],
  agency:       [ACE_AURORA_HERO, ACE_BENTO_GRID, ACE_TESTIMONIAL_GLOW, MAGIC_MARQUEE, ACE_GLOW_CTA],
  app:          [ACE_PARALLAX_PHONE, ACE_FEATURE_LIST, ACE_AURORA_HERO, MAGIC_DOCK, MAGIC_BLUR_FADE],
  ai:           [ACE_AURORA_HERO, MAGIC_PARTICLES_BG, MAGIC_ANIMATED_BEAM, MAGIC_GRADIENT_TEXT, ACE_BENTO_GRID, MAGIC_SHIMMER_BUTTON],
  "ai-chat":    [AICHAT_MESSAGE, KOKO_EMPTY_STATE, MAGIC_PARTICLES_BG, MAGIC_GRADIENT_TEXT],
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

/**
 * Lazy-load variant: render ONLY snippet names + why + uses for the matched
 * domain. The full code is fetched on demand via the `get_snippet` tool.
 * Cuts iter-0 system prompt by ~10-25K tokens vs renderDomainSnippets().
 */
export function renderDomainSnippetIndex(domainId: string): string {
  const list = DOMAIN_SNIPPETS[domainId] ?? SHARED.slice(0, 3);
  if (list.length === 0) return "";

  const rows = list.map((s, i) => {
    const usesLine = s.uses?.length ? ` _(uses: ${s.uses.join(", ")})_` : "";
    return `${i + 1}. **${s.name}** — ${s.why}${usesLine}`;
  });

  return [
    ``,
    `---`,
    ``,
    `## Premium component references available (${list.length} snippets)`,
    ``,
    `Production-quality reference patterns curated for this domain. The full code is NOT inlined to save tokens — call the \`get_snippet\` tool with the exact name to fetch any snippet's TSX when you're ready to adapt it.`,
    ``,
    ...rows,
    ``,
    `**Workflow:**`,
    `1. Pick the snippet(s) that map to a "must-have element" from the domain hint above.`,
    `2. Call \`get_snippet({ name: "<exact name>" })\` — returns the TSX + required imports.`,
    `3. Adapt: rename identifiers, swap colors to your palette, wire to real props. Never copy verbatim.`,
    `4. NEVER ship a screen that's just "<div>{title}</div>" when one of these patterns fits.`,
  ].join("\n");
}

/**
 * Look up a snippet by exact name across ALL snippets (domain + shared).
 * Used by the `get_snippet` tool handler.
 */
export function getSnippetByName(name: string): Snippet | null {
  const seen = new Set<Snippet>();
  for (const list of Object.values(DOMAIN_SNIPPETS)) {
    for (const s of list) seen.add(s);
  }
  for (const s of SHARED) seen.add(s);
  for (const s of seen) {
    if (s.name === name) return s;
  }
  return null;
}

/**
 * Return all snippet names available for a domain — used by the tool handler
 * when the agent passes an unknown name (we suggest valid options).
 */
export function listSnippetNamesForDomain(domainId: string): string[] {
  const list = DOMAIN_SNIPPETS[domainId] ?? SHARED;
  return list.map((s) => s.name);
}
