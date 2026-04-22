// designContext.ts — v3 (50+ domains)
// Detects the user's app domain from their prompt and injects
// professional, domain-specific design guidance into the AI system prompt.
// Zero runtime cost — pure string matching + template injection.

type Domain =
  // Finance
  | "fintech" | "banking" | "crypto" | "insurance" | "accounting" | "loan"
  // Food & Lifestyle
  | "food_delivery" | "recipe" | "grocery" | "diet_nutrition"
  // Shopping
  | "ecommerce" | "fashion" | "auction" | "rental"
  // Social & Communication
  | "social_media" | "messaging" | "dating" | "community_forum"
  // Health & Wellness
  | "telemedicine" | "fitness" | "mental_health" | "pharmacy" | "period_tracker"
  // Transport & Travel
  | "ride_hailing" | "travel_booking" | "hotel" | "flight"
  // Productivity & Tools
  | "todo_task" | "notes" | "calendar" | "habit_tracker" | "time_tracker" | "file_manager"
  // Entertainment
  | "music_streaming" | "video_streaming" | "podcast" | "ebook_reader" | "sports_live"
  // Gaming
  | "casual_game" | "quiz_trivia" | "word_game" | "strategy_game"
  // Education
  | "elearning" | "language_learning" | "kids_education" | "coding_learn"
  // Business & Professional
  | "crm" | "project_management" | "hr_payroll" | "inventory" | "pos"
  // News & Content
  | "news" | "blog_reader" | "job_board"
  // Smart Home & IoT
  | "smart_home" | "weather"
  // Utility
  | "qr_scanner" | "document_scanner" | "calculator_tool" | "unit_converter"
  // Generic fallback
  | "generic";

interface DomainProfile {
  name: string;
  referenceApps: string;
  palette: string;
  heroPattern: string;
  cardPattern: string;
  mockData: string;
  icons: string;
}

// ── Detector ─────────────────────────────────────────────────────

export function detectDomain(msg: string): Domain {
  const m = msg.toLowerCase();

  // Finance cluster
  if (/bkash|nagad|rocket|wallet|mobile.?bank|send money|mobile banking|পেমেন্ট|টাকা পাঠ/.test(m)) return "fintech";
  if (/bank(ing)?|account|ledger|savings|deposit|withdraw|atm|ব্যাংক/.test(m)) return "banking";
  if (/crypto|bitcoin|ethereum|nft|blockchain|coin|token|defi|web3/.test(m)) return "crypto";
  if (/insurance|policy|claim|premium|coverage|বীমা/.test(m)) return "insurance";
  if (/accounting|invoice|expense|budget|bookkeep|profit.loss|হিসাব/.test(m)) return "accounting";
  if (/loan|emi|borrow|lend|interest|mortgage|ঋণ/.test(m)) return "loan";

  // Food cluster
  if (/food.?delivery|restaurant|order.?food|pathao.?food|meal.?deliver|খাবার.?ডেলিভারি/.test(m)) return "food_delivery";
  if (/recipe|cook|ingredient|dish|cuisine|chef|রান্না|রেসিপি/.test(m)) return "recipe";
  if >/grocery|supermarket|kirana|daily.?need|vegetable.?shop|বাজার/.test(m)) return "grocery";
  if (/diet|nutrition|calorie|macro|meal.?plan|healthy.?eat/.test(m)) return "diet_nutrition";

  // Shopping cluster
  if (/shop|store|product|cart|checkout|ecommerce|marketplace|daraz|কেনাকাটা/.test(m)) return "ecommerce";
  if (/fashion|cloth|outfit|wardrobe|dress|style|apparel|পোশাক/.test(m)) return "fashion";
  if (/auction|bid|bidding|listing|sell.?used|secondhand/.test(m)) return "auction";
  if (/rent|rental|hire|lease|property.?rent|বাড়ি.?ভাড়া/.test(m)) return "rental";

  // Social cluster
  if (/social.?media|instagram|twitter|post|feed|follow|like|story|reel/.test(m)) return "social_media";
  if (/chat|message|messenger|whatsapp|telegram|inbox|conversation|কথা/.test(m)) return "messaging";
  if (/dating|match|swipe|tinder|partner|relationship/.test(m)) return "dating";
  if (/forum|community|reddit|thread|discussion|group|আলোচনা/.test(m)) return "community_forum";

  // Health cluster
  if (/doctor|hospital|appointment|telemedicine|teleconsult|physician|ডাক্তার/.test(m)) return "telemedicine";
  if (/fitness|workout|gym|exercise|training|স্বাস্থ্য|ব্যায়াম/.test(m)) return "fitness";
  if (/mental.?health|meditation|mindfulness|therapy|anxiety|depression|stress/.test(m)) return "mental_health";
  if (/pharmacy|medicine|drug|prescription|pill|ওষুধ/.test(m)) return "pharmacy";
  if (/period|menstrual|cycle.?track|ovulation|pregnancy.?track/.test(m)) return "period_tracker";

  // Transport cluster
  if (/ride|uber|pathao|driver|pick.?up|drop.?off|রাইড/.test(m)) return "ride_hailing";
  if (/travel|trip|tour|vacation|holiday|tourist|ভ্রমণ/.test(m)) return "travel_booking";
  if (/hotel|resort|accommodation|book.?room|হোটেল/.test(m)) return "hotel";
  if (/flight|airline|ticket|boarding|airport|বিমান/.test(m)) return "flight";

  // Productivity cluster
  if (/todo|task|checklist|to.?do|reminder|কাজের.?তালিকা/.test(m)) return "todo_task";
  if (/note|notebook|journal|diary|jot|নোট/.test(m)) return "notes";
  if (/calendar|schedule|event|appointment.?book|তারিখ/.test(m)) return "calendar";
  if (/habit|streak|daily.?goal|routine|track.?habit/.test(m)) return "habit_tracker";
  if (/time.?track|timesheet|pomodoro|work.?hour|log.?time/.test(m)) return "time_tracker";
  if (/file|folder|document.?manage|storage|cloud.?file/.test(m)) return "file_manager";

  // Entertainment cluster
  if (/music|song|playlist|spotify|stream.?music|গান/.test(m)) return "music_streaming";
  if (/video|movie|series|watch|stream|netflix|youtube|সিনেমা/.test(m)) return "video_streaming";
  if (/podcast|episode|listen|audio.?show/.test(m)) return "podcast";
  if (/ebook|read.?book|library|novel|e.?reader|বই/.test(m)) return "ebook_reader";
  if (/sport|cricket|football|live.?score|match|খেলা.?দেখ/.test(m)) return "sports_live";

  // Gaming cluster
  if (/casual.?game|arcade|tap|clicker|idle.?game/.test(m)) return "casual_game";
  if (/quiz|trivia|question|answer|knowledge|কুইজ/.test(m)) return "quiz_trivia";
  if (/word|puzzle|crossword|wordle|spelling/.test(m)) return "word_game";
  if (/strategy|tower.?defense|rts|turn.?based|chess/.test(m)) return "strategy_game";

  // Education cluster
  if (/course|lesson|learn|student|teacher|lms|10.?minute.?school|শিক্ষা/.test(m)) return "elearning";
  if (/language|duolingo|vocab|flashcard|translate|ভাষা/.test(m)) return "language_learning";
  if (/kid|children|child|toddler|preschool|শিশু/.test(m)) return "kids_education";
  if (/coding|programming|code.?learn|developer.?course/.test(m)) return "coding_learn";

  // Business cluster
  if (/crm|customer.?relation|lead|sales.?pipeline|contact.?manage/.test(m)) return "crm";
  if (/project|kanban|sprint|scrum|team.?manage|jira|trello/.test(m)) return "project_management";
  if (/hr|payroll|salary|employee|attendance|leave|staff/.test(m)) return "hr_payroll";
  if (/inventory|stock|warehouse|sku|supply.?chain/.test(m)) return "inventory";
  if (/pos|point.?of.?sale|cashier|retail.?billing|দোকান.?হিসাব/.test(m)) return "pos";

  // News & Content
  if (/news|article|headline|newspaper|প্রথম.?আলো|সংবাদ/.test(m)) return "news";
  if (/blog|read|content|magazine|publication/.test(m)) return "blog_reader";
  if (/job|career|hiring|resume|vacancy|চাকরি/.test(m)) return "job_board";

  // Smart home & utility
  if (/smart.?home|iot|device.?control|automation|switch|bulb/.test(m)) return "smart_home";
  if (/weather|forecast|temperature|rain|আবহাওয়া/.test(m)) return "weather";
  if (/qr|barcode|scan/.test(m)) return "qr_scanner";
  if (/document.?scan|pdf.?scan|ocr|স্ক্যান/.test(m)) return "document_scanner";
  if (/calculator|calc|math.?tool|গণনা/.test(m)) return "calculator_tool";
  if (/convert|unit|currency.?convert|measurement/.test(m)) return "unit_converter";

  return "generic";
}

