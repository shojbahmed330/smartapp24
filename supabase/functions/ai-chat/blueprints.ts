// Domain blueprints — 6 core domains + 1 utility + a strong generic fallback.
// Each blueprint is injected into the AI system prompt when keywords match.
// Goal: nudge the AI toward a real mobile-app shape without exploding prompt size.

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
  description: `
DOMAIN: SHOPPING / DELIVERY MOBILE APP.
SCREENS (each in /src/screens/): Home (search + category chips + featured grid + horizontal "new"), Category/Browse, ProductDetails (gallery + variants + qty + sticky "Add to Cart"), Cart (items + totals + checkout button), Orders (status badges), Profile.
COMPONENTS (/src/components/): BottomTabBar (Home, Browse, Cart with badge, Orders, Profile) — actually switches screens via useState in App.tsx; TopBar; ProductCard; CategoryChip; QuantityStepper; BottomSheet for filters.
DATA (/src/data/): 6 categories, 15+ products with { id, name, price, oldPrice, rating, category, gradient } using tailwind gradient strings as cover images (NO external URLs).
INTERACTIONS: cart state lives in App.tsx, badge updates live, "Add to Cart" shows toast/animation, checkout opens success modal.
`,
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
  description: `
DOMAIN: SOCIAL FEED / MESSAGING MOBILE APP.
SCREENS: Feed (stories row + posts) OR Chats (list of conversations); Detail (post-with-comments OR conversation with bubbles + input bar); Explore/Search; Notifications; Profile (avatar + stats + grid).
COMPONENTS: BottomTabBar (4-5 tabs); TopBar; PostCard or ChatRow; MessageBubble (sent right gradient / received left card); InputBar; AvatarCircle (gradient + initials).
DATA: 10+ users with gradient avatars; 15+ posts OR 8+ conversations each with 12+ messages; realistic timestamps.
INTERACTIONS: like toggles heart + count; sending message appends + auto-scrolls; tap row → opens detail.
`,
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
  description: `
DOMAIN: PRODUCTIVITY / TRACKER MOBILE APP (todo, habit, expense, fitness, etc.).
SCREENS: Today/Home (today's items + progress ring or KPI cards + recent), All-items list (filter chips by category/status/date), Add (form: title, category, value, date), Stats (donut/bar/heatmap built with plain SVG — NO chart libs), Profile (streak/goals).
COMPONENTS: BottomTabBar (Today, List, +Add FAB, Stats, Profile); TopBar; ItemRow (icon + title + meta + check/amount); CategoryCard; ProgressRing or BalanceCard; SVG mini-chart.
DATA: 6 categories (with icon name + color), 20+ items spread across categories and dates with realistic numbers.
INTERACTIONS: check/toggle updates state with animation; add screen actually adds to list; filter chips filter; stats recompute from data.
`,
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
  description: `
DOMAIN: CONTENT / READER / MEDIA MOBILE APP (news, blog, music, recipes, courses).
SCREENS: Home (featured hero + horizontal category tabs + list), Browse/Categories, Detail (large gradient header, title, author/duration meta row, body content OR track/lesson list, related items at bottom), Saved/Library, Profile.
COMPONENTS: BottomTabBar (Home, Browse, Saved/Library, Profile); TopBar; ContentCard (gradient cover + tag + title + meta); CategoryTab; for media add MiniPlayer sticky above tab bar with play/pause.
DATA: 6 categories, 15+ items each with { id, title, category, author, gradient } and a content body (paragraphs / steps / tracks / lessons).
INTERACTIONS: bookmark toggle persists in state; category tab filters; tap card opens detail with back; for media tracks update mini-player.
`,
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
  description: `
DOMAIN: BOOKING / LISTING MOBILE APP (services, properties, events, tickets).
SCREENS: Home (search + category chips + featured + nearby), Browse (filter chips: price/type/date), Details (image gallery, title, key stats row, description, amenities/services list, sticky "Book/Buy"), MyBookings/Tickets (upcoming/past tabs), Profile.
COMPONENTS: BottomTabBar (Home, Search, Bookings, Profile); TopBar; ListingCard (gradient cover + badge + title + meta row); FilterChip; DatePickerStrip + TimeSlotChip when date/time matters.
DATA: 6 categories, 12+ listings with { id, title, price, type, rating, gradient, ...domain-specific }; for time-based: slots per date; for owned: 3+ existing bookings.
INTERACTIONS: filter chips update results; pick date → time slots refresh; confirm → adds to MyBookings + success modal; save toggles heart.
`,
};

