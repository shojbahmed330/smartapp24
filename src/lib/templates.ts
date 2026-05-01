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
  {
    id: "saas-landing",
    emoji: "🚀",
    name: "SaaS Landing",
    tagline: "High-converting marketing site",
    gradient: "from-violet-600 to-fuchsia-600",
    defaultName: "My SaaS",
    defaultDescription: "Modern SaaS marketing landing page with hero, features, pricing, testimonials.",
    starterPrompt: `Build a COMPLETE, fully working DESKTOP-FIRST SaaS marketing landing page. This is a marketing site, NOT an app — optimize for laptop/desktop with smooth scrolling sections. Requirements:
- Use react-router-dom with routes: /, /pricing, /blog, /blog/:slug, /docs, /login, /signup. Smooth scroll for in-page anchors.
- Custom design system in index.css and tailwind.config.ts using HSL semantic tokens (a single bold brand gradient + neutral surfaces). Support light AND dark theme toggle (next-themes) in the navbar.
- Use framer-motion for: hero entrance (staggered), section reveals on scroll (whileInView), animated stats counter, marquee logos.
- Use lucide-react icons, shadcn/ui (Button, Card, Tabs, Accordion, Badge), tailwind only.
- Every CTA, nav link, anchor link, pricing toggle, FAQ accordion, theme toggle MUST work.

📁 **MODULAR FILE RULE (STRICT):**
- NO file > 300 lines (target 150-220).
- Each landing section is its own component in \`src/components/landing/\`: Navbar, HeroSection, LogoMarquee, FeatureGrid, FeatureSpotlight, HowItWorks, PricingSection, TestimonialsSection, FaqSection, CtaBanner, Footer.
- The home page (\`src/pages/Home.tsx\`) just composes these — under 80 lines.
- Reusable: \`components/ui/GradientText.tsx\`, \`AnimatedCounter.tsx\`, \`SectionHeading.tsx\`.
- Mock data in \`src/data/{features,pricing,testimonials,faqs,logos}.ts\`.

Sections (top → bottom on /):
1. **Navbar** — sticky, glass blur on scroll, logo, nav links (Features, Pricing, Docs, Blog), theme toggle, "Sign in" + gradient "Start free" CTA.
2. **Hero** — eyebrow chip ("New: AI assistant ✨"), huge gradient headline (2 lines), supporting paragraph, dual CTAs ("Start free trial" + "Watch demo" with play icon), trust row ("No credit card • 14-day trial • SOC 2"), product screenshot mockup with subtle tilt + glow.
3. **Logo marquee** — "Trusted by teams at" + infinite-scroll logo strip (8+ greyscale brand-name SVGs/divs).
4. **Feature grid** — section heading + 6 feature cards (icon + title + 2-line desc), bento-style asymmetric layout.
5. **Feature spotlight** — alternating image-left / image-right rows (3 rows), each with eyebrow, headline, bullets with check icons, mock UI screenshot.
6. **How it works** — 3 steps with numbered badges, connecting line, screenshot per step.
7. **Stats strip** — animated counters (e.g., "10M+ requests", "99.99% uptime", "4.9/5 rating", "120 countries").
8. **Testimonials** — 3-column grid of quote cards with avatar, name, role, company logo. One "featured" testimonial larger.
9. **Pricing** — monthly/annual toggle (annual shows "Save 20%" badge), 3 tiers (Starter / Pro highlighted with "Most popular" ring / Enterprise), feature checklist per tier, CTA per tier.
10. **FAQ** — Accordion with 6+ questions.
11. **Final CTA banner** — gradient background, big headline, email input + "Get started" button.
12. **Footer** — 4 link columns + social icons + small print.

Other pages (lighter, share Navbar/Footer):
- /pricing — same pricing section + comparison table (10+ feature rows × 3 plans with check/dash).
- /blog — grid of 9+ article cards (cover + category badge + title + author + date + read time). /blog/:slug — typeset article with prose body + author card + related posts.
- /docs — 2-column layout (sidebar nav + content), 4-5 sample docs pages.
- /login, /signup — centered card forms with social auth buttons (Google, GitHub).

Seed: 6 features, 3 pricing tiers with 8+ items each, 6 testimonials, 8 FAQs, 9 blog posts, 8 brand logos.`,
  },
  {
    id: "portfolio",
    emoji: "🎨",
    name: "Portfolio",
    tagline: "Personal showcase site",
    gradient: "from-zinc-700 to-zinc-900",
    defaultName: "My Portfolio",
    defaultDescription: "Personal portfolio site showcasing projects, work history, skills and contact form.",
    starterPrompt: `Build a COMPLETE, fully working DESKTOP-FIRST personal portfolio website. Bold editorial design — should feel like a designer/dev's personal brand, not a template. Requirements:
- react-router-dom routes: /, /projects, /project/:id, /about, /writing, /writing/:slug, /contact.
- Custom design system in index.css + tailwind.config.ts (HSL tokens, opinionated personality — pick a strong direction: brutalist editorial OR dark premium OR warm earthy serif). Theme toggle.
- framer-motion for hero text reveal, project hover lifts, page transitions, scroll-triggered reveals, magnetic cursor on CTAs.
- shadcn/ui + lucide-react + tailwind only.
- Every nav link, project card, filter, contact form (with validation + toast on submit), theme toggle MUST work.

📁 **MODULAR FILE RULE (STRICT):**
- No file > 300 lines.
- \`src/components/portfolio/\`: SiteNav, HeroIntro, MarqueeRoles, FeaturedProjects, ProjectCard, SkillsCloud, ExperienceTimeline, TestimonialsRow, ContactForm, SiteFooter.
- \`src/pages/Home.tsx\` < 100 lines, just composes.
- \`src/data/{projects,experience,skills,writing,testimonials}.ts\`.

Pages:
1. **/** — SiteNav (logo monogram, links: Work, About, Writing, Contact, theme toggle); HeroIntro (huge name, role line with rotating words via framer-motion, short bio, "View work" + "Get in touch" CTAs, scroll cue); MarqueeRoles (infinite scroll: "Designer • Developer • Writer • Speaker"); FeaturedProjects (3-4 large project cards with cover image, title, year, role, tech stack chips, hover reveal CTA); SkillsCloud (categorized chips); ExperienceTimeline (vertical timeline with company logo, role, dates, 1-line summary); TestimonialsRow (3 quotes); ContactForm + SiteFooter.
2. **/projects** — filter chips by category (All, Web, Mobile, Branding, Writing), masonry/asymmetric grid of 12+ projects.
3. **/project/:id** — hero (cover + title + meta), problem/process/outcome sections, full image gallery (lightbox on click), tech stack list, "Next project" link at bottom.
4. **/about** — large portrait, long-form bio, values/principles list, downloadable resume button, current focus card, photos of workspace.
5. **/writing** — list of articles (cover thumb + title + excerpt + read time + tags). /writing/:slug — typeset article with prose, code blocks, pull quotes.
6. **/contact** — form (name, email, subject, message) with react-hook-form + zod validation, social links column (GitHub, LinkedIn, Twitter, Email), availability badge.

Seed: 12 projects (mix categories, each with 4-6 gallery images via picsum), 5 experience entries, 6 testimonials, 6 articles, 30+ skills.`,
  },
  {
    id: "ai-chat",
    emoji: "🤖",
    name: "AI Chat",
    tagline: "ChatGPT-style assistant UI",
    gradient: "from-emerald-500 to-cyan-500",
    defaultName: "My AI Chat",
    defaultDescription: "ChatGPT-style AI chat assistant with conversation history, streaming UI and prompt library.",
    starterPrompt: `Build a COMPLETE, fully working ChatGPT-style AI chat assistant. Desktop-first with sidebar + main chat panel; collapses to mobile drawer. Requirements:
- react-router-dom routes: /chat (default), /chat/:conversationId, /library, /settings.
- Custom design system in index.css (HSL tokens — dark mode primary, refined neutrals, subtle brand accent). Theme toggle in sidebar footer.
- shadcn Sidebar (collapsible="icon") wrapping a SidebarProvider + main column. Use shadcn ScrollArea for message list.
- framer-motion: message bubble entrance (fade + slide-up), typing indicator (3 bouncing dots), sidebar item hover, modal slides.
- shadcn/ui + lucide-react + tailwind only. Use react-markdown for assistant messages so code blocks + lists render properly. Wrap code in shadcn-styled \`pre\` with copy button.
- Every button MUST work: new chat, select conversation, send message (simulate streaming response by appending tokens via setInterval), regenerate, edit prompt, copy code block, delete conversation, theme toggle, model picker, pin conversation.

📁 **MODULAR FILE RULE (STRICT):**
- No file > 300 lines.
- \`src/components/chat/\`: ChatSidebar, ConversationListItem, NewChatButton, ModelPicker, MessageList, MessageBubble, AssistantMessage, UserMessage, MessageActions, CodeBlock, TypingIndicator, ChatInput, AttachmentRow, PromptSuggestionGrid, EmptyChatState, SettingsDialog, PromptLibraryGrid, PromptCard.
- \`src/pages/Chat.tsx\` < 120 lines (just layout + routing).
- \`src/store/chatStore.ts\` (zustand) — conversations, currentId, addMessage, simulateStream, deleteConversation, pinConversation. Persist to localStorage.
- \`src/data/{prompts,models}.ts\`.

Layout & screens:
1. **ChatSidebar (left, w-72 expanded / w-14 collapsed)** — top: app logo + "New chat" button (+ icon, gradient bg). Search input. Sections: "Pinned" (with pin icon), "Today", "Previous 7 days", "Older". Each item: title (truncate), pin/menu (Rename, Pin, Delete) on hover. Footer: theme toggle, model picker dropdown ("GPT-4o", "Claude Sonnet", "Gemini Flash" — 4 models), settings icon, user avatar with dropdown.
2. **/chat (empty)** — centered EmptyChatState: large gradient logo, greeting "How can I help today?", PromptSuggestionGrid (4 cards: "Brainstorm", "Summarize", "Code review", "Translate" — clicking fills the input). ChatInput sticky at bottom.
3. **/chat/:id** — MessageList scrollable, alternating UserMessage (right-aligned bubble, plain text) and AssistantMessage (left-aligned, markdown rendered, code blocks with syntax-style background + Copy button). Each message has MessageActions on hover (Copy, Regenerate for assistant, Edit for user, Thumbs up/down). TypingIndicator shows while streaming. Auto-scroll to bottom on new message.
4. **ChatInput** — auto-grow textarea, attachment + image icons (open mock attachment row showing pill of file name with × to remove), model badge on left, send button on right (disabled when empty, gradient when ready). Enter sends, Shift+Enter newline. Show character count if > 1000.
5. **/library** — PromptLibraryGrid: 12+ PromptCards (title, description, category tag, "Use prompt" button → starts new chat with that prompt prefilled).
6. **/settings** — Tabs (General / Personalization / Data). General: theme, language, default model. Personalization: custom system prompt textarea, name, role. Data: export conversations JSON, clear all.

Streaming simulation: when user sends, push user msg → push empty assistant msg → setInterval(40ms) appending one word from a realistic seeded response (3-6 sentences, sometimes a code block) → on done, set isStreaming=false. Stop button replaces send while streaming.

Seed: 8 sample conversations across time buckets (each with 6+ realistic exchanges including at least one with a markdown code block), 12 library prompts across 4 categories, 4 models.`,
  },
];
