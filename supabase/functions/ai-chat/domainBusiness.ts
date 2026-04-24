// Business & Professional cluster: crm, project_management, hr_payroll, inventory, pos.

import type { DomainProfile } from "./domainTypes.ts";

export const BUSINESS_PROFILES = {
  crm: {
    name: "CRM / Sales App",
    referenceApps: "Salesforce Mobile, HubSpot, Pipedrive, Zoho CRM",
    palette: "Professional: dark navy #0F2044 or slate #1E293B. Primary: blue #2563EB or purple #7C3AED. Pipeline stages: colored badges (New=blue, Contacted=yellow, Proposal=orange, Won=green, Lost=red).",
    heroPattern: "Sales pipeline: horizontal stage cards with deal count + value. Today's tasks count. Revenue this month font-mono. Activity feed: calls, emails, meetings.",
    cardPattern: "Lead card: initials avatar | company name font-semibold | deal value font-mono | stage badge colored | next action + date. Activity row: icon (Phone/Mail/Meeting) | description | time | contact name.",
    mockData: "Deals: Acme Corp ৳45,000 (Proposal), TechBD ৳12,000 (Contacted), StartupX ৳8,500 (Won). Pipeline total: ৳2.4L. Today: 3 calls, 5 emails scheduled.",
    icons: "Users, TrendingUp, Phone, Mail, Calendar, Target, BarChart2, CheckCircle",
  },

  project_management: {
    name: "Project Management App",
    referenceApps: "Trello, Asana, Monday.com, Linear, Jira",
    palette: "Clean modern: dark #0F172A or white. Primary: indigo #4F46E5 or teal #0D9488. Kanban columns: different subtle backgrounds. Priority: red/orange/blue. Done: green.",
    heroPattern: "Kanban board: columns (To Do | In Progress | Review | Done) with task cards. Sprint progress bar. My Tasks count + due today alert. Team activity feed.",
    cardPattern: "Task card (Kanban): title font-semibold | assignee avatar | priority dot | due date | label tags. Sprint stat: completed X/Y tasks | burndown trend arrow. Member row: avatar + name | tasks assigned | completion %.",
    mockData: "Project: ForgeAI v2. Sprint 3: 12 tasks (6 Done, 3 In Progress, 3 To Do). Tasks: 'Fix semantic guard', 'Design system', 'API integration'. Team: 4 members.",
    icons: "Layout, CheckSquare, Users, Calendar, Flag, Tag, TrendingUp, Plus",
  },

  hr_payroll: {
    name: "HR & Payroll App",
    referenceApps: "BambooHR, Workday, ZenHR, Zoho People",
    palette: "Professional corporate: navy #1E3A5F or charcoal #374151. Primary accent: blue #2563EB. Green for salary paid, orange for pending, red for absent.",
    heroPattern: "Employee self-service: My payslip this month font-mono. Leave balance (Earned/Sick/Casual days). Attendance: clock-in/out button + today's status. Company announcements.",
    cardPattern: "Employee row: avatar | name + designation | department | attendance status (Present/Leave/Absent colored). Payslip: gross salary breakdown table, deductions, net pay font-mono bold.",
    mockData: "Employee: Rahim Uddin, Senior Developer, IT Dept. Salary: ৳45,000 gross, ৳38,500 net. Leave balance: 12 earned, 5 sick. This month attendance: 22/23 days.",
    icons: "Users, CreditCard, Calendar, Clock, FileText, TrendingUp, Building, CheckCircle",
  },

  inventory: {
    name: "Inventory Management App",
    referenceApps: "Zoho Inventory, inFlow, Sortly, Shopify POS",
    palette: "Warehouse utilitarian: dark slate #1E293B or white. Primary: blue #2563EB. Stock alerts: red (Out of Stock), orange (Low Stock), green (In Stock). Barcodes: monospace.",
    heroPattern: "Dashboard: Total SKUs count, Total Value font-mono, Low Stock alerts count (red badge). Recent movements: IN/OUT list. Stock value trend chart.",
    cardPattern: "Product row: barcode/SKU | product name | category | stock quantity font-mono | unit | status badge (In Stock/Low/Out). Movement log: IN/OUT arrow colored | product | quantity | date | supplier/customer.",
    mockData: "Products: Laptop (SKU: LP001, 45 units, In Stock), Monitor (SKU: MN002, 8 units, Low Stock), Keyboard (SKU: KB003, 0 units, Out of Stock). Total value: ৳8,45,000.",
    icons: "Package, BarChart2, AlertCircle, ArrowDown, ArrowUp, Search, QrCode, Truck",
  },

  pos: {
    name: "Point of Sale (POS) App",
    referenceApps: "Square POS, Shopify POS, Toast, LightSpeed",
    palette: "Clean and fast: dark #1A1A2E or clean white. Primary: green #16A34A (money/success). Large touch targets everywhere (cashier is busy). Total amount: huge font-mono.",
    heroPattern: "Product grid: large colored tiles with product name + price. Running order list right side. Total font-mono massive + 'Charge' button. Category filter tabs top.",
    cardPattern: "Product tile: large (min h-20) colored bg | product name font-bold | price font-mono. Cart item: name + qty +/- buttons | line total font-mono. Payment: Cash/Card/bKash method selector.",
    mockData: "Menu: Chicken Biryani ৳220, Beef Burger ৳180, Tea ৳20, Water ৳15. Current order: 2x Biryani + 1x Burger = ৳620. Cash tendered: ৳700. Change: ৳80.",
    icons: "ShoppingCart, CreditCard, Smartphone, Printer, Package, Plus, Minus, CheckCircle",
  },
} satisfies Record<string, DomainProfile>;