const DASHBOARD: Blueprint = {
  id: "dashboard",
  name: "Dashboard / Analytics",
  keywords: ["dashboard", "analytics", "admin", "stats", "metrics", "kpi", "report"],
  minFiles: 8,
  description: `
DOMAIN: MOBILE DASHBOARD — admin analytics on phone.
SCREENS: Overview (4 KPI cards in 2x2 grid + line chart card + recent activity list), Analytics (bar chart by day + category breakdown), Transactions/Items (filterable list with status badges), People/Customers (avatars + spend/score), Profile.
COMPONENTS: BottomTabBar (Overview, Analytics, Transactions, People, Profile); TopBar; KpiCard (label, big number, % change with up/down arrow); MiniChart (plain SVG polylines/bars — NO chart libs); RowItem with status pill.
DATA: 12 months of KPI history; 25+ transactions; 15+ people with realistic numbers.
VISUAL: dark accent or gradient KPI tiles, glow shadows.
`,
};

const CALCULATOR: Blueprint = {
  id: "calculator",
  name: "Calculator / Utility",
  keywords: ["calculator", "calculate", "calc", "hisab", "hishab", "গণনা", "ক্যালকুলেটর", "converter", "tip", "unit"],
  minFiles: 4,
  description: `
DOMAIN: CALCULATOR / SMALL UTILITY APP — keep it compact and reliable. 4-6 files only.
SCREENS: CalculatorScreen (display + keypad), HistoryScreen (recent calculations, tap-to-reuse), SettingsScreen (theme/accent toggle), optional ConverterScreen (percent/tip/unit helper).
COMPONENTS: BottomTabBar (Calculator, History, Converter, Settings); Display; KeypadButton; HistoryItem.
DATA: small mock — 5-8 history items with { id, expression, result, createdAt }.
INTERACTIONS: number/operator buttons update expression; equals evaluates SAFELY (no eval — implement a tiny shunting-yard or chained-operation evaluator for + - * / % and parens); clear/backspace work; completed calc appends to history; tap history restores it.
`,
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

export function listBlueprintNames(): string {
  return ALL.map((b) => b.name).join(", ");
}

// Generic fallback when no blueprint matches — keep AI focused on a small but real app shape.
export const GENERIC_BLUEPRINT = `
NO SPECIFIC DOMAIN BLUEPRINT MATCHED — apply this generic mobile contract.

STEP 1 (THINK): Identify the domain from the user's request. Decide 4-6 screens a real mobile app in this domain would have. Decide 1-3 data entities with realistic fields.

STEP 2 (BUILD COMPLETELY, do NOT stop early):
- 4-6 screens in /src/screens/, each its own file.
- Working BottomTabBar (3-5 tabs) in /src/components/ that switches screens via useState in /src/App.tsx — NOT decoration.
- TopBar on every screen.
- At least one meaningful interactive flow (detail view, add/create, filter, calculate, or edit).
- Mock data in /src/data/mock.ts: every record has every field consumers read.
- Page transitions via framer-motion AnimatePresence.

REQUIRED FILE STRUCTURE:
- /src/App.tsx (global state + screen switcher)
- /src/components/BottomTabBar.tsx
- /src/components/TopBar.tsx
- /src/screens/*.tsx (one per screen)
- /src/components/*.tsx (cards, rows, chips reused across screens)
- /src/data/mock.ts

FORBIDDEN: single-screen apps, fake non-working buttons, "Coming soon" placeholders, marketing landing pages.
`;
