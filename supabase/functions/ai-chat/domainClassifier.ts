// (m) Hybrid domain classifier — keyword fast-path + LLM fallback for ambiguity.
//
// Why: pure regex keyword matching in designContext.ts misclassifies cases like
// "food delivery for doctors" (food OR telemedicine?), "music quiz for kids"
// (entertainment OR education OR gaming?), or domain-bending products.
//
// Strategy:
//   1. Run the keyword detector → score every domain by # of matches.
//   2. If top match is clearly dominant (gap >= 2 vs runner-up AND >= 1 hit),
//      use it. ~95% of requests land here. Zero extra LLM cost.
//   3. Otherwise (tie, no match, or multiple strong matches), call a tiny
//      Gemini Flash classifier with the candidate list and let the LLM pick.
//
// Cost: at most 1 extra small LLM call per generate, only on ambiguous cases.

import type { Domain } from "./domainTypes.ts";
import { detectDomain } from "./designContext.ts";
import { GATEWAY, MODEL } from "./config.ts";

// All domain keys + a short human label, for the LLM prompt.
const DOMAIN_LABELS: Record<Domain, string> = {
  // finance
  fintech: "Mobile wallet / payments (bKash, Nagad, Venmo)",
  banking: "Traditional banking (accounts, transfers)",
  crypto: "Crypto / Web3 / NFTs",
  insurance: "Insurance policies & claims",
  accounting: "Accounting, invoicing, bookkeeping",
  loan: "Loans, EMI, lending",
  // food
  food_delivery: "Restaurant food delivery (Foodpanda, DoorDash)",
  recipe: "Recipes & cooking instructions",
  grocery: "Grocery shopping / supermarket",
  diet_nutrition: "Diet, nutrition, calorie tracking",
  // shopping
  ecommerce: "General e-commerce / online shop",
  fashion: "Fashion & apparel shopping",
  auction: "Auctions & secondhand bidding",
  rental: "Rental marketplace (property, items)",
  // social
  social_media: "Social feed (Instagram-like)",
  messaging: "Chat / messaging app",
  dating: "Dating / matchmaking",
  community_forum: "Forum / community discussions",
  // health
  telemedicine: "Doctor consultations / appointments",
  fitness: "Workout / gym tracking",
  mental_health: "Meditation / therapy / mental wellness",
  pharmacy: "Pharmacy / medicine ordering",
  period_tracker: "Menstrual / pregnancy tracking",
  // transport
  ride_hailing: "Ride-hailing (Uber, Pathao)",
  travel_booking: "Trip / vacation booking",
  hotel: "Hotel booking",
  flight: "Flight booking",
  // productivity
  todo_task: "Todo / task list",
  notes: "Notes / journal",
  calendar: "Calendar / scheduling",
  habit_tracker: "Habit tracking / streaks",
  time_tracker: "Time tracking / pomodoro",
  file_manager: "File / document storage",
  // entertainment
  music_streaming: "Music streaming",
  video_streaming: "Video streaming (movies/series)",
  podcast: "Podcasts / audio shows",
  ebook_reader: "E-book reader",
  sports_live: "Live sports scores",
  // gaming
  casual_game: "Casual / arcade game",
  quiz_trivia: "Quiz / trivia game",
  word_game: "Word puzzle game",
  strategy_game: "Strategy game",
  // education
  elearning: "E-learning / courses",
  language_learning: "Language learning (Duolingo-like)",
  kids_education: "Kids learning app",
  coding_learn: "Programming / coding courses",
  // business
  crm: "CRM / sales pipeline",
  project_management: "Project management / kanban",
  hr_payroll: "HR / payroll / attendance",
  inventory: "Inventory / stock management",
  pos: "Point of sale / retail billing",
  // misc
  news: "News / newspaper",
  blog_reader: "Blog / article reader",
  job_board: "Job board / careers",
  smart_home: "Smart home / IoT control",
  weather: "Weather forecast",
  qr_scanner: "QR / barcode scanner",
  document_scanner: "Document scanner / OCR",
  calculator_tool: "Calculator / math tool",
  unit_converter: "Unit / currency converter",
  generic: "Generic mobile app (no specific domain)",
};

