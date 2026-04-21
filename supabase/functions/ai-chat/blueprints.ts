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

// ─────────────────────────────────────────────────────────────────────
// TIER 2 — Medium blueprints: screen list + key features + data model only.
// AI fills in the rest using MOBILE_RULES.
// ─────────────────────────────────────────────────────────────────────

const FITNESS: Blueprint = {
  id: "fitness",
  name: "Fitness / Workout Tracker",
  keywords: ["fitness", "workout", "gym", "exercise", "training", "muscle", "cardio"],
  minFiles: 9,
  description: `
DOMAIN: FITNESS / WORKOUT MOBILE APP.
SCREENS: Home (today's plan + streak + quick stats), Workouts (list of programs by muscle group), WorkoutDetails (exercise list with sets/reps + start button → timer screen), History (past sessions with calendar heatmap), Profile (weight/goals/badges).
COMPONENTS: BottomTabBar (Home, Workouts, +Start FAB, History, Profile), ExerciseRow, TimerCard, StatTile, StreakRing.
DATA MODEL: Workout { id, name, muscleGroup, duration, difficulty, exercises[] }, Exercise { id, name, sets, reps, restSec, gradient }. Provide 8+ workouts across chest/back/legs/cardio/abs, each with 5+ exercises.
KEY INTERACTIONS: start workout → timer counts down rest, mark set done, finish → adds to history.
`,
};

const HABIT: Blueprint = {
  id: "habit",
  name: "Habit Tracker",
  keywords: ["habit", "streak", "daily routine", "self improvement"],
  minFiles: 8,
  description: `
DOMAIN: HABIT TRACKER MOBILE APP.
SCREENS: Today (today's habits with check circles + progress ring), Habits (all habits list with streak count), AddHabit (name, icon, color, frequency, reminder time), Stats (weekly heatmap + completion %), Profile.
COMPONENTS: BottomTabBar (Today, Habits, +Add FAB, Stats, Profile), HabitRow (icon + name + streak flame + check), ProgressRing, WeekHeatmap.
DATA MODEL: Habit { id, name, icon, color, frequency, streak, completedDates[] }. Provide 8+ realistic habits (drink water, read, meditate, walk, etc.).
KEY INTERACTIONS: tap circle → toggles done with animation + streak updates; add habit screen actually adds.
`,
};

const EXPENSE: Blueprint = {
  id: "expense",
  name: "Expense / Finance Tracker",
  keywords: ["expense", "finance", "budget", "money", "spending", "wallet", "transaction"],
  minFiles: 9,
  description: `
DOMAIN: EXPENSE TRACKER MOBILE APP.
SCREENS: Home (balance card + this month income/expense + recent transactions), Transactions (filterable list by category/date), AddTransaction (amount, category, note, date, type: income/expense), Stats (donut chart by category + monthly bar chart, SVG only no libs), Profile.
COMPONENTS: BottomTabBar (Home, Transactions, +Add FAB, Stats, Profile), TransactionRow (icon + category + note + amount colored), CategoryDonut (SVG), BalanceCard.
DATA MODEL: Transaction { id, type, amount, category, note, date, icon, color }. Provide 25+ realistic transactions across 8 categories.
KEY INTERACTIONS: add transaction updates balance + lists; filter chips work; donut updates with data.
`,
};

const RECIPE: Blueprint = {
  id: "recipe",
  name: "Recipe / Cooking",
  keywords: ["recipe", "cooking", "cook", "kitchen", "meal plan", "ingredient"],
  minFiles: 8,
  description: `
DOMAIN: RECIPE MOBILE APP.
SCREENS: Home (search + cuisine chips + featured + "Quick & Easy"), Categories, RecipeDetails (cover gradient, time/servings/difficulty, ingredients with checkboxes, step-by-step), Saved, Profile.
COMPONENTS: BottomTabBar (Home, Categories, Saved, Profile), RecipeCard, IngredientRow, StepRow.
DATA MODEL: Recipe { id, name, cuisine, time, servings, difficulty, rating, ingredients[], steps[], gradient }. Provide 15+ recipes across 6 cuisines.
KEY INTERACTIONS: bookmark toggle; ingredient checkbox; step counter.
`,
};

const EDUCATION: Blueprint = {
  id: "education",
  name: "Education / Course",
  keywords: ["course", "education", "learning", "udemy", "lesson", "tutorial", "study"],
  minFiles: 9,
  description: `
DOMAIN: ONLINE COURSE MOBILE APP.
SCREENS: Home (continue learning + categories + featured), Browse (course list with filters), CourseDetails (cover, instructor, rating, lessons list with lock icons, enroll), LessonScreen (video placeholder + description + next/prev), MyCourses (in-progress with progress bars), Profile.
COMPONENTS: BottomTabBar (Home, Browse, MyCourses, Profile), CourseCard, LessonRow, ProgressBar.
DATA MODEL: Course { id, title, instructor, rating, students, price, lessons[], gradient }, Lesson { id, title, duration, locked, completed }. Provide 10+ courses.
KEY INTERACTIONS: enroll unlocks lessons; mark lesson complete updates progress.
`,
};

