import type { Template } from "./types";

export const adminDashboardTemplate: Template = {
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
- Role-based access: protect /dashboard with a <RequireAdmin> wrapper that does a REAL admin check by querying the public.user_roles table for role='admin' (via the has_role RPC or a direct .from('user_roles') select). NEVER mock isAdmin=true — that is a privilege escalation hole. If Supabase is not yet linked, the wrapper must redirect to /auth and the dashboard must show an empty state "Connect Supabase from the Cloud panel to enable admin access" instead of fake data. Use the get_snippet tool to fetch the canonical RequireAdminGuard, useUserRoleHook, and UserRolesMigration patterns.
- Every button, filter, pagination control, sidebar item, search box MUST be wired up — no dead UI. Sidebar active route is highlighted via NavLink with activeClassName.
- The SidebarProvider wrapper div must use min-h-screen flex w-full so the layout stretches correctly.

📁 **MODULAR FILE RULE (STRICT):**
- NO file may exceed 300 lines (target 150-220).
- Each route screen lives in \`src/pages/dashboard/\` and only composes components (under 120 lines).
- Feature components grouped: \`src/components/dashboard/{stats,users,orders,analytics,settings,layout}/\`. StatCard, DataTable, PageHeader, RequireAdmin all separate files.
- Mock data in \`src/data/{users,orders,revenue,products,notifications}.ts\` — never inline arrays.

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

Seed mock data:
- 50 users (mix of admin/user roles, active/banned, realistic names + avatar URLs)
- 80 orders across all statuses with realistic amounts and dates spanning 90 days
- 30 days of revenue data points for the line chart
- 5 top products with sales counts for the bar chart
- 5 sample notifications

If real data tables are needed, generate SQL with proper RLS policies and the public.user_roles + has_role(user_id, role) pattern (admin/user enum). NEVER store roles on the profiles table — that creates privilege escalation risk. Otherwise use the mock data and persist user edits to localStorage so the dashboard feels real.`,
};
