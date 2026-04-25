// Domain blueprints — concise per-domain hints. Only ONE matched blueprint is
// ever injected into the AI prompt (cost-conscious). Each description is kept
// to ~3-5 short lines.

export type Blueprint = {
  id: string;
  name: string;
  keywords: string[];
  minFiles: number;
  description: string;
};

const ECOMMERCE: Blueprint = {
  id: "ecommerce",
  name: "E-commerce / Shop",
  keywords: [
    "ecommerce", "e-commerce", "shop", "store", "marketplace", "product",
    "cart", "checkout", "fashion", "clothing", "grocery", "buy", "order online",
    "daraz", "amazon", "shopify", "foodpanda", "food", "delivery", "restaurant", "menu",
  ],
  minFiles: 10,
  description: `DOMAIN: SHOPPING / DELIVERY.
Screens: Home (search+categories+featured), Browse, ProductDetails (gallery+variants+sticky Add-to-Cart), Cart, Orders, Profile.
Components: BottomTabBar (Home/Browse/Cart-with-badge/Orders/Profile) wired via useState in App.tsx; TopBar; ProductCard; CategoryChip; QuantityStepper.
Data: 6 categories, 15+ products with {id,name,price,oldPrice,rating,category,gradient}. NO external image URLs.
Cart state in App.tsx; live badge; Add-to-Cart toast; checkout success modal.`,
};

const SOCIAL_FEED: Blueprint = {
  id: "social",
  name: "Social / Chat",
  keywords: [
    "social", "instagram", "twitter", "facebook", "feed", "post", "like", "follow",
    "chat", "message", "messaging", "whatsapp", "messenger", "telegram", "dm", "conversation",
    "dating", "tinder", "bumble", "match",
  ],
  minFiles: 9,
  description: `DOMAIN: SOCIAL FEED / MESSAGING.
Screens: Feed (stories+posts) OR Chats list; Detail (post+comments OR conversation+input bar); Explore; Notifications; Profile.
Components: BottomTabBar (4-5 tabs); TopBar; PostCard or ChatRow; MessageBubble (sent right gradient / received left card); InputBar; AvatarCircle.
Data: 10+ users (gradient avatars), 15+ posts OR 8+ conversations × 12+ messages each.
Like toggles heart+count; sending message appends+autoscrolls; tap row → detail.`,
};

const PRODUCTIVITY: Blueprint = {
  id: "productivity",
  name: "Productivity / Tracker",
  keywords: [
    "todo", "to-do", "task", "notes", "note", "productivity", "reminder", "checklist",
    "habit", "streak", "routine",
    "expense", "finance", "budget", "money", "spending", "wallet", "transaction",
    "fitness", "workout", "gym", "exercise", "training",
  ],
  minFiles: 8,
  description: `DOMAIN: PRODUCTIVITY / TRACKER (todo, habit, expense, fitness).
Screens: Today (items+progress ring/KPIs), List (filter chips), Add (form), Stats (SVG donut/bar — NO chart libs), Profile.
Components: BottomTabBar (Today/List/+FAB/Stats/Profile); TopBar; ItemRow; CategoryCard; ProgressRing; SVG mini-chart.
Data: 6 categories (icon+color), 20+ items spread by category/date with realistic numbers.
Toggle/check animates; Add really appends; chips filter; stats recompute from data.`,
};

const CONTENT_READER: Blueprint = {
  id: "content",
  name: "Content / Reader / Media",
  keywords: [
    "blog", "news", "article", "magazine", "reader", "medium", "headlines", "press",
    "music", "podcast", "spotify", "song", "playlist", "audio player",
    "recipe", "cooking", "course", "education", "lesson", "tutorial", "study",
  ],
  minFiles: 8,
  description: `DOMAIN: CONTENT / READER / MEDIA (news, blog, music, recipes, courses).
Screens: Home (hero+category tabs+list), Browse, Detail (gradient header, meta row, body OR track/lesson list, related), Saved/Library, Profile.
Components: BottomTabBar (Home/Browse/Saved/Profile); TopBar; ContentCard (gradient cover+tag+title+meta); CategoryTab; for media add sticky MiniPlayer.
Data: 6 categories, 15+ items with {id,title,category,author,gradient}+content body.
Bookmark toggle persists; tabs filter; tap card → detail; media tracks update mini-player.`,
};

