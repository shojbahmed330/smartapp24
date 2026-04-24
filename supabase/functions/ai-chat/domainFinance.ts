// Finance cluster profiles: fintech, banking, crypto, insurance, accounting, loan.
// Extracted from designContext.ts. Pure data — no logic.

import type { DomainProfile } from "./domainTypes.ts";

export const FINANCE_PROFILES = {
  fintech: {
    name: "Mobile Wallet / Fintech",
    referenceApps: "bKash, Nagad, Rocket, GPay, Cash App, Revolut",
    palette: "Brand primary: vibrant pink #E2136E (bKash) OR deep green #1B8A4C (Nagad) OR electric blue #0066FF. Dark surface #0F1923. Light surface #F5F7FA. Amounts always font-mono.",
    heroPattern: "Full-width gradient card (primary→darker): large font-mono balance (text-4xl font-bold text-white), small uppercase label above it, 4 quick-action circles below (Send, Receive, Pay, Scan). Show account number masked: ••••1234.",
    cardPattern: "Transaction row: left colored circle icon (green ArrowDownLeft for credit, red ArrowUpRight for debit) | center: merchant name font-medium + timestamp text-xs text-gray-400 | right: font-mono amount colored green/red + status badge.",
    mockData: "Names: Rahim Uddin, Fatema Begum, Karim Mia, Sumaiya Islam, Arif Hossain. Amounts: ৳250.00, ৳1,500.00, ৳12,750.50, ৳85.00. Merchants: Shohoz, Daraz, Pathao Food, DESCO Bill, Grameenphone. Balance: ৳8,450.75. 10+ transactions mixing credits/debits.",
    icons: "Send, ArrowDownLeft, ArrowUpRight, QrCode, CreditCard, History, Wallet, ShieldCheck, Landmark",
  },

  banking: {
    name: "Banking App",
    referenceApps: "Dutch-Bangla Bank, BRAC Bank, Standard Chartered, Chase, Monzo",
    palette: "Navy blue #1E3A5F or dark green #1B4332 as primary. White cards on #F0F4F8 background. Gold #D4AF37 accent for premium feel. All numbers font-mono.",
    heroPattern: "Account summary card: bank logo top-left, masked account number, available balance large font-mono, 'Total Balance' label. Mini chart showing balance trend (colored bars). Quick actions: Transfer, Pay Bill, Statement, More.",
    cardPattern: "Account row: bank icon | account type (Savings/Current) | account number ••••5678 | balance font-mono font-bold. Transaction: debit/credit icon | description + reference | date | amount colored.",
    mockData: "Accounts: Savings Account ৳45,230.00, Current Account ৳12,800.50. Transactions: Salary Credit +৳35,000, ATM Withdrawal -৳5,000, Utility Bill -৳1,200. Bank: Dutch-Bangla Bank Ltd.",
    icons: "Landmark, CreditCard, ArrowLeftRight, FileText, Shield, PiggyBank, TrendingUp, Lock",
  },

  crypto: {
    name: "Crypto / Web3 Wallet",
    referenceApps: "Coinbase, Binance, MetaMask, Trust Wallet, Kraken",
    palette: "Dark theme mandatory: #0A0E1A background, #141926 card surface. Primary: Bitcoin gold #F7931A OR Ethereum blue #627EEA OR neon green #00FF88. Text: white primary, #8892A4 muted.",
    heroPattern: "Portfolio total in large font-mono (e.g. $12,450.32), 24h change badge (green +5.2% or red -2.1%). Sparkline mini chart in primary color. Asset list: coin icon + name + symbol | holdings amount | USD value | 24h % change.",
    cardPattern: "Coin row: colored coin avatar | coin name + symbol (BTC, ETH) | holdings font-mono | current price | 24h change badge green/red. Trade buttons: Buy (green) + Sell (red) side by side.",
    mockData: "Portfolio: Bitcoin 0.0234 BTC ($1,240), Ethereum 1.45 ETH ($2,890), BNB 3.2 BNB ($980). Total: $12,450.32. 24h: +5.2%. Transactions: Bought 0.01 BTC, Sold 0.5 ETH.",
    icons: "TrendingUp, TrendingDown, ArrowLeftRight, Wallet, Shield, Zap, BarChart2, RefreshCw",
  },

  insurance: {
    name: "Insurance App",
    referenceApps: "MetLife BD, Delta Life, Jibon Bima, PolicyBazaar",
    palette: "Trustworthy deep blue #1E40AF or teal #0D9488. White cards, light blue #EFF6FF background. Green #16A34A for active policies. Orange #EA580C for renewal alerts.",
    heroPattern: "Policy summary card: policy name + number | coverage amount font-mono | premium due date | status badge (Active/Renewal Due). Claim status tracker with steps.",
    cardPattern: "Policy card: shield icon colored | policy type | sum insured font-mono | next premium date | 'Pay Now' button. Claim row: claim ID | description | amount | status (Pending/Approved/Paid).",
    mockData: "Policies: Life Insurance ৳5,00,000 coverage, Health Insurance ৳1,00,000. Premium: ৳2,400/year. Claims: Hospitalization claim ৳15,000 (Approved), Accident claim ৳8,000 (Pending).",
    icons: "Shield, ShieldCheck, FileText, Heart, Home, Car, Umbrella, CheckCircle",
  },

  accounting: {
    name: "Accounting / Finance Tracker",
    referenceApps: "Wave, QuickBooks, Tally, Money Manager",
    palette: "Professional slate #1E293B or dark navy. Primary accent: indigo #4F46E5. Green #16A34A for income, Red #DC2626 for expense. White cards on #F8FAFC.",
    heroPattern: "Summary row: Total Income (green, large font-mono) | Total Expense (red) | Net Balance (primary colored). Donut chart or bar chart showing category breakdown.",
    cardPattern: "Transaction: category icon colored circle | description + category | date | amount (green income / red expense font-mono). Category summary: icon | name | amount | % of total with thin progress bar.",
    mockData: "Income: Salary ৳35,000, Freelance ৳12,000. Expenses: Rent ৳8,000, Food ৳4,500, Transport ৳1,200, Utilities ৳2,300. Net: +৳31,000 this month. 15+ transaction entries.",
    icons: "TrendingUp, TrendingDown, PieChart, BarChart2, DollarSign, Receipt, ArrowUpDown, Tag",
  },

  loan: {
    name: "Loan / EMI App",
    referenceApps: "bKash Loan, Nagad Rin, Kreditbee, MoneyTap",
    palette: "Deep blue #1E3A5F or green #15803D as primary. White cards. Orange #EA580C for urgent/overdue. Progress bars in primary color for repayment.",
    heroPattern: "Loan summary: outstanding amount font-mono large, progress bar (paid X of Y), next EMI date + amount, 'Pay EMI' CTA button. Credit score circle with number (650-850 range).",
    cardPattern: "Loan card: loan type | disbursed amount font-mono | EMI ৳X/month | remaining X months | progress bar. EMI history row: month | amount font-mono | date | Paid/Pending badge.",
    mockData: "Loan: Personal Loan ৳50,000 @ 12% p.a., EMI ৳4,200/month, 8 months remaining. Credit score: 720. Paid: 4 EMIs (৳16,800). Next due: Jan 5, 2025.",
    icons: "Landmark, TrendingUp, Calendar, CheckCircle, AlertCircle, CreditCard, PiggyBank, Target",
  },
} satisfies Record<string, DomainProfile>;
