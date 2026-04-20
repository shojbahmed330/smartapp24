// Tier 1 domain blueprints — detailed screens, components, mock data structure, and mobile patterns.
// Each blueprint is injected into the AI system prompt when the user's request matches its keywords.
// Goal: produce REAL, polished, mobile-app-feeling apps (not toy demos).

export type Blueprint = {
  id: string;
  name: string;
  keywords: string[];
  minFiles: number;
  description: string;
};

const ECOMMERCE: Blueprint = {
  id: "ecommerce",
  name: "E-commerce / Online Store",
  keywords: [
    "ecommerce", "e-commerce", "shop", "store", "marketplace", "sell", "selling",
    "product", "cart", "checkout", "fashion", "clothing", "grocery", "phone shop",
    "mobile haat", "daraz", "amazon", "shopify", "buy", "order online",
  ],
  minFiles: 14,
  description: `
DOMAIN: E-COMMERCE MOBILE APP — build a COMPLETE shopping experience, not a single product card.

REQUIRED SCREENS (each its own file in /src/screens/):
1. HomeScreen — top search bar, horizontal category chips, hero banner carousel, "Featured" 2-column product grid, "New Arrivals" horizontal scroll
2. CategoryScreen — full product grid (2 cols) with category filter chips at top, sort button
3. ProductDetailsScreen — large image gallery (swipeable), title, price, rating stars, color/size variant selector, qty stepper, "Add to Cart" sticky bottom button, description, reviews list
4. CartScreen — list of cart items with qty +/- and remove, subtotal/shipping/total summary, "Checkout" sticky button. Empty state with illustration.
5. CheckoutScreen — address card, payment method radio (COD / Card / bKash), order summary, "Place Order" button → success modal
6. OrdersScreen — list of past orders with status badge (Pending/Shipped/Delivered)
7. ProfileScreen — avatar, name, menu rows (My Orders, Addresses, Wishlist, Settings, Logout)
8. SearchScreen — search input, recent searches, results grid

REQUIRED COMPONENTS (/src/components/):
- BottomTabBar (5 tabs: Home, Category, Cart with badge count, Orders, Profile) — MUST switch screens via useState
- TopBar (title + optional back button + cart icon with badge)
- ProductCard (image, name, price, rating, "+" add button)
- CategoryChip
- QuantityStepper
- BottomSheet (for filter / sort)

DATA (/src/data/products.ts):
- export const CATEGORIES: 6 items (Phones, Fashion, Electronics, Home, Beauty, Grocery) each with lucide icon name + gradient color
- export const PRODUCTS: MINIMUM 18 products. Each: { id, name, price, oldPrice, rating, reviews, category, colors[], sizes[], description, gradient (for placeholder image) }
- Use vibrant tailwind gradient strings as placeholder images (e.g. "from-pink-400 to-purple-500"). NO external image URLs.

CART STATE: use a top-level useState in App.tsx; pass setCart down. Cart badge in tab bar must update live. "Add to Cart" must show toast/animation.

VISUAL: bold colorful gradient brand color, white cards with soft shadows, rounded-2xl, price in brand color + bold, sale tags, free shipping badge.
`,
};

const SOCIAL: Blueprint = {
  id: "social",
  name: "Social Feed",
  keywords: ["social", "instagram", "twitter", "facebook", "feed", "post", "like", "follow", "community"],
  minFiles: 12,
  description: `
DOMAIN: SOCIAL FEED MOBILE APP — Instagram/Twitter feel.

SCREENS: FeedScreen (stories row + posts), ExploreScreen (2-col image grid), CreatePostScreen (image + caption), NotificationsScreen (likes/follows list), ProfileScreen (avatar, stats: posts/followers/following, 3-col post grid), PostDetailsScreen (full post + comments).
COMPONENTS: BottomTabBar (Home, Explore, +Create FAB-style center, Notifications, Profile), StoryCircle, PostCard (avatar+name+time, image, like/comment/share row, caption, comments preview), CommentRow.
DATA: 12+ users with avatars (gradient circles + initials), 20+ posts with gradient images, 30+ comments, 15+ notifications.
INTERACTIONS: like toggles heart + count + animation; comment input works; story tap opens viewer.
`,
};

const CHAT: Blueprint = {
  id: "chat",
  name: "Chat / Messaging",
  keywords: ["chat", "message", "messaging", "whatsapp", "messenger", "telegram", "dm", "conversation"],
  minFiles: 10,
  description: `
DOMAIN: CHAT MOBILE APP — WhatsApp/Telegram feel.

SCREENS: ChatsScreen (list of conversations with last message + time + unread badge), ConversationScreen (message bubbles left/right, input bar with attach/emoji/send, typing indicator), CallsScreen (call history list), ContactsScreen, ProfileScreen, NewChatScreen.
COMPONENTS: BottomTabBar (Chats, Calls, Contacts, Profile), ChatRow (avatar + name + preview + time + badge), MessageBubble (variant: sent/received, with timestamp + read tick), MessageInput.
DATA: 10+ contacts, 8+ conversations each with 15+ messages mixing sent/received, realistic timestamps.
INTERACTIONS: tap chat → opens conversation; sending message appends to list and auto-scrolls; back button returns to list.
`,
};