const BOOKING: Blueprint = {
  id: "booking",
  name: "Booking / Listings",
  keywords: [
    "booking", "appointment", "reservation", "doctor", "salon", "barber", "hotel", "spa",
    "real estate", "property", "house", "apartment", "rent", "listing",
    "event", "ticket", "concert", "festival", "show",
  ],
  minFiles: 9,
  description: `DOMAIN: BOOKING / LISTING (services, properties, events, tickets).
Screens: Home (search+categories+featured+nearby), Browse (filter chips), Details (gallery+stats+description+amenities+sticky Book/Buy), MyBookings (upcoming/past tabs), Profile.
Components: BottomTabBar (Home/Search/Bookings/Profile); TopBar; ListingCard; FilterChip; DatePickerStrip+TimeSlotChip when relevant.
Data: 6 categories, 12+ listings; time-based: slots per date; 3+ existing bookings.
Filter chips update results; pick date → time slots refresh; confirm → MyBookings+success modal.`,
};

const DASHBOARD: Blueprint = {
  id: "dashboard",
  name: "Dashboard / Analytics",
  keywords: ["dashboard", "analytics", "admin", "stats", "metrics", "kpi", "report"],
  minFiles: 8,
  description: `DOMAIN: MOBILE DASHBOARD — admin analytics on phone.
Screens: Overview (4 KPI cards 2x2 + line chart + recent activity), Analytics (bar+breakdown), Transactions (filterable+status pills), People, Profile.
Components: BottomTabBar (5 tabs); TopBar; KpiCard (label/big number/% change arrow); MiniChart (plain SVG — NO chart libs); RowItem with status pill.
Data: 12 months KPI history; 25+ transactions; 15+ people with realistic numbers.
Visual: dark accent or gradient KPI tiles, glow shadows.`,
};

const CALCULATOR: Blueprint = {
  id: "calculator",
  name: "Calculator / Utility",
  keywords: ["calculator", "calculate", "calc", "hisab", "hishab", "গণনা", "ক্যালকুলেটর", "converter", "tip", "unit"],
  minFiles: 4,
  description: `DOMAIN: CALCULATOR / UTILITY — compact, 4-6 files only.
Screens: Calculator (display+keypad), History (tap-to-reuse), Settings, optional Converter.
Components: BottomTabBar; Display; KeypadButton; HistoryItem.
Data: 5-8 history items {id,expression,result,createdAt}.
Evaluate SAFELY (no eval — tiny shunting-yard for + - * / % and parens); completed calc → history; tap history restores.`,
};

const ALL: Blueprint[] = [
  ECOMMERCE, SOCIAL_FEED, PRODUCTIVITY, CONTENT_READER, BOOKING, DASHBOARD, CALCULATOR,
];

export function detectBlueprint(userMessage: string, plan: any): Blueprint | null {
  const text = `${userMessage || ""} ${plan?.appName || ""} ${plan?.description || ""} ${(plan?.features || []).join(" ")}`.toLowerCase();
  let best: { bp: Blueprint; score: number } | null = null;
  for (const bp of ALL) {
    let score = 0;
    for (const kw of bp.keywords) {
      if (text.includes(kw.toLowerCase())) score += kw.length > 6 ? 3 : 2;
    }
    if (score > 0 && (!best || score > best.score)) best = { bp, score };
  }
  return best?.bp ?? null;
}

// Kept for backwards-compat but no longer injected into prompts (cost saving).
export function listBlueprintNames(): string {
  return ALL.map((b) => b.name).join(", ");
}

// Compact generic fallback when no domain matches. The AI knows how to build a
// mobile app — we don't need to spell every rule out.
export const GENERIC_BLUEPRINT = `DOMAIN: GENERIC MOBILE APP (no specific blueprint matched).
Pick 4-6 screens that fit the user's request, plus a working BottomTabBar (3-5 tabs) wired in App.tsx via useState (NOT decoration), plus TopBar.
Files: /src/App.tsx, /src/components/BottomTabBar.tsx, /src/components/TopBar.tsx, /src/screens/*.tsx, supporting /src/components/*.tsx, /src/data/mock.ts.
Include at least one real interactive flow (detail view, add/create, filter, edit).
NO single-screen apps, NO "Coming soon" placeholders, NO marketing pages.`;