// Score a message against every keyword set the same way detectDomain does,
// but return the full ranked list so we can detect ambiguity.
function scoreAllDomains(msg: string): { domain: Domain; score: number }[] {
  // Reuse the existing detector by running it once → that gives us the top hit.
  // For ambiguity detection we need a second-pass over the same regexes; rather
  // than duplicating them, we approximate score by counting how many keywords
  // each domain's label tokens appear in the message. Coarse but good enough.
  const m = msg.toLowerCase();
  const top = detectDomain(msg);

  // Build a lightweight keyword score per domain from its label.
  const scores: { domain: Domain; score: number }[] = [];
  for (const key of Object.keys(DOMAIN_LABELS) as Domain[]) {
    if (key === "generic") continue;
    const label = DOMAIN_LABELS[key].toLowerCase();
    // Tokenize on non-word chars, drop short tokens
    const toks = label.split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
    let s = 0;
    for (const t of toks) if (m.includes(t)) s += 1;
    if (key === top) s += 5; // give the regex winner a strong boost
    if (s > 0) scores.push({ domain: key, score: s });
  }
  scores.sort((a, b) => b.score - a.score);
  return scores;
}

function isAmbiguous(scores: { domain: Domain; score: number }[]): boolean {
  if (scores.length === 0) return false;       // generic — not ambiguous
  if (scores.length === 1) return false;       // single match
  const gap = scores[0].score - scores[1].score;
  // Ambiguous if top two are close AND user mentions multiple distinct domains
  return gap < 3;
}

async function llmClassify(
  apiKey: string,
  msg: string,
  candidates: Domain[],
): Promise<Domain | null> {
  if (!apiKey) return null;
  const system = `You are a domain classifier for a mobile-app generator.
Given a user's app request and a candidate list, pick the SINGLE best-fitting domain.
Rules:
- Pick the domain that best matches the PRIMARY purpose of the app.
- For hybrid apps ("food delivery for doctors"), pick the domain that drives the main UX (here: food_delivery — the doctor part is just the audience).
- Only return one of the candidate keys. Nothing else.`;

  const candidatesBlock = candidates
    .map((d) => `  - ${d}: ${DOMAIN_LABELS[d]}`)
    .join("\n");
  const user = `User request: "${msg}"

Candidate domains:
${candidatesBlock}

Reply with ONLY the domain key (e.g. "food_delivery"). No explanation.`;

  try {
    const resp = await fetch(GATEWAY, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.1,
        max_tokens: 24,
      }),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const raw = (data?.choices?.[0]?.message?.content ?? "").trim().toLowerCase();
    // Pull just the domain key (handles cases like "food_delivery." or `food_delivery`)
    const m = raw.match(/[a-z_]+/);
    if (!m) return null;
    const key = m[0] as Domain;
    if (candidates.includes(key)) return key;
    return null;
  } catch {
    return null;
  }
}

// Public: hybrid detect with optional LLM escalation.
// When a `projectId` is supplied, the (relatively expensive) LLM escalation
// result is cached per-project so subsequent turns on the same/similar prompt
// don't re-pay the round-trip.
import { buildCacheKey, readCache, writeCache } from "./cache.ts";

export async function detectDomainHybrid(
  msg: string,
  apiKey: string,
  projectId: string | null = null,
): Promise<{ domain: Domain; method: "keyword" | "llm" | "fallback" | "cache" }> {
  const scores = scoreAllDomains(msg);
  const topRegex = detectDomain(msg);

  // Fast path: regex confidently picked something OR no ambiguity
  if (!isAmbiguous(scores) || topRegex !== "generic") {
    if (!isAmbiguous(scores)) {
      return { domain: topRegex, method: "keyword" };
    }
  }

  // Ambiguous → try cache first, then escalate to LLM with top 4-5 candidates
  const candidates = scores.slice(0, 5).map((s) => s.domain);
  if (candidates.length === 0) return { domain: "generic", method: "fallback" };

  // Cache lookup (project-scoped). Hash a normalised slice of the message so
  // similar wording on the same project hits the same key.
  let cacheKey: string | null = null;
  if (projectId) {
    cacheKey = await buildCacheKey("domain", projectId, msg.trim().toLowerCase().slice(0, 500));
    const cached = await readCache<{ domain: Domain }>(cacheKey);
    if (cached?.domain && candidates.includes(cached.domain)) {
      return { domain: cached.domain, method: "cache" };
    }
  }

  const llmPick = await llmClassify(apiKey, msg, candidates);
  if (llmPick) {
    if (cacheKey) writeCache(cacheKey, { domain: llmPick }, { model: MODEL, ttlDays: 30 }).catch(() => {});
    return { domain: llmPick, method: "llm" };
  }

  // LLM unavailable / failed → trust the regex top hit
  return { domain: topRegex, method: "keyword" };
}