// ── Domain Profiles ───────────────────────────────────────────────

const PROFILES: Record<Domain, DomainProfile> = {

  // ── FINANCE ────────────────────────────────────────────────────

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

  // ── FOOD ───────────────────────────────────────────────────────

  food_delivery: {
    name: "Food Delivery App",
    referenceApps: "Pathao Food, Shohoz Food, Foodpanda, Uber Eats, Zomato",
    palette: "Warm appetizing: orange #FF6B35 or red #E63946 primary. Cream #FFF8F0 background. White cards. Yellow #FCD34D for ratings. Dark #1A1A1A for text.",
    heroPattern: "Search bar top (rounded-2xl). Category pills horizontal scroll (Burger, Pizza, Biryani, Drinks, Snacks). 'Near You' restaurant grid. Promotional banner card with discount text.",
    cardPattern: "Restaurant card: colored food-photo placeholder | name font-semibold | rating ★4.3 + delivery time 25 min + delivery fee. Menu item: name + short description | price font-mono | + button.",
    mockData: "Restaurants: Kacchi Bhai ★4.8, Star Kabab ★4.5, Pizza Hut BD ★4.3, KFC ★4.4. Items: Beef Kacchi ৳320, Chicken Burger ৳180, Mutton Tehari ৳250. Delivery: 20-45 min.",
    icons: "Search, Star, Clock, MapPin, ShoppingCart, Heart, ChefHat, Utensils, Bike",
  },

  recipe: {
    name: "Recipe / Cooking App",
    referenceApps: "Tasty, Yummly, Cookpad, BBC Good Food",
    palette: "Warm and appetizing: deep orange #C2410C or forest green #15803D. Warm white #FFFBF7. Soft yellow #FEF3C7 for highlights. Food photography-style warm tones.",
    heroPattern: "'What to Cook Today?' hero with featured recipe card (large colored food placeholder, recipe name, cook time, difficulty badge). Category pills: Breakfast, Lunch, Dinner, Snack, Dessert.",
    cardPattern: "Recipe card: colored placeholder image (food-relevant gradient) | recipe name font-semibold | cook time + servings + difficulty (Easy/Medium) | heart button. Ingredient row: amount font-mono | ingredient name | checkbox.",
    mockData: "Recipes: Chicken Biryani (45 min, Medium), Beef Curry (60 min, Hard), Panta Bhat (10 min, Easy), Mishti Doi (20 min, Easy). Ingredients with realistic quantities.",
    icons: "ChefHat, Clock, Users, Heart, Bookmark, Star, Flame, Utensils",
  },

  grocery: {
    name: "Grocery / Supermarket App",
    referenceApps: "Chaldal, Shajgoj, BigBasket, Blinkit",
    palette: "Fresh green #16A34A primary. White #FFFFFF background. Light green #F0FDF4 for sections. Orange #EA580C for sale/offers. Clean and fresh feel.",
    heroPattern: "Search bar top. Category grid with colored icons (Vegetables 🥦, Fruits 🍎, Dairy, Meat, Bakery, Beverages). 'Today's Deals' horizontal scroll with discount cards.",
    cardPattern: "Product card: colored placeholder div | product name | weight/quantity (500g, 1kg) | original price struck through + sale price font-mono | 'Add' button with +/- counter. Cart summary sticky bottom.",
    mockData: "Products: Tomato ৳40/kg, Chicken ৳180/kg, Milk (1L) ৳75, Bread ৳45, Egg (12pcs) ৳130. Categories with 8-10 products each. Cart: 5-6 items, total ৳850.",
    icons: "ShoppingCart, Search, Tag, Package, Truck, Clock, Leaf, Apple",
  },

  diet_nutrition: {
    name: "Diet & Nutrition Tracker",
    referenceApps: "MyFitnessPal, Cronometer, Lose It!, Noom",
    palette: "Fresh and healthy: emerald #059669 primary. White cards on #F0FDF4. Calorie ring in gradient (green→yellow→red based on intake). Macro bars: carbs blue, protein red, fat yellow.",
    heroPattern: "Calorie ring: large circle showing X/Y kcal eaten, remaining kcal center. Macro breakdown: 3 mini bars (Carbs Xg, Protein Xg, Fat Xg). Water intake tracker: droplets filled/empty.",
    cardPattern: "Meal section: Breakfast/Lunch/Dinner/Snacks headers with + button. Food log row: food name | serving size | calories font-mono | macros (C/P/F small text) | delete button.",
    mockData: "Goal: 2000 kcal. Eaten: 1,450 kcal. Meals: Breakfast (Oatmeal 350 kcal), Lunch (Rice + Curry 620 kcal), Snack (Banana 89 kcal). Water: 1.2L of 2.5L goal.",
    icons: "Flame, Droplets, Apple, Activity, TrendingUp, Target, Scale, Leaf",
  },

  // ── SHOPPING ───────────────────────────────────────────────────

  ecommerce: {
    name: "E-Commerce / Shopping",
    referenceApps: "Daraz, Amazon, Chaldal, Shopify apps",
    palette: "Royal blue #2563EB or vibrant orange #EA580C primary. White background. Light gray #F3F4F6 for sections. Red #EF4444 for sale badges. Green for 'In Stock'.",
    heroPattern: "Banner carousel (colored divs with offer text). Category grid 2x3 (Fashion, Electronics, Home, Beauty, Sports, Books). 'Flash Sale' countdown timer. Featured products horizontal scroll.",
    cardPattern: "Product card: colored placeholder image | product name line-clamp-2 | original price struck-through + sale price font-mono bold + discount % badge. Add to Cart button. Rating stars + review count.",
    mockData: "Products: Smart Watch ৳2,500 (৳4,000), Casual T-Shirt ৳450, Headphones ৳1,800 (৳2,500), Running Shoes ৳2,800. Flash sale: 40% off. 10+ products.",
    icons: "ShoppingCart, Heart, Search, Star, Package, Truck, Tag, Filter, ChevronRight",
  },

  fashion: {
    name: "Fashion / Clothing App",
    referenceApps: "Shajgoj, ASOS, Zara, H&M, Myntra",
    palette: "Elegant and modern: deep black #0A0A0A or rose gold #B76E79 primary. Cream #FAF7F5 background. Accent: blush pink or champagne gold. Minimal, editorial feel.",
    heroPattern: "Full-bleed category hero (colored placeholder). Gender selector: Women / Men / Kids tabs. 'New Arrivals' horizontal scroll with styled cards. Filter chips: Size, Color, Price, Brand.",
    cardPattern: "Product card: tall colored placeholder (portrait ratio) | brand name text-xs text-gray-500 | product name | price font-mono | heart button top-right. Product detail: size selector pills, color dots, Add to Bag CTA.",
    mockData: "Items: Silk Kurti ৳1,200, Denim Jacket ৳2,800, Chiffon Saree ৳3,500, Polo T-Shirt ৳650. Sizes: S, M, L, XL. Colors: Red, Blue, Black, White.",
    icons: "Heart, Search, ShoppingBag, Tag, SlidersHorizontal, Star, Share2, Ruler",
  },

  auction: {
    name: "Auction / Bidding App",
    referenceApps: "eBay, OLX, Bikroy, BdBid",
    palette: "Bold orange #EA580C or deep red #B91C1C for urgency. Dark #111827 surface. Gold #D97706 for winning/highest bids. Countdown timer in red when < 1 hour.",
    heroPattern: "Active auction countdown: large timer (HH:MM:SS in font-mono red). Current bid amount font-mono large + bidder count. 'Place Bid' CTA prominent. Live bid activity feed.",
    cardPattern: "Listing card: colored image placeholder | item name | current bid font-mono | time remaining countdown | bid count | 'Bid Now' button. My Bids row: item | my bid | status (Winning/Outbid/Won).",
    mockData: "Items: iPhone 14 (Current ৳45,000, 23 bids, 2h 15m left), Vintage Watch (৳8,500, 7 bids, 45m left). My bid: Laptop ৳35,000 (Winning).",
    icons: "Gavel, Clock, TrendingUp, Users, Bell, Star, Package, AlertCircle",
  },

  rental: {
    name: "Rental / Property App",
    referenceApps: "Bproperty, Bikroy Property, Airbnb, Roomster",
    palette: "Professional teal #0D9488 or navy #1E3A5F. White cards on #F8FAFC. Badge colors: Available green, Rented red, Featured gold.",
    heroPattern: "Map view (dark colored placeholder with property pin markers). Search with filters: Location, Type, Price Range, Bedrooms. 'Near You' property list below map.",
    cardPattern: "Property card: colored image placeholder | property type (Flat/House/Office) | location | bedrooms/bathrooms icons | rent/month font-mono bold | Available/Rented badge.",
    mockData: "Properties: 3BHK Flat Dhanmondi ৳25,000/mo, 2BHK Gulshan ৳35,000/mo, Office Space Motijheel ৳45,000/mo. Contact: Owner, Agent. 8-10 listings.",
    icons: "Home, MapPin, BedDouble, Bath, Square, Phone, Heart, SlidersHorizontal",
  },

  // ── SOCIAL ─────────────────────────────────────────────────────

  social_media: {
    name: "Social Media App",
    referenceApps: "Instagram, Facebook, Twitter/X, TikTok, BeReal",
    palette: "Clean white #FFFFFF or deep dark #0F0F0F. Gradient accent (purple→pink #A855F7→#EC4899) for interactive elements. Stories ring: gradient border. Like: red #EF4444 when active.",
    heroPattern: "Stories row: circular avatars with gradient ring, 'Your Story' first with + icon. Post feed below. Each post: avatar + username + time | content | image placeholder | action bar.",
    cardPattern: "Post: avatar circle with initials | username font-semibold + time text-xs muted | post text | colored image placeholder | Heart (count) + MessageCircle + Share + Bookmark bar. Comment row: avatar | @username text.",
    mockData: "Users: @rahim_bd (1.2K followers), @sumaiya_islam (4.5K), @arif_photos (8.9K). Posts: 6-8 with varied text. Likes: 234, 1.2K, 45. Comments: 12, 89.",
    icons: "Heart, MessageCircle, Share2, Bookmark, User, Bell, Search, Home, Plus",
  },

  messaging: {
    name: "Messaging / Chat App",
    referenceApps: "WhatsApp, Messenger, Telegram, IMO",
    palette: "Clean white for light or #111B21 (WhatsApp dark) for dark. Primary: teal #25D366 (WhatsApp green) or blue #0084FF (Messenger). Sent bubbles: primary color. Received: gray.",
    heroPattern: "Chat list: avatar + name + last message preview (line-clamp-1) + timestamp + unread count badge. Search bar top. Online indicator green dot on avatar.",
    cardPattern: "Chat list item: avatar colored circle with initials | name font-semibold | last message text-xs text-gray-500 | time text-xs | unread count badge. Chat bubble: sent right (primary bg white text) | received left (gray bg).",
    mockData: "Chats: Rahim Uddin (Hey, are you free? • 2m • 3 unread), Fatema (Thanks! • 1h), Family Group (Karim: Ok done • 3h). Messages with realistic conversation.",
    icons: "MessageCircle, Phone, Video, Search, MoreVertical, Mic, Paperclip, Send, Check",
  },

  dating: {
    name: "Dating App",
    referenceApps: "Tinder, Bumble, Hinge, Aisle",
    palette: "Romantic gradient: hot pink #EC4899 → red #EF4444 for primary. Dark #1A0A1A surface. Gold #D97706 for premium/match. Heart icons in red when liked.",
    heroPattern: "Swipeable profile card stack (large colored placeholder, name+age, location, bio snippet). Like (green heart right) and Pass (red X left) buttons. Match animation when both like.",
    cardPattern: "Profile card: large colored placeholder | Name, Age | distance | bio text-sm. Match row: avatar | name | last message preview | time. Interest tags: pill badges.",
    mockData: "Profiles: Sumaiya, 24, Dhaka (2km away), Student. Arif, 27, Chittagong, Engineer. 5-6 potential matches. Conversations in matches list.",
    icons: "Heart, X, Star, MessageCircle, MapPin, User, Flame, Shield",
  },

  community_forum: {
    name: "Community / Forum App",
    referenceApps: "Reddit, Quora, Discord, Stack Overflow",
    palette: "Reddit-style: orange #FF4500 or Discord: indigo #5865F2. Dark #1A1A1B or light #DAE0E6. Upvote: orange arrow. Awards: gold badges.",
    heroPattern: "Feed with post cards. Category/subreddit selector pills top. Sort: Hot / New / Top tabs. Trending topics sidebar as horizontal scroll.",
    cardPattern: "Post card: community icon + r/community text-xs | title font-semibold | preview text line-clamp-2 | upvote ▲ count | comments count | share. Comment: avatar + username + karma badge | comment text | reply/vote.",
    mockData: "Posts: 'Best biryani in Dhaka?' (234 upvotes, 45 comments), 'JavaScript tips' (1.2K upvotes). Communities: r/Bangladesh, r/DhakaFood, r/BDDev. 8-10 posts.",
    icons: "ArrowUp, MessageSquare, Share2, Bookmark, Award, TrendingUp, Search, Bell",
  },

  // ── HEALTH ─────────────────────────────────────────────────────

  telemedicine: {
    name: "Telemedicine / Doctor App",
    referenceApps: "Maya, Praava Health, Telenor Health, Practo",
    palette: "Clinical trust: teal #0D9488 or blue #2563EB. White #FFFFFF cards on #F0F9FF. Green #16A34A for available doctors. Red #DC2626 for urgent.",
    heroPattern: "Symptom checker or 'Find a Doctor' search. Specialty categories: General, Cardiologist, Gynecologist, Dermatologist (horizontal scroll with icons). Featured doctor cards. Upcoming appointment banner.",
    cardPattern: "Doctor card: avatar circle | Dr. Name font-semibold | Specialty text-sm | Rating ★4.8 | Experience 12 years | ৳500/consultation | Available (green) | 'Book Now' button.",
    mockData: "Doctors: Dr. Rahman (Cardiologist, ★4.9, 15yr, ৳800), Dr. Fatema (Gynecologist, ★4.7, 10yr, ৳600), Dr. Karim (General, ★4.5, 8yr, ৳400). Appointment: Tomorrow 3:00 PM.",
    icons: "Stethoscope, Heart, Calendar, Video, Phone, User, Activity, Pill, Clock",
  },

  fitness: {
    name: "Fitness / Workout App",
    referenceApps: "Nike Training, Fitbit, Strava, Strong, 7 Minute Workout",
    palette: "Energetic: electric blue #2563EB or neon green #16A34A on dark #0F172A. Progress bars and rings in bright accent. Calories: orange #EA580C. Completed: green.",
    heroPattern: "Daily summary: Steps ring (6,240/10,000) + Calories burned + Active minutes. 'Today's Workout' card with exercise name + duration. Streak count (🔥 7 days).",
    cardPattern: "Exercise card: exercise name font-semibold | sets × reps or duration | muscle group badge | difficulty (Beginner/Intermediate) | demonstration colored placeholder. Set row: set number | weight + reps | completion checkbox.",
    mockData: "Workouts: Push Day (Chest, Triceps, Shoulders), Pull Day (Back, Biceps). Exercises: Bench Press 3×10, Push-up 3×15. Steps: 6,240. Calories: 450 kcal burned.",
    icons: "Activity, Flame, Dumbbell, Timer, TrendingUp, Target, Zap, Heart",
  },

  mental_health: {
    name: "Mental Health / Meditation App",
    referenceApps: "Headspace, Calm, Wysa, BetterHelp",
    palette: "Calming: deep lavender #7C3AED or soft teal #0D9488. Dark night-sky #0D1117 or soft cream #FAFAF5. Gentle gradients. No harsh contrasts. Soft rounded everything.",
    heroPattern: "Daily check-in: 'How are you feeling?' with mood emoji selector (😔😐😊😄🤩). Breathing exercise animated circle (expand/contract). Quote of the day card.",
    cardPattern: "Meditation session: calming gradient background | title (Morning Calm, Sleep Story) | duration | category badge. Mood log: date | mood emoji | note preview | streak badge.",
    mockData: "Sessions: Morning Meditation 10min, Sleep Story 20min, Anxiety Relief 15min, Focus 12min. Mood streak: 7 days. Today: Feeling Good 😊. 6-8 sessions.",
    icons: "Moon, Sun, Wind, Heart, Volume2, Timer, Smile, Star",
  },

  pharmacy: {
    name: "Online Pharmacy App",
    referenceApps: "Shastho, Praava Pharmacy, 1mg, Netmeds",
    palette: "Medical green #16A34A or blue #2563EB. White clean cards. Red for prescription-only items. Stock: green=In Stock, orange=Low, red=Out of Stock.",
    heroPattern: "Search medicines bar top. Upload Prescription button (camera icon). Category pills: Tablets, Syrups, Vitamins, Devices. 'Need it fast?' same-day delivery banner.",
    cardPattern: "Medicine card: pill icon | medicine name + generic name text-xs | strength (500mg) | manufacturer | price font-mono | stock badge | Add button. Prescription row: uploaded image thumb | doctor name | date | status.",
    mockData: "Medicines: Napa 500mg (৳5/strip), Seclo 20mg (৳8/strip), Vitamin C (৳120), Omeprazole (৳6). Cart: 3 items ৳450. Delivery: Tomorrow 10 AM.",
    icons: "Pill, Search, Camera, Truck, ShieldCheck, AlertCircle, Clock, Package",
  },

  period_tracker: {
    name: "Period / Cycle Tracker",
    referenceApps: "Flo, Clue, Period Tracker, Eve",
    palette: "Soft feminine: rose pink #FB7185 or mauve #C084FC primary. Soft cream #FFF1F2 background. Gradient calendar days. Fertile window: teal. Period: pink/red.",
    heroPattern: "Cycle calendar: month view with colored days (period=pink, fertile=teal, predicted=light pink). Center: 'X days until next period' or 'Day 3 of period'. Symptoms log today.",
    cardPattern: "Log entry: date | symptoms chips (Cramps, Mood, Flow) | notes text-xs. Cycle stats: average cycle 28 days | period length 5 days | last period date. Prediction card with next cycle date.",
    mockData: "Current: Day 3 of period. Cycle length: 28 days. Last period: Dec 15. Next predicted: Jan 12. Symptoms logged: Mild cramps, Mood swings, Heavy flow.",
    icons: "Calendar, Heart, Droplets, TrendingUp, Bell, Activity, Moon, Sun",
  },

  // ── TRANSPORT ──────────────────────────────────────────────────

  ride_hailing: {
    name: "Ride Hailing App",
    referenceApps: "Pathao, Shohoz, Uber, inDrive, Obhai",
    palette: "Bold: green #16A34A (Pathao) or black #000000 (Uber). Dark map #1A2332. White bottom sheet. Yellow #FCD34D for driver markers. ETA in primary color.",
    heroPattern: "Map area (dark #1A2332 div with subtle grid/dot pattern as placeholder). White bottom sheet: 'Where to?' search input. Recent destinations list. Vehicle type selector: Bike, Car, CNG.",
    cardPattern: "Driver card: avatar | name + rating ★4.8 | vehicle (Honda CB150 | Plate: DHA-1234) | ETA 3 min. Ride history row: origin → destination | date | fare font-mono | Completed badge.",
    mockData: "Drivers: Rahim (★4.8, Honda Bike, 3 min away), Karim (★4.6, Toyota Vios, 7 min). Recent: Dhanmondi→Gulshan ৳140, Mirpur→Motijheel ৳220. Rating prompt after ride.",
    icons: "MapPin, Navigation, Car, Bike, Clock, Star, Phone, Shield",
  },

  travel_booking: {
    name: "Travel / Tour Booking",
    referenceApps: "ShareTrip, GoZayaan, MakeMyTrip, Booking.com",
    palette: "Wanderlust blue #0EA5E9 or golden orange #D97706. Dark navy #0F2044 for hero. White cards. Badge: Sale red, Featured gold.",
    heroPattern: "Destination search: From + To + Date + Travelers. 'Explore Bangladesh' section: Cox's Bazar, Sundarbans, Sylhet (colored placeholder cards). Deal of the day banner.",
    cardPattern: "Tour package card: colored destination image placeholder | destination name font-bold | duration (3D/2N) | highlights (3 bullets) | price from ৳X font-mono | Book Now. Itinerary day row: Day 1: title | bullet points.",
    mockData: "Packages: Cox's Bazar 3D/2N ৳4,500, Sylhet Tea Garden 2D/1N ৳3,200, Sundarbans 4D/3N ৳8,000. Travelers: 2 adults. Departure: Dec 25.",
    icons: "MapPin, Plane, Calendar, Users, Camera, Star, Compass, Umbrella",
  },

  hotel: {
    name: "Hotel Booking App",
    referenceApps: "Booking.com, Agoda, OYO, Hotel BD",
    palette: "Luxury: deep navy #0F1B35 or gold-black. Gold #D4AF37 accent for premium properties. White cards on #F5F5F5. Rating stars in amber.",
    heroPattern: "Search: City + Check-in/out dates + Guests. 'Popular in Dhaka' property list. Filter: Price, Rating, Amenities. Map view toggle.",
    cardPattern: "Hotel card: colored placeholder image | hotel name font-semibold | location | ★4.5 rating + review count | amenity icons (WiFi, Pool, AC, Parking) | price/night font-mono | 'Book Now'.",
    mockData: "Hotels: Le Méridien Dhaka ★4.8 ৳8,500/night, Pan Pacific ★4.7 ৳12,000/night, The Westin ★4.6 ৳9,500/night. Check-in: Jan 5. Guests: 2.",
    icons: "Hotel, MapPin, Star, Wifi, Car, Utensils, Calendar, Users",
  },

  flight: {
    name: "Flight Booking App",
    referenceApps: "ShareTrip, Biman BD, GoZayaan, Skyscanner",
    palette: "Sky blue #0EA5E9 or airline-style deep blue #1E3A5F. White cards. Green #16A34A for cheapest. Orange for limited seats.",
    heroPattern: "Search: From (DAC) + To (CGP) swap button + Date + Class. 'Cheapest Days' calendar mini view. One-way / Round-trip toggle. Recent searches.",
    cardPattern: "Flight card: airline logo placeholder | airline name | DAC→CGP | departure + arrival time | duration (45m) | stops (Non-stop) | seats left warning | price font-mono bold | Select button.",
    mockData: "Flights: Biman BD 06:00→06:45 ৳3,200 (Non-stop), US-Bangla 08:30→09:15 ৳2,800, NovoAir 14:00→14:45 ৳3,500. Date: Jan 10. Passengers: 1.",
    icons: "Plane, MapPin, Calendar, Users, Clock, ArrowLeftRight, Star, AlertCircle",
  },

  // ── PRODUCTIVITY ───────────────────────────────────────────────

  todo_task: {
    name: "Todo / Task Manager",
    referenceApps: "Todoist, Microsoft To Do, TickTick, Any.do",
    palette: "Focused: indigo #4F46E5 or teal #0D9488. White cards on #F8FAFC. Priority: red (High), orange (Medium), blue (Low). Completed: strikethrough + green check.",
    heroPattern: "Today summary: 'X tasks remaining' + progress bar (X/Y done). Overdue tasks red banner. Priority tasks pinned top. Add task FAB (+) button.",
    cardPattern: "Task row: checkbox circle | task title (strikethrough if done) | due date text-xs | priority dot colored | project label pill. Section headers: Today, Tomorrow, Upcoming (grouped).",
    mockData: "Tasks: 'Submit report' (Today, High), 'Call client' (Today, Medium), 'Team meeting' (Tomorrow 3PM), 'Review PR' (This week). 8-12 tasks across sections.",
    icons: "CheckCircle, Circle, Calendar, Flag, Plus, Tag, Clock, SlidersHorizontal",
  },

  notes: {
    name: "Notes / Journal App",
    referenceApps: "Notion, Bear, Obsidian Mobile, Google Keep",
    palette: "Clean minimal: warm cream #FFFBF5 or pure white. Primary: amber #D97706 or teal #0D9488. Cards with subtle left border in note color. Dark mode option #1A1A1A.",
    heroPattern: "Search bar. Category folders (Personal, Work, Ideas, Journal). Recent notes grid (2-col masonry). New Note FAB. Pinned notes row.",
    cardPattern: "Note card: colored left border | title font-semibold line-clamp-1 | preview text-sm text-gray-500 line-clamp-3 | date + word count text-xs | tag chips. Note editor: title large + body text comfortable font.",
    mockData: "Notes: 'Meeting Notes Dec 18' (Business, 245 words), 'Ideas for App' (Ideas, 89 words), 'Daily Journal' (Personal, 156 words). Tags: Work, Personal, Ideas.",
    icons: "FileText, Plus, Search, Tag, Bookmark, Star, Folder, Edit",
  },

  calendar: {
    name: "Calendar / Schedule App",
    referenceApps: "Google Calendar, Fantastical, Calendly",
    palette: "Clean blue #2563EB or purple #7C3AED. White calendar grid. Today: primary color circle. Events: colored dots/bars (work=blue, personal=green, health=red).",
    heroPattern: "Month calendar grid (7-col). Day cells with event dot indicators. Selected day event list below. Today's events count badge. Week view toggle.",
    cardPattern: "Event card: colored left bar | event name font-semibold | time range | location icon + place | attendees avatars (stacked circles). Day row in agenda: date left | events list right.",
    mockData: "Events: Team Standup (Daily 9AM, Work), Doctor Appointment (Jan 5 3PM, Health), Birthday Party (Jan 10 6PM, Personal), Project Deadline (Jan 15, Work). Month with 8-10 events spread.",
    icons: "Calendar, Clock, MapPin, Users, Plus, ChevronLeft, ChevronRight, Bell",
  },

  habit_tracker: {
    name: "Habit Tracker",
    referenceApps: "Habitica, Streaks, Loop Habit Tracker, Done",
    palette: "Motivating: vibrant purple #7C3AED or green #16A34A. Dark #0F1117. Streak fire 🔥 in orange. Completion: bright green. Missed: gray. Heatmap grid for history.",
    heroPattern: "Streak summary: total streak + longest streak. Today's habits list with completion status. Completion percentage ring. Weekly heatmap.",
    cardPattern: "Habit row: colored icon circle | habit name font-semibold | 🔥 streak count | today check button (tappable). Heatmap: 7×4 grid of colored squares (intensity = completion rate).",
    mockData: "Habits: Morning Meditation (🔥 23 days), Exercise (🔥 15 days), Read 20 pages (🔥 8 days), Drink 2L water (🔥 30 days). Today: 3/4 completed.",
    icons: "Flame, CheckCircle, Calendar, TrendingUp, Award, Target, Sun, Moon",
  },

  time_tracker: {
    name: "Time Tracker / Pomodoro",
    referenceApps: "Toggl, Clockify, Forest, Focus Keeper",
    palette: "Focused: deep slate #1E293B or dark #0F172A. Primary accent: tomato red #EF4444 (Pomodoro) or teal #0D9488. Timer display: large font-mono. Active: glowing primary.",
    heroPattern: "Large circular timer: font-mono massive text (25:00 countdown), Start/Pause/Reset buttons. Session label (Work/Short Break/Long Break). Pomodoro count dots.",
    cardPattern: "Time log row: project color dot | task name | duration font-mono | start-end time | date. Project summary: project name | total hours font-mono | progress bar for billable hours.",
    mockData: "Sessions: Development (2h 30m), Design Review (45m), Meetings (1h 15m). Total today: 4h 30m. Projects: Client App (12h), Internal (6h 45m).",
    icons: "Timer, Play, Pause, RotateCcw, Coffee, Target, BarChart2, Clock",
  },

  file_manager: {
    name: "File Manager App",
    referenceApps: "Files by Google, Solid Explorer, ES File Explorer",
    palette: "Clean utility: dark #1A1A2E or white #FFFFFF. Blue #2563EB for folders. File types: green (docs), red (PDF), orange (images), purple (audio), blue (video).",
    heroPattern: "Storage bar: used X GB of Y GB with colored breakdown (Photos, Apps, Files). Quick access: Downloads, Images, Videos, Documents (2x2 grid). Recent files list.",
    cardPattern: "File row: file type icon colored | filename font-medium | size text-xs | date modified text-xs | 3-dot menu. Folder card: folder icon yellow | folder name | item count | size.",
    mockData: "Storage: 12.4 GB of 32 GB used. Files: Report.pdf (2.3 MB), Project.zip (45 MB), Photo_Dec.jpg (3.1 MB). Folders: Downloads (234 items), Documents (89 items).",
    icons: "Folder, File, FileText, Image, Music, Video, Download, MoreVertical",
  },

  // ── ENTERTAINMENT ──────────────────────────────────────────────

  music_streaming: {
    name: "Music Streaming App",
    referenceApps: "Spotify, YouTube Music, Gaana, Hungama",
    palette: "Spotify-dark: #121212 background, #1DB954 green accent. OR vibrant: dark purple #1A0533 + neon accent. Album art dominant colors drive the player UI. White/gray text.",
    heroPattern: "Now Playing: album art (colored gradient placeholder) full-width, song name + artist below, progress bar, controls (shuffle, prev, play/pause, next, repeat). Mini-player sticky bottom.",
    cardPattern: "Song row: album art placeholder | song name font-medium + artist text-sm text-gray-400 | duration font-mono text-xs | heart + 3-dot. Playlist card: colored art | name | track count + total duration.",
    mockData: "Songs: 'Tumi Amar Mon' - Tahsan, 'Ekla Ghor' - Arnob, 'Bhalobashi' - Warfaze. Playlists: Morning Vibes (24 songs), Bangla Classics (45 songs). Now: Track 3 of 12.",
    icons: "Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Heart, Volume2",
  },

  video_streaming: {
    name: "Video Streaming App",
    referenceApps: "Chorki, Bioscope, Hoichoi, Netflix, YouTube",
    palette: "Dark cinematic: #0A0A0A background, #E50914 red (Netflix-style) or #00A8E0 blue. Thumbnails as colored gradient placeholders. White text on dark.",
    heroPattern: "Featured content hero: large colored placeholder with play button overlay + title + genre + rating. Category rows: Trending Now, Continue Watching, New Releases (horizontal scroll).",
    cardPattern: "Content card: 16:9 colored placeholder + play icon on hover | title font-medium | genre + year + rating badge. Continue Watching: thumbnail + progress bar at bottom showing X% watched.",
    mockData: "Shows: 'Mohanagar' (Thriller, 2022, ★4.8), 'Bohubrihi' (Comedy, ★4.5). Movies: '7th Day', 'Aynabazi'. Continue: Mohanagar Ep.4 (65% watched).",
    icons: "Play, Pause, Volume2, Maximize, Heart, Plus, Share2, Search",
  },

  podcast: {
    name: "Podcast App",
    referenceApps: "Spotify Podcasts, Google Podcasts, Pocket Casts, Castbox",
    palette: "Clean audio feel: dark #1C1C1E (iOS-style) or white. Purple #7C3AED or teal accent. Episode art as colored placeholder. Progress bar thin in accent color.",
    heroPattern: "Discover: featured podcast large card. Category pills: Technology, Business, Comedy, True Crime, Education. Your Subscriptions horizontal scroll. New Episodes feed.",
    cardPattern: "Episode row: square colored art placeholder | episode title line-clamp-2 | podcast name text-xs + date | duration font-mono | play button | download icon. Player: artwork + waveform progress bar + speed control.",
    mockData: "Podcasts: 'Tech BD Talk' (45 episodes), 'Startup Stories' (32 episodes). Episode: 'Building in Bangladesh' 1h 12m. Playing: Episode 23, 34:20 of 1:12:00.",
    icons: "Mic, Play, Pause, SkipBack, SkipForward, Download, Plus, Share2",
  },

  ebook_reader: {
    name: "E-Book Reader App",
    referenceApps: "Kindle, Rokomari, Google Play Books, Kobo",
    palette: "Warm reading feel: warm white #FFF8F0 or sepia #F5E6D3 (day), dark #1A1A1A (night). Primary: amber #D97706 or library green #15803D. Comfortable serif-like text.",
    heroPattern: "Library grid: book covers as colored spine placeholders. Continue Reading: progress bar + page X of Y. Categories: Fiction, Non-fiction, Bangla, Educational.",
    cardPattern: "Book card: colored spine/cover placeholder (portrait) | title line-clamp-2 | author text-sm | progress bar if started | rating stars. Reading view: comfortable text size, chapter progress, bookmark button.",
    mockData: "Books: 'Pother Panchali' by Bibhutibhushan (234/412 pages, 56%), 'Humayun Ahmed Collection' (New), 'Atomic Habits' (78/320 pages, 24%). Library: 12 books.",
    icons: "BookOpen, Bookmark, Search, Sun, Moon, Type, Star, Library",
  },

  sports_live: {
    name: "Sports / Live Score App",
    referenceApps: "ESPN, Cricbuzz, Livescore, FotMob, Rooter",
    palette: "Energetic: green #16A34A (cricket field) or blue #1D4ED8 (football). Dark #0F1923 surface. Live: pulsing red dot. Win: green, Loss: red, Draw: gray.",
    heroPattern: "Live match hero: Team A vs Team B | Live score | overs/innings or match time | 'LIVE' pulsing badge. Match timeline/scorecard. Commentary feed.",
    cardPattern: "Match card: two team logos (colored circles with initials) | score font-mono bold | match status (Live/FT/Tomorrow 3PM) | tournament name. Player stat row: player name | stat number font-mono bold | stat label.",
    mockData: "Match: Bangladesh vs India | BANৎ 185/6 (38.2) vs IND 210/4 (50) | Live. Players: Shakib 65 runs, Mustafizur 2/34. Next: Pakistan vs Sri Lanka, Jan 12 2PM.",
    icons: "Trophy, Activity, TrendingUp, Star, Bell, Share2, Play, Users",
  },

  // ── GAMING ─────────────────────────────────────────────────────

  casual_game: {
    name: "Casual Mobile Game",
    referenceApps: "Candy Crush, Subway Surfers, Temple Run, Among Us Mobile",
    palette: "Vibrant and fun: bright purple #7C3AED + yellow #FBBF24 + pink #EC4899. Dark game surface #0F0F1A. Neon borders. Score in large white font-mono. Buttons with glow effect.",
    heroPattern: "Game logo/title with glowing effect. High Score: font-mono large. Start/Play button animated (pulse or bounce). Leaderboard peek. Lives/coins display top.",
    cardPattern: "Leaderboard row: rank (🥇🥈🥉 or number) | avatar colored | player name | score font-mono bold. Achievement: icon + name + description + locked/unlocked state. Level: number + stars earned.",
    mockData: "Leaderboard: ShadowRider 12,450pts, PixelKing 8,230pts, NightOwl_BD 6,100pts. High score: 9,870pts. Level 23 of 100. Lives: 3. Coins: 1,240.",
    icons: "Trophy, Star, Zap, Shield, Crown, Flame, Award, Heart",
  },

  quiz_trivia: {
    name: "Quiz / Trivia App",
    referenceApps: "Kahoot, QuizUp, Trivia Crack, Duolingo Quiz",
    palette: "Energetic: electric blue #2563EB or vivid purple #7C3AED. Dark #0F172A game surface. Correct: green flash #22C55E. Wrong: red flash #EF4444. Timer bar shrinking in primary.",
    heroPattern: "Question card: question number (3/10) + category badge. Question text large font-semibold. Timer bar at top. 4 answer options as large buttons (A B C D).",
    cardPattern: "Answer button: large rounded-2xl | letter label + answer text | green on correct / red on wrong + correct answer shown. Result: score font-mono + correct count + trophy if passed.",
    mockData: "Categories: Science, History, Geography, Sports, Bangladesh GK. Questions: 10 per round. Sample: 'Capital of Bangladesh?' A) Dhaka B) Chittagong C) Sylhet D) Khulna. Score: 8/10.",
    icons: "Brain, Trophy, Clock, CheckCircle, XCircle, Star, Zap, Target",
  },

  word_game: {
    name: "Word / Puzzle Game",
    referenceApps: "Wordle, Scrabble GO, Word Connect, Alphabear",
    palette: "Classic wordgame: white tiles, green #6AAA64 (correct), yellow #C9B458 (wrong position), gray #787C7E (not in word). Clean minimal dark or light.",
    heroPattern: "5×6 letter grid (Wordle-style) or crossword board. Letter keyboard at bottom. Today's streak + best streak. New Puzzle countdown timer.",
    cardPattern: "Letter tile: square with letter centered font-bold, colored background based on state. Keyboard row: letters as rounded tiles. Stats: Played, Win%, Current Streak, Max Streak.",
    mockData: "Word: 5-letter mystery word. Attempts: 3 of 6 used. Streak: 12 days. Win rate: 87%. Today's hint: 'It flows in rivers'. Stats modal with distribution chart.",
    icons: "Type, Grid, Award, Share2, BarChart2, Clock, RefreshCw, HelpCircle",
  },

  strategy_game: {
    name: "Strategy Game",
    referenceApps: "Clash of Clans, Chess.com, Risk, Civilization mobile",
    palette: "Epic dark: deep black #050505 + gold #D97706 + blood red #B91C1C. Medieval or sci-fi texture feel. Health bars: green→red gradient. Mana: blue.",
    heroPattern: "Base/map overview: dark grid with unit/building icons. Resources bar top (Gold, Wood, Gems with font-mono counts). Action buttons bottom. Turn indicator.",
    cardPattern: "Unit card: unit art placeholder | name font-bold | stats (ATK/DEF/HP) font-mono | level badge. Battle result: winner banner | loot gained + XP. Leaderboard: rank + base name + trophies.",
    mockData: "Resources: Gold 45,230 | Wood 12,000 | Gems 340. Army: 50 Warriors, 20 Archers, 5 Catapults. Trophy count: 2,450. Rank: Gold III.",
    icons: "Shield, Sword, Crown, Trophy, Zap, Target, Users, Map",
  },

  // ── EDUCATION ──────────────────────────────────────────────────

  elearning: {
    name: "E-Learning / Course App",
    referenceApps: "10 Minute School, Shikho, Udemy, Coursera",
    palette: "Friendly: bright blue #2563EB or emerald #059669. Warm white #FAFAFA. Yellow #FBBF24 for streaks/highlights. Progress bars in primary. Locked: gray.",
    heroPattern: "Continue Learning card: course thumbnail (colored) + title + % progress bar. Daily goal: X lessons done / Y goal. Streak 🔥 count. Browse Categories horizontal.",
    cardPattern: "Course card: colored placeholder image | title font-semibold | instructor + rating ★4.7 | enrolled count | duration | progress bar if started | price or Free badge. Lesson row: play icon | title | duration font-mono | locked/free.",
    mockData: "Courses: 'JavaScript Basics' (45% done, 4.8★), 'Digital Marketing BD' (Free, 4.5★), 'English Speaking' (72% done). Instructor: Tamim Ahmed, Sarah Islam. Streak: 12 days.",
    icons: "BookOpen, Play, CheckCircle, Lock, Award, Flame, Clock, BarChart",
  },

  language_learning: {
    name: "Language Learning App",
    referenceApps: "Duolingo, Babbel, Memrise, HelloTalk",
    palette: "Duolingo-style: bright green #58CC02 primary on white. Streak: orange #FF9600. Hearts: red. XP: yellow. Correct: green flash. Wrong: red shake.",
    heroPattern: "Daily goal: XP progress bar (X/Y XP). Streak count with flame icon. Current lesson skill tree path. Hearts remaining: ❤️❤️❤️❤️❤️. Continue Lesson big button.",
    cardPattern: "Lesson card: flag emoji + language | skill name | crown icon if mastered | XP reward. Exercise: word/sentence with blank | multiple choice options as large buttons | correct/wrong feedback.",
    mockData: "Language: English for Bangla speakers. Streak: 34 days. XP today: 120/200. Skills: Basics ✓, Phrases ✓, Food (In progress), Travel (Locked). Lesson: 'Greetings' Unit 2.",
    icons: "Flame, Star, Heart, Volume2, Check, X, Trophy, Zap",
  },

  kids_education: {
    name: "Kids Education App",
    referenceApps: "Khan Academy Kids, Endless Alphabet, ABC Mouse",
    palette: "Bright, joyful, accessible: rainbow palette with primary in bright blue #3B82F6 or purple #8B5CF6. Large touch targets. Cartoon-friendly rounded everything. Big bold text.",
    heroPattern: "Character/mascot placeholder (colored circle with face). 'Hello [Name]! Ready to learn?' greeting. Big colorful subject buttons (Math 🔢, Letters 🔤, Colors 🎨, Animals 🐾). Stars collected today.",
    cardPattern: "Activity card: giant colored icon | activity name text-xl font-bold | age badge | stars to earn. Alphabet tile: huge letter centered | image placeholder | word (A for Apple). Number tile: digit + counting dots.",
    mockData: "Name: Rafi (Age 5). Activities: Count to 10, ABCs, Color Match, Animal Sounds. Stars earned: 24 today. Progress: Letters 18/26, Numbers 1-10 ✓.",
    icons: "Star, Heart, Trophy, Play, Volume2, Sun, Moon, Smile",
  },

  coding_learn: {
    name: "Coding / Programming Learning",
    referenceApps: "Mimo, SoloLearn, Codecademy Mobile, Grasshopper",
    palette: "Developer dark: #0D1117 (GitHub-style) or #1A1B26 (editor-style). Syntax colors: string green #98C379, keyword purple #C678DD, function yellow #E5C07B. Terminal feel.",
    heroPattern: "Code editor placeholder (dark bg with syntax-colored lines). Challenge: problem statement + code editor + Run button. XP progress for today. Streak count.",
    cardPattern: "Lesson card: language icon (JS/Python/etc) | lesson title | concept taught | XP reward | Completed/Start. Code challenge: difficulty badge Easy/Medium/Hard | success rate % | time limit.",
    mockData: "Path: JavaScript → React → Node.js. Lessons: Variables (Done), Functions (Done), Arrays (In Progress, 60%), Objects (Locked). Today: 3 lessons, +150 XP. Streak: 7 days.",
    icons: "Code, Terminal, Zap, Trophy, CheckCircle, Lock, Play, BarChart",
  },

  // ── BUSINESS ───────────────────────────────────────────────────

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

  // ── NEWS & CONTENT ──────────────────────────────────────────────

  news: {
    name: "News App",
    referenceApps: "Prothom Alo, Daily Star, BBC News, Google News",
    palette: "Editorial: dark #0A0A0A (dark mode) or white (light). Primary: red #DC2626 (breaking news) or blue #2563EB. Section labels in primary. Breaking news: red ticker.",
    heroPattern: "Top story hero: large colored placeholder + headline font-bold large + source + time. Category tabs: Top, Bangladesh, World, Business, Sports, Tech. Breaking News ticker.",
    cardPattern: "Article card: colored image placeholder (16:9) | headline font-semibold line-clamp-2 | source name + time text-xs | category badge | save/share buttons. Compact row: small thumbnail | headline | source + time.",
    mockData: "Headlines: 'Bangladesh economy grows 6.5%', 'Dhaka traffic update', 'Cricket: BD wins vs Pakistan', 'Tech: AI boom in BD'. Sources: Prothom Alo, Daily Star, bdnews24.",
    icons: "Newspaper, Bookmark, Share2, Clock, Search, Bell, TrendingUp, Globe",
  },

  blog_reader: {
    name: "Blog / Content Reader",
    referenceApps: "Medium, Substack, Feedly, Flipboard",
    palette: "Clean reading: warm white #FAFAFA or rich dark #1A1A1A. Primary: green #16A34A (Medium-style) or purple #7C3AED. Comfortable reading typography. Minimal UI.",
    heroPattern: "For You feed with featured article hero. Author you follow section. Topic pills: Technology, Design, Startup, Science. 'Reading list' saved articles count.",
    cardPattern: "Article card: author avatar + name + date | headline font-semibold | preview text line-clamp-3 | reading time estimate | claps/reactions count | bookmark. Author card: avatar | name | bio | Follow button.",
    mockData: "Articles: 'Building apps in Bangladesh' (8 min read, 234 claps), 'React tips 2024' (5 min read, 89 claps). Authors: Rahim Ahmed (2.3K followers), Sumaiya Islam (5.6K).",
    icons: "BookOpen, Heart, Bookmark, Share2, Clock, MessageSquare, User, TrendingUp",
  },

  job_board: {
    name: "Job Board / Career App",
    referenceApps: "BDjobs, LinkedIn, Kormo, Glassdoor",
    palette: "Professional: deep blue #1E3A5F or navy #0F2044. Primary: blue #2563EB. Green for actively hiring. Salary range in font-mono. Applied: blue badge, Saved: yellow.",
    heroPattern: "Search: Job title + Location. Featured jobs. Category filters: IT, Finance, Healthcare, Marketing. 'Jobs near you' + 'Matches your profile' sections.",
    cardPattern: "Job card: company logo (colored circle + initials) | job title font-semibold | company name | location | salary range font-mono | posted time | 'Apply Now' + Save button. Application row: company | role | Applied date | status badge.",
    mockData: "Jobs: 'React Developer' at TechBD (৳40-60K/mo, Dhaka, Full-time, 2 days ago), 'Product Manager' at Shajgoj (৳60-80K, Remote). Applications: 5 submitted, 2 in review.",
    icons: "Briefcase, MapPin, DollarSign, Clock, Building, Bookmark, Search, TrendingUp",
  },

  // ── SMART HOME & UTILITY ───────────────────────────────────────

  smart_home: {
    name: "Smart Home / IoT App",
    referenceApps: "Google Home, Apple Home, Mi Home, SmartThings",
    palette: "Modern minimal: dark #0F1117 or white. Primary: blue #3B82F6 or teal #0D9488. Active device: glowing primary. Off: gray. Temperature: warm orange/cool blue gradient.",
    heroPattern: "Home overview: welcome message + weather + time. Rooms grid (Living Room, Bedroom, Kitchen, Bathroom). Quick controls: All Off, Away Mode, Night Mode. Energy usage today.",
    cardPattern: "Device card: device icon (Bulb, Fan, AC, TV) | device name | room | on/off toggle switch (styled) | current state (On/23°C/75% brightness). Scene: icon + name + description + activate button.",
    mockData: "Devices: Living Room Light (On, 80%), AC Bedroom (On, 24°C), TV (Off), Kitchen Fan (On). Energy: 2.4 kWh today. Temperature inside: 26°C.",
    icons: "Home, Lightbulb, Thermometer, Wifi, Power, Zap, Lock, Camera",
  },

  weather: {
    name: "Weather App",
    referenceApps: "AccuWeather, Weather.com, Apple Weather, 1Weather",
    palette: "Dynamic: blue gradient for clear (#1E40AF→#3B82F6), gray for cloudy (#374151→#6B7280), dark for rain (#0F1923→#1E3A5F). White text always. Temperature: huge font-mono.",
    heroPattern: "City + temperature huge font-mono (34°C). Weather icon/description (Partly Cloudy). High/Low today. 'Feels like X°C'. Humidity + Wind + UV index row. Hourly forecast scroll.",
    cardPattern: "Hourly row: time | weather emoji | temperature font-mono. 7-day forecast: day name | min/max temp font-mono | weather icon | rain probability %. Weather alert card: red border + alert text.",
    mockData: "Location: Dhaka. Temp: 28°C (Feels like 33°C). Cloudy. High 31°C / Low 22°C. Humidity: 78%. Wind: 12 km/h. 7-day: Mon 30°C partly cloudy, Tue 26°C rainy...",
    icons: "Cloud, Sun, CloudRain, Wind, Droplets, Thermometer, Eye, Navigation",
  },

  qr_scanner: {
    name: "QR / Barcode Scanner",
    referenceApps: "QR & Barcode Scanner, Google Lens, NeoReader",
    palette: "Utility clean: dark #0F0F0F viewfinder area. Primary: green #16A34A (success scan). Red for invalid. White UI chrome. Minimal and fast.",
    heroPattern: "Camera viewfinder (dark div with animated corner brackets). Scan result card slides up from bottom. History list of recent scans. Torch on/off toggle + Gallery scan button.",
    cardPattern: "Scan result: QR type badge (URL/Text/WiFi/vCard) | content display | quick actions (Open URL, Copy, Share). History row: QR icon | preview text | scan time.",
    mockData: "Recent scans: https://bKash.com (URL, 2 min ago), WiFi: HomeNetwork (WiFi, 1 day ago), 'Hello World' (Text, 3 days ago).",
    icons: "QrCode, Camera, Flashlight, Image, Copy, Share2, Clock, CheckCircle",
  },

  document_scanner: {
    name: "Document Scanner App",
    referenceApps: "CamScanner, Adobe Scan, Microsoft Lens, SwiftScan",
    palette: "Clean professional: white #FFFFFF or light gray #F5F5F5. Primary: blue #2563EB. Scanned docs: white cards with subtle shadow. PDF badge: red.",
    heroPattern: "Scan button (large camera icon circle, primary color). Recent scans grid. Document categories: All, ID Cards, Receipts, Contracts. Cloud backup status.",
    cardPattern: "Document card: page preview (light gray placeholder) | document name | page count | file size | date | PDF/JPG badge. Edit toolbar: Crop, Rotate, Filter, Enhance.",
    mockData: "Documents: NID Card (1 page, 450KB, PDF), Utility Bill Dec (2 pages, 1.2MB), Contract Agreement (8 pages, 3.4MB). Total: 34 documents, 45MB used.",
    icons: "Camera, FileText, Crop, RotateCw, Filter, Share2, Trash2, Cloud",
  },

  calculator_tool: {
    name: "Calculator / Math Tool",
    referenceApps: "Calculator+, Wolfram Alpha, Desmos, PCalc",
    palette: "Dark calculator feel: #1C1C1E (iOS dark) or #2D2D2D. Display: dark #0A0A0A + white/green numbers font-mono massive. Buttons: dark gray operators, primary colored for operators, orange for =.",
    heroPattern: "Large display: current input/result font-mono huge text-right. Scientific mode toggle. History of recent calculations. Swipe left for scientific layout.",
    cardPattern: "Calc button: large rounded-xl (min h-16) | symbol centered font-bold large | distinct color per type (numbers gray, operators orange, functions blue). History row: expression + result font-mono.",
    mockData: "History: 1,250 × 12 = 15,000, √2,025 = 45, 25% of 4,800 = 1,200. Current: 8,450 + 1,275.50 = 9,725.50.",
    icons: "Calculator, Delete, RotateCcw, History, Plus, Minus, X, Divide",
  },

  unit_converter: {
    name: "Unit Converter App",
    referenceApps: "Unit Converter Ultimate, ConvertPad, All Unit Converter",
    palette: "Clean utility: white or light #F5F7FA. Primary: indigo #4F46E5 or teal #0D9488. Category icons colorful. Result: large font-mono. Swap button: animated.",
    heroPattern: "Category grid: Length, Weight, Temperature, Currency, Speed, Area, Volume, Time (2x4 with icons). Selected converter: From unit | animated swap button | To unit.",
    cardPattern: "Converter: input field large font-mono + unit dropdown | swap ⇅ button | result large font-mono + unit. Common conversions: quick chips (km→mi, kg→lb, °C→°F). History row: expression + result.",
    mockData: "Length: 5 km = 3.107 miles. Weight: 70 kg = 154.3 lb. Currency: 1 USD = 110.50 BDT. Temperature: 37°C = 98.6°F. Speed: 60 km/h = 37.3 mph.",
    icons: "ArrowLeftRight, Ruler, Scale, Thermometer, DollarSign, Zap, Clock, Globe",
  },

  // ── GENERIC ────────────────────────────────────────────────────

  generic: {
    name: "Mobile App",
    referenceApps: "top-rated apps in their specific category",
    palette: "Choose a strong, purposeful primary color that matches the app's mood and domain. Build a complete palette: 1 primary + 1 dark surface + 1 light surface + 1 accent. Every UI element must use this palette consistently.",
    heroPattern: "A clear hero section that immediately communicates the app's main value. Large, prominent primary content. Clean visual hierarchy. Purpose-specific layout.",
    cardPattern: "Cards with rounded-2xl, shadow-md. List items with py-4 border-b. Colored icons matching the domain. Clear typography hierarchy: title font-semibold, body text-sm, meta text-xs text-gray-400.",
    mockData: "Use realistic, domain-appropriate mock data. Minimum 6-8 list items showing variety. Realistic names, numbers, and content. Never use 'Item 1', 'User 1', or placeholder text.",
    icons: "Home, Search, Bell, User, Settings, Plus, ChevronRight, Star",
  },
};

