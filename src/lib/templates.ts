// Project templates — clicking one in Dashboard pre-fills the project + auto-sends a starter prompt in Builder.
// Each starterPrompt is structured so the AI builds a COMPLETE working app:
//   • Routes / bottom-nav structure
//   • Every screen explicitly listed with its key components
//   • Realistic seed data counts
//   • Design system (colors, typography, spacing) hint
//   • Working interactions (state + navigation between screens)

export type Template = {
  id: string;
  emoji: string;
  name: string;
  tagline: string;
  gradient: string; // tailwind gradient classes
  defaultName: string;
  defaultDescription: string;
  starterPrompt: string;
};

const baseRules = (appName: string) =>
  `Build a COMPLETE, fully working mobile-first ${appName}. Requirements:
- Use react-router-dom with proper routes for every screen and a fixed bottom navigation bar (icons + labels) that highlights the active tab.
- Every button, link, tab, filter chip, and card MUST be wired up — no dead UI. State is shared via React context or zustand so navigation between screens preserves data.
- Use a custom design system in index.css and tailwind.config.ts (HSL semantic tokens, gradient brand color, rounded-2xl cards, soft shadows, smooth framer-motion page transitions).
- Seed all screens with rich, realistic mock data (names, images via picsum / unsplash style placeholders, prices, dates).
- Use lucide-react icons, shadcn/ui components, and tailwind only — no extra UI libs.
- Include empty states, loading skeletons, and toast feedback for actions.

📁 **MODULAR FILE RULE (STRICT — applies to every file you generate from this template):**
- NO file may exceed **300 lines**. Target ~150-220 lines per file.
- If any component approaches 250 lines, split it into sub-components in a sibling folder (e.g. \`components/cart/CartItem.tsx\`, \`CartSummary.tsx\`, \`CartPromoInput.tsx\`).
- Each screen lives in \`src/pages/\` and ONLY composes components — pages should be thin (under 120 lines).
- Reusable UI primitives (Button variants, Card, Badge) → \`src/components/ui/\`.
- Feature components grouped by domain: \`src/components/<feature>/<Name>.tsx\` (e.g. \`components/product/\`, \`components/cart/\`).
- Hooks in \`src/hooks/\`, types in \`src/types.ts\`, mock data in \`src/data/<feature>.ts\`.
- Before writing any file >250 lines, STOP and split it. Maximum component nesting is fine — prefer many small files over few large ones.

Now build the following structure:`;