const REALESTATE: Blueprint = {
  id: "realestate",
  name: "Real Estate / Property",
  keywords: ["real estate", "property", "house", "apartment", "rent", "buy home", "listing"],
  minFiles: 9,
  description: `
DOMAIN: REAL ESTATE MOBILE APP.
SCREENS: Home (search + type chips: Buy/Rent/Sold + featured + nearby), Search (filters: price, beds, baths), PropertyDetails (image gallery, price, beds/baths/sqft row, description, agent card, amenities, "Schedule Tour"), Saved, Profile.
COMPONENTS: BottomTabBar (Home, Search, Saved, Profile), PropertyCard, FilterChip, AgentCard.
DATA MODEL: Property { id, title, price, type, beds, baths, sqft, address, amenities[], agent, gradient }. Provide 15+ properties.
KEY INTERACTIONS: save toggles heart; filter chips update results.
`,
};

const DATING: Blueprint = {
  id: "dating",
  name: "Dating / Match",
  keywords: ["dating", "tinder", "bumble", "match", "swipe"],
  minFiles: 8,
  description: `
DOMAIN: DATING MOBILE APP — Tinder feel.
SCREENS: Discover (swipeable cards: photo gradient + name/age + bio + interests), Matches (grid), Chats (matched conversations), Likes (who liked you, blurred), Profile (edit photos, bio, interests).
COMPONENTS: BottomTabBar (Discover, Matches, Chats, Likes, Profile), SwipeCard (framer-motion drag), ActionButtons (pass/super like/like circles), MatchCard.
DATA MODEL: Person { id, name, age, bio, distance, interests[], gradient }. Provide 15+ profiles.
KEY INTERACTIONS: drag card left/right with rotation + opacity; tap actions also swipe; match modal on like.
`,
};

const EVENT: Blueprint = {
  id: "event",
  name: "Event Booking / Tickets",
  keywords: ["event", "ticket", "concert", "festival", "show", "eventbrite"],
  minFiles: 9,
  description: `
DOMAIN: EVENT BOOKING MOBILE APP.
SCREENS: Home (search + category chips: Music/Sports/Tech/Arts + featured + "This weekend"), Browse, EventDetails (cover, title, date/time/location, about, ticket types with price + qty, "Buy Tickets"), MyTickets (upcoming/past with QR placeholder), Profile.
COMPONENTS: BottomTabBar (Home, Browse, Tickets, Profile), EventCard (gradient cover, date badge, title, venue), TicketTypeRow, QRPlaceholder.
DATA MODEL: Event { id, title, category, date, time, venue, city, ticketTypes[], gradient }. Provide 15+ events.
KEY INTERACTIONS: select tickets → adds to MyTickets; quantity stepper.
`,
};

const MUSIC: Blueprint = {
  id: "music",
  name: "Music / Podcast Player",
  keywords: ["music", "podcast", "spotify", "song", "playlist", "audio player"],
  minFiles: 9,
  description: `
DOMAIN: MUSIC PLAYER MOBILE APP — Spotify feel.
SCREENS: Home (recently played + made for you + new releases), Search (genres grid + search), Library (playlists/artists/downloaded tabs), NowPlaying (full-screen large gradient cover, title, artist, progress bar, play/pause/next/prev/shuffle/repeat), Profile.
COMPONENTS: BottomTabBar (Home, Search, Library, Profile), MiniPlayer (sticky above tab bar), TrackRow, PlaylistCard.
DATA MODEL: Track { id, title, artist, album, durationSec, gradient }, Playlist { id, name, tracks[], gradient }. Provide 6+ playlists with 8+ tracks each.
KEY INTERACTIONS: tap track → mini player updates + can expand to NowPlaying; play/pause; progress simulates with setInterval.
`,
};

const NEWS: Blueprint = {
  id: "news",
  name: "News Reader",
  keywords: ["news", "headlines", "breaking", "newspaper", "press"],
  minFiles: 8,
  description: `
DOMAIN: NEWS READER MOBILE APP.
SCREENS: Home (top stories + horizontal category tabs: World/Tech/Sports/Business/Entertainment + article list), Category, ArticleScreen (large gradient header, title, author + date + reading time, body 4-6 paragraphs, related), Saved, Profile.
COMPONENTS: BottomTabBar (Home, Categories, Saved, Profile), NewsCard, CategoryTab.
DATA MODEL: Article { id, title, category, source, author, date, readTime, excerpt, body, gradient }. Provide 20+ articles.
KEY INTERACTIONS: bookmark toggle; category tab filters list.
`,
};