// ── Main export ───────────────────────────────────────────────────

export function buildDesignContext(userMessage: string): string {
  const domain = detectDomain(userMessage);
  const p = PROFILES[domain];

  return `
═══════════════════════════════════════════════
PROFESSIONAL DESIGN CONTEXT — ${p.name.toUpperCase()}
Reference apps to match: ${p.referenceApps}
═══════════════════════════════════════════════

COLOR & VISUAL DIRECTION:
${p.palette}

HERO / MAIN SECTION PATTERN:
${p.heroPattern}

LIST / CARD PATTERNS:
${p.cardPattern}

MOCK DATA (use realistic data like this, not placeholders):
${p.mockData}

RECOMMENDED ICONS from lucide-react:
${p.icons}

UNIVERSAL RULES (apply to every domain):
• Typography: hero=text-3xl+ font-bold. Section title=text-xl font-semibold. Body=text-sm font-medium. Meta=text-xs text-gray-400. Amounts/codes=font-mono.
• Spacing: screen px-4/px-5. Cards rounded-2xl shadow-md. List items py-4 border-b. Buttons/inputs min h-12.
• Animations: ALL buttons → whileTap={{ scale: 0.97 }}. Screen mount → initial={{ opacity:0, y:16 }} animate={{ opacity:1, y:0 }}. List items → stagger delay: index * 0.04.
• Navigation: Bottom tab bar fixed h-16, 4-5 tabs, active=primary color, inactive=gray.
• States: empty screens show icon+message. Loading shows animate-pulse skeletons. Every button has pressed state.
• Quality bar: should look indistinguishable from a real published Play Store app.
═══════════════════════════════════════════════
`;
}