export const TEMPLATES: Template[] = [
  {
    id: "ecommerce",
    emoji: "🛒",
    name: "E-commerce",
    tagline: "Online store with cart & checkout",
    gradient: "from-pink-500 to-rose-500",
    defaultName: "My Shop",
    defaultDescription: "Mobile e-commerce app with product catalog, cart and checkout.",
    starterPrompt: `${baseRules("e-commerce shopping app")}
Screens & routes:
1. /home — search bar, category chips (6+), "Featured" carousel, trending products grid.
2. /category/:id — products grid with sort & filter sheet (price, rating).
3. /product/:id — image gallery, variant selector (size/color), quantity, "Add to cart" + "Buy now".
4. /cart — line items with qty controls, swipe-to-delete, subtotal, promo code input, checkout button.
5. /checkout — address form, payment method radio, order summary, "Place order" → success screen with order id.
6. /orders — list of past orders with status badges, tap → order details.
7. /profile — avatar, stats (orders, wishlist, addresses), settings list, logout.
Seed: 6 categories, 24+ products with images/price/rating, 3 sample past orders.`,
  },
  {
    id: "chat",
    emoji: "💬",
    name: "Chat",
    tagline: "WhatsApp-style messaging",
    gradient: "from-emerald-500 to-teal-500",
    defaultName: "My Chat",
    defaultDescription: "Mobile chat / messaging app with conversations and message bubbles.",
    starterPrompt: `${baseRules("WhatsApp-style messaging app")}
Screens & routes:
1. /chats — search, list of conversations (avatar, name, last message preview, time, unread badge), pull-to-refresh.
2. /chat/:id — header with avatar + online status, message bubbles (sent right / received left, timestamps, read ticks), typing indicator, input with emoji/attach buttons, working send (appends to state).
3. /calls — recent calls list with incoming/outgoing/missed icons, video & voice call buttons.
4. /contacts — searchable contact list, tap → start chat.
5. /profile — avatar, name, status, settings (theme, notifications), logout.
Seed: 10 conversations each with 15+ realistic alternating messages, 8 call entries, 20 contacts.`,
  },
  {
    id: "social",
    emoji: "📱",
    name: "Social Feed",
    tagline: "Instagram-style posts & profiles",
    gradient: "from-fuchsia-500 to-purple-600",
    defaultName: "My Social",
    defaultDescription: "Instagram-like social feed mobile app with posts, likes and comments.",
    starterPrompt: `${baseRules("Instagram-style social feed app")}
Screens & routes:
1. /feed — stories rail at top (12+ users), scrollable posts (image, like/comment/share/save buttons that toggle, caption, comments preview).
2. /explore — masonry grid of 24+ posts with search.
3. /create — image picker placeholder, caption input, "Post" button (adds to feed state).
4. /notifications — likes/follows/comments list grouped by Today / This week.
5. /profile/:id — avatar, bio, stats (posts/followers/following), 3-tab grid (posts, reels, tagged), follow button.
6. /post/:id — full post + comments thread with reply.
Seed: 12 users, 24+ posts with images and 5+ comments each.`,
  },
  {
    id: "todo",
    emoji: "📋",
    name: "Todo / Notes",
    tagline: "Task & productivity tracker",
    gradient: "from-indigo-500 to-blue-500",
    defaultName: "My Tasks",
    defaultDescription: "Mobile todo / notes / productivity app with categories.",
    starterPrompt: `${baseRules("todo / productivity app")}
Screens & routes:
1. /today — greeting, progress ring (% done), today's tasks grouped by time of day, swipe to complete.
2. /tasks — all tasks with filter chips (All, Today, Upcoming, Done), search, sort.
3. /add — task form (title, notes, category, due date picker, priority, reminder), save → returns to list.
4. /categories — colored category cards with count, tap → filtered list, add new category.
5. /profile — streak counter, weekly chart of completed tasks, settings.
Seed: 6 categories with distinct HSL colors, 24+ tasks across categories with mixed due dates and priorities.
Tasks must persist in localStorage so reload keeps state.`,
  },
  {
    id: "fitness",
    emoji: "💪",
    name: "Fitness",
    tagline: "Workout & training tracker",
    gradient: "from-orange-500 to-red-500",
    defaultName: "My Fitness",
    defaultDescription: "Mobile fitness / workout tracker app with exercises and history.",
    starterPrompt: `${baseRules("fitness / workout tracker app")}
Screens & routes:
1. /home — today's workout card, weekly streak, quick stats (calories, minutes, workouts), upcoming sessions.
2. /workouts — list grouped by muscle group (Chest, Back, Legs, etc.) with difficulty badges.
3. /workout/:id — header image, exercises list with sets×reps, "Start" → /workout/:id/run with rest timer (working countdown), set completion checkboxes, finish summary.
4. /history — calendar heatmap (intensity by day), list of past workouts.
5. /profile — body stats, goals progress bars, settings.
Seed: 5 muscle groups, 12 workouts each with 5–8 exercises and realistic sets/reps.`,
  },
  {
    id: "food",
    emoji: "🍔",
    name: "Food Delivery",
    tagline: "Foodpanda-style ordering",
    gradient: "from-amber-500 to-orange-600",
    defaultName: "My Food App",
    defaultDescription: "Foodpanda-style mobile food delivery app with restaurants and menus.",
    starterPrompt: `${baseRules("Foodpanda-style food delivery app")}
Screens & routes:
1. /home — location bar, search, cuisine chips (8+), "Top rated" carousel, restaurants list with rating/eta/delivery fee.
2. /restaurant/:id — banner, info, menu grouped by section (Starters, Mains, Drinks, Desserts), each item has add-to-cart with qty.
3. /cart — items grouped by restaurant, quantity controls, delivery fee, subtotal, "Checkout".
4. /checkout — address selector, payment method, delivery instructions, place order.
5. /track/:orderId — animated stepper (Confirmed → Preparing → Out for delivery → Delivered), live ETA, courier card.
6. /orders — past orders list, reorder button.
7. /profile — addresses, payment methods, favorites, settings.
Seed: 12 restaurants each with 10+ menu items across 3 sections.`,
  },
  {
    id: "blog",
    emoji: "📚",
    name: "Blog / News",
    tagline: "Medium-style article reader",
    gradient: "from-cyan-500 to-blue-600",
    defaultName: "My Blog",
    defaultDescription: "Medium-style mobile blog / news reader app with articles and categories.",
    starterPrompt: `${baseRules("Medium-style blog / news reader app")}
Screens & routes:
1. /home — featured hero article, category chips (6+), "For you" article list (cover, title, author, read time, claps).
2. /category/:id — articles list filtered by category.
3. /article/:id — hero image, title, author row (avatar + follow), reading-time, beautifully typeset body (h2, p, blockquote, code), clap button (animates count), bookmark, share.
4. /bookmarks — saved articles list, swipe to remove.
5. /search — search input, recent searches, results list.
6. /profile — avatar, bio, stats (articles read, bookmarks), reading history, settings.
Seed: 6 categories, 18+ articles each with 4–6 paragraphs of realistic body text.`,
  },
  {
    id: "booking",
    emoji: "📅",
    name: "Booking",
    tagline: "Appointment & reservation",
    gradient: "from-violet-500 to-indigo-600",
    defaultName: "My Booking App",
    defaultDescription: "Mobile booking / appointment app with providers and date/time selection.",
    starterPrompt: `${baseRules("booking / appointment app")}
Screens & routes:
1. /home — search, service categories (6+), "Top rated providers" carousel, nearby providers list.
2. /providers — filter sheet (rating, distance, price), sortable list with rating + price + distance.
3. /provider/:id — header (cover + avatar), about, services list (name + duration + price), reviews, "Book" CTA.
4. /book/:providerId — service selector, horizontal date strip (next 14 days), time slots grid (booked slots disabled), notes input, confirm → success screen.
5. /bookings — tabs (Upcoming / Past), cards with cancel/reschedule actions.
6. /profile — saved providers, payment methods, notification settings.
Seed: 6 categories, 12+ providers each with 4 services and 5+ reviews.`,
  },
  {
    id: "admin-dashboard",
    emoji: "📊",
    name: "Admin Dashboard",
    tagline: "Analytics, users & orders panel",
    gradient: "from-slate-700 to-slate-900",
    defaultName: "My Admin Panel",
    defaultDescription: "Desktop-first admin dashboard with analytics, user management, orders and role-based access.",
    starterPrompt: `Build a COMPLETE, fully working DESKTOP-FIRST admin dashboard. This is NOT a mobile app — optimize for laptop / large screens with a collapsible sidebar layout. Requirements:
- Use react-router-dom with nested routes under /dashboard. Use shadcn Sidebar (collapsible="icon") wrapped in SidebarProvider in a DashboardLayout — sidebar must collapse to a narrow icon strip and a SidebarTrigger lives in the top bar so it is ALWAYS visible.
- Use a custom design system in index.css and tailwind.config.ts (HSL semantic tokens — neutral slate/zinc base + a single brand accent, subtle borders, soft shadows, rounded-xl cards, refined typography). Support dark mode via next-themes with a toggle in the top bar.
- Use recharts for ALL graphs (LineChart, BarChart, PieChart, AreaChart) — never raw SVG. Use shadcn Table for ALL data lists with manual pagination (10/25/50 per page selector), column header sort, and search Input + Select filters above the table.
- Use lucide-react icons, shadcn/ui components, tailwind only. Include skeleton loaders (NOT spinners), empty states with helpful CTAs, and toast feedback for every mutation.
- Role-based access: protect /dashboard with a <RequireAdmin> wrapper. If Lovable Cloud (Supabase) is connected, call the has_role RPC to check admin role; otherwise mock with isAdmin=true and show a banner "Connect Lovable Cloud to enforce real admin access".
- Every button, filter, pagination control, sidebar item, search box MUST be wired up — no dead UI. Sidebar active route is highlighted via NavLink with activeClassName.
- The SidebarProvider wrapper div must use min-h-screen flex w-full so the layout stretches correctly.

Layout:
- DashboardLayout: SidebarProvider → AppSidebar (left) + main column (TopBar sticky on top + <Outlet />).
- AppSidebar: brand logo at top, 5 nav items using NavLink (Overview, Users, Orders, Analytics, Settings), collapses to icon-only mode preserving icons.
- TopBar: SidebarTrigger on the left, global search Input (with Cmd+K hint), notification bell with unread badge DropdownMenu (5 sample notifications), theme toggle, user avatar DropdownMenu (Profile / Settings / Logout).

Routes & screens:
1. /dashboard (Overview) — 4 StatCards in a grid (Total Revenue, Active Users, Orders Today, Growth %) each with icon, big number, % delta vs last period (green up / red down arrow), and a tiny inline sparkline. Below: 2-column grid with a recharts LineChart "Revenue — last 30 days" and a recharts BarChart "Top 5 Products by sales". Below that: "Recent Orders" mini table showing the last 5 rows.
2. /dashboard/users — Card containing search Input + role Select filter + status Select filter + "Add user" Button. shadcn Table with columns: avatar+name, email, role badge, status badge (active/banned), joined date, last login, actions DropdownMenu (View, Edit, Ban, Delete). Pagination footer showing "X–Y of Z", page size selector, prev/next buttons.
3. /dashboard/orders — Same table pattern. Columns: order id, customer, amount, payment method badge, status badge (pending/approved/rejected/refunded), date, actions. Top filters: status tabs (All / Pending / Approved / Rejected) + date range picker + search.
4. /dashboard/analytics — Tabs (Revenue / Users / Traffic). Each tab has a big recharts chart (Area / Bar / Pie) + 3 supporting metric cards. A date range selector (7d / 30d / 90d / 1y) controls all charts on the page.
5. /dashboard/settings — Tabbed form (General / Appearance / Notifications / Security) using shadcn Form components, with save buttons and toast confirmation.

Reusable components to create:
- <StatCard title value delta icon trend /> — used 4× on Overview.
- <DataTable columns data /> — wraps shadcn Table with sort, search, pagination.
- <PageHeader title description action /> — top of every page.
- <RequireAdmin> — route guard component.

Seed mock data in src/lib/mockData.ts:
- 50 users (mix of admin/user roles, active/banned, realistic names + avatar URLs)
- 80 orders across all statuses with realistic amounts and dates spanning 90 days
- 30 days of revenue data points for the line chart
- 5 top products with sales counts for the bar chart
- 5 sample notifications

If real data tables are needed, generate SQL with proper RLS policies and the public.user_roles + has_role(user_id, role) pattern (admin/user enum). NEVER store roles on the profiles table — that creates privilege escalation risk. Otherwise use the mock data and persist user edits to localStorage so the dashboard feels real.`,
  },
];