const TODO: Blueprint = {
  id: "todo",
  name: "Todo / Notes / Productivity",
  keywords: ["todo", "to-do", "task", "notes", "note", "productivity", "reminder", "checklist"],
  minFiles: 8,
  description: `
DOMAIN: TODO/NOTES MOBILE APP.

SCREENS: TodayScreen (today's tasks grouped by time), AllTasksScreen (filter chips: All/Active/Done/Starred), AddTaskScreen (title, notes, due date, priority, category), CategoriesScreen (folders with task counts + colors), ProfileScreen (stats: completed today/streak).
COMPONENTS: BottomTabBar (Today, Tasks, +Add FAB, Categories, Profile), TaskRow (checkbox + title + due chip + priority dot), CategoryCard, FAB.
DATA: 6 categories (Personal/Work/Shopping/Health/Study/Travel) with colors, 20+ tasks across them and dates.
INTERACTIONS: checkbox toggles done with strike-through animation; swipe-or-tap delete; add task screen actually adds to state.
`,
};

const DASHBOARD: Blueprint = {
  id: "dashboard",
  name: "Dashboard / Analytics",
  keywords: ["dashboard", "analytics", "admin", "stats", "metrics", "kpi", "report"],
  minFiles: 9,
  description: `
DOMAIN: MOBILE DASHBOARD — admin analytics on phone.

SCREENS: OverviewScreen (4 KPI cards in 2x2 grid, line chart card, recent activity list), AnalyticsScreen (bar chart by day, category breakdown), TransactionsScreen (filterable list with status badges), CustomersScreen (avatars + spend), ProfileScreen.
COMPONENTS: BottomTabBar (Overview, Analytics, Transactions, Customers, Profile), KpiCard (label, big number, % change with up/down arrow + color), MiniChart (use simple SVG polylines/bars, NO chart libs), TransactionRow.
DATA: 12 months KPI history, 30+ transactions, 15+ customers with realistic numbers.
VISUAL: dark theme accent, gradient KPI tiles, glow shadows.
`,
};

const BLOG: Blueprint = {
  id: "blog",
  name: "Blog / News Reader",
  keywords: ["blog", "news", "article", "magazine", "reader", "medium"],
  minFiles: 8,
  description: `
DOMAIN: BLOG/NEWS MOBILE APP — Medium/news reader feel.

SCREENS: HomeScreen (featured hero article + horizontal category tabs + article list), CategoryScreen (filtered article list), ArticleScreen (large header gradient, title, author row, reading time, body paragraphs, related articles at bottom), BookmarksScreen, ProfileScreen, SearchScreen.
COMPONENTS: BottomTabBar (Home, Categories, Bookmarks, Profile), ArticleCard (gradient cover, category tag, title, author + time), CategoryTab.
DATA: 6 categories, 15+ articles each with realistic title/excerpt/body (3-5 paragraphs)/author/readTime/gradient cover.
INTERACTIONS: bookmark toggle persists in state; tap article opens detail; back button.
`,
};

const BOOKING: Blueprint = {
  id: "booking",
  name: "Booking / Appointment",
  keywords: ["booking", "appointment", "reservation", "doctor", "salon", "barber", "hotel", "spa"],
  minFiles: 10,
  description: `
DOMAIN: BOOKING/APPOINTMENT MOBILE APP.

SCREENS: HomeScreen (search + service categories grid + "Top rated" providers), ProvidersScreen (filterable list of providers with rating + price), ProviderDetailsScreen (cover, name, rating, services list with prices, about), BookingScreen (calendar date picker + time slots grid + "Confirm"), MyBookingsScreen (upcoming/past tabs with cards), ProfileScreen.
COMPONENTS: BottomTabBar (Home, Search, Bookings, Profile), ProviderCard, ServiceRow, DatePickerStrip (horizontal dates), TimeSlotChip.
DATA: 6 service categories, 12+ providers with rating/price/specialty/gradient avatar, time slots per date, 4+ existing bookings.
INTERACTIONS: pick date → time slots update; confirm → adds to MyBookings + success modal.
`,
};

const FOOD: Blueprint = {
  id: "food",
  name: "Food Delivery",
  keywords: ["food", "delivery", "restaurant", "foodpanda", "ubereats", "menu", "meal", "takeout"],
  minFiles: 13,
  description: `
DOMAIN: FOOD DELIVERY MOBILE APP — Foodpanda/UberEats feel.

SCREENS: HomeScreen (location bar, search, cuisine chips, "Popular near you" restaurant cards, offer banners), RestaurantScreen (cover, name, rating/time/distance, menu sections with item rows), CartScreen (items grouped by restaurant, delivery fee, total, "Checkout"), CheckoutScreen (address, payment, "Place Order"), OrderTrackingScreen (status timeline: Confirmed → Preparing → On the way → Delivered, map placeholder), OrdersScreen (history), ProfileScreen.
COMPONENTS: BottomTabBar (Home, Search, Cart with badge, Orders, Profile), RestaurantCard (gradient cover, name, cuisine, rating, time, delivery fee), MenuItemRow (image, name, price, +/- add), CuisineChip, OrderStatusStep.
DATA: 8 cuisines, 12+ restaurants with rating/time/cuisine/gradient cover, each restaurant with 8+ menu items having price/description/gradient.
INTERACTIONS: add item → cart badge updates; tap restaurant → menu; checkout → order tracking screen with animated status.
`,
};

const ALL: Blueprint[] = [ECOMMERCE, SOCIAL, CHAT, TODO, DASHBOARD, BLOG, BOOKING, FOOD];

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
