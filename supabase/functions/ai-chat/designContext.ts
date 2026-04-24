// designContext.ts — thin orchestrator (split into per-cluster files for clarity).
//
// All profile data now lives in domain<Cluster>.ts files. This file only does
// the two things that need the full picture:
//   1. detectDomain(): regex routing from user message → Domain key
//   2. buildDesignContext(): formats the matched profile into the AI system prompt
//
// To add a domain: add a key to Domain in domainTypes.ts, drop the profile into
// the right domain<Cluster>.ts (or domainMisc.ts), and add a detector line below.

import type { Domain, DomainProfile } from "./domainTypes.ts";
import { FINANCE_PROFILES } from "./domainFinance.ts";
import { FOOD_PROFILES } from "./domainFood.ts";
import { SHOPPING_PROFILES } from "./domainShopping.ts";
import { SOCIAL_PROFILES } from "./domainSocial.ts";
import { HEALTH_PROFILES } from "./domainHealth.ts";
import { TRANSPORT_PROFILES } from "./domainTransport.ts";
import { PRODUCTIVITY_PROFILES } from "./domainProductivity.ts";
import { ENTERTAINMENT_PROFILES } from "./domainEntertainment.ts";
import { GAMING_PROFILES } from "./domainGaming.ts";
import { EDUCATION_PROFILES } from "./domainEducation.ts";
import { BUSINESS_PROFILES } from "./domainBusiness.ts";
import { MISC_PROFILES } from "./domainMisc.ts";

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
  if (/grocery|supermarket|kirana|daily.?need|vegetable.?shop|বাজার/.test(m)) return "grocery";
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

// ── Merged profile registry (built once at module load) ──────────

const PROFILES: Record<Domain, DomainProfile> = {
  ...FINANCE_PROFILES,
  ...FOOD_PROFILES,
  ...SHOPPING_PROFILES,
  ...SOCIAL_PROFILES,
  ...HEALTH_PROFILES,
  ...TRANSPORT_PROFILES,
  ...PRODUCTIVITY_PROFILES,
  ...ENTERTAINMENT_PROFILES,
  ...GAMING_PROFILES,
  ...EDUCATION_PROFILES,
  ...BUSINESS_PROFILES,
  ...MISC_PROFILES,
} as Record<Domain, DomainProfile>;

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
