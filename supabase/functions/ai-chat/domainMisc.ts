// Miscellaneous clusters: news/content (news, blog_reader, job_board),
// smart-home/utility (smart_home, weather, qr_scanner, document_scanner,
// calculator_tool, unit_converter), and the generic fallback profile.

import type { DomainProfile } from "./domainTypes.ts";

export const MISC_PROFILES = {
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
} satisfies Record<string, DomainProfile>;