const QUIZ: Blueprint = {
  id: "quiz",
  name: "Quiz / Trivia",
  keywords: ["quiz", "trivia", "exam prep", "test prep", "mcq"],
  minFiles: 8,
  description: `
DOMAIN: QUIZ MOBILE APP.
SCREENS: Home (categories grid + daily challenge + leaderboard preview), Categories, QuizScreen (question card with 4 options, timer bar, progress dots), ResultScreen (score, correct/wrong, "Play again" + "Review answers"), Leaderboard, Profile (stats: played/won/streak).
COMPONENTS: BottomTabBar (Home, Categories, Leaderboard, Profile), CategoryCard, OptionButton (color: green correct / red wrong), TimerBar.
DATA MODEL: Question { id, category, text, options[], correctIndex }, Category { id, name, icon, color, count }. Provide 6 categories with 8+ questions each.
KEY INTERACTIONS: select option → instant feedback color + auto-next; timer counts down; final score animates.
`,
};

const AICHAT: Blueprint = {
  id: "aichat",
  name: "AI Chatbot",
  keywords: ["ai chat", "chatbot", "ai assistant", "gpt", "ai bot"],
  minFiles: 8,
  description: `
DOMAIN: AI CHATBOT MOBILE APP — ChatGPT feel.
SCREENS: Chat (conversation messages: user/assistant bubbles + typing dots + input bar + send), History (past chats list), NewChat (suggested prompts grid), Settings/Profile (model picker, theme), About.
COMPONENTS: BottomTabBar (Chat, History, +New FAB, Settings), MessageBubble (user right gradient, assistant left white card with avatar), TypingDots, PromptSuggestionCard.
DATA MODEL: Conversation { id, title, messages[], updatedAt }, Message { id, role, content, time }. Provide 5+ past conversations with 8+ messages each. Mock AI responses with canned answers triggered on send (after 800ms typing delay).
KEY INTERACTIONS: send → typing dots → mock reply appended; tap history → loads conversation; suggested prompt fills input.
`,
};

const CALCULATOR: Blueprint = {
  id: "calculator",
  name: "Calculator / Utility",
  keywords: ["calculator", "calculate", "calc", "hisab", "hishab", "গণনা", "ক্যালকুলেটর"],
  minFiles: 4,
  description: `
DOMAIN: CALCULATOR / UTILITY APP — keep it compact and reliable.

SCREENS: CalculatorScreen (display + keypad + history drawer), HistoryScreen (recent calculations with tap-to-reuse), SettingsScreen (theme/accent + haptic toggle), ConverterScreen (simple percent/tip/unit helper).
COMPONENTS: BottomTabBar (Calculator, History, Converter, Settings), Display, KeypadButton, HistoryItem.
DATA MODEL: CalculationHistoryItem { id, expression, result, createdAt }. Keep mock data small (5-8 items).
KEY INTERACTIONS: number/operator buttons update expression, equals evaluates safely, clear/backspace work, completed calculations append to history, tapping history restores it.
IMPLEMENTATION: Prefer 4-6 files only. Avoid complex parser libraries; implement a small safe evaluator for numbers and + - * / % parentheses or simpler operation chaining.
`,
};

const ALL: Blueprint[] = [
  // Tier 1 (detailed)
  ECOMMERCE, SOCIAL, CHAT, TODO, DASHBOARD, BLOG, BOOKING, FOOD,
  // Tier 2 (medium)
  FITNESS, HABIT, EXPENSE, RECIPE, EDUCATION, REALESTATE, DATING, EVENT, MUSIC, NEWS, QUIZ, AICHAT, CALCULATOR,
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

// ─────────────────────────────────────────────────────────────────────
// TIER 3 — Generic auto-blueprint when no domain matched.
// Forces AI to first reason about the domain, then build min 5 screens.
// ─────────────────────────────────────────────────────────────────────
export const GENERIC_BLUEPRINT = `
NO SPECIFIC DOMAIN BLUEPRINT MATCHED — apply this generic mobile app contract.

STEP 1 (THINK FIRST): Identify the domain from the user's request. Decide what 5-7 screens a real mobile app in this domain would have. Decide the core data model (2-4 entities with realistic fields).

STEP 2 (BUILD COMPLETELY): Produce a real working app, NOT a placeholder:
- MINIMUM 3-5 screens depending on app complexity, each its own file in /src/screens/
- Working bottom tab bar (4-5 tabs) that switches screens via useState — NOT just visual decoration
- Top app bar on every screen
- At least one meaningful interactive flow (detail, create/add, calculate, filter, or edit depending on domain)
- Rich mock data only where useful; simple utility apps can use 5-8 history/sample items
- Page transitions via framer-motion AnimatePresence

REQUIRED FILE STRUCTURE:
- /src/App.tsx (global state + screen switcher)
- /src/components/BottomTabBar.tsx
- /src/components/TopBar.tsx
- /src/screens/*.tsx (one per screen)
- /src/components/*.tsx (cards, rows, chips reused across screens)
- /src/data/mock.ts (rich mock dataset)

FORBIDDEN: single-screen apps, fake non-working buttons, "Coming soon" placeholders, less than 10 list items, marketing landing page style.
`;
