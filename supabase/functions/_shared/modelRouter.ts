// Model Router — picks the cheapest Claude model that can handle the turn.
//
// Rules of thumb (matches systemPrompt guidance):
//   - Simple/cosmetic edits, single-file tweaks, copy changes  → Haiku  (fast+cheap)
//   - Anything else (multi-file, new feature, debug, refactor) → Sonnet (default)
//   - User-overridden via `?model=` query or `x-agent-model` header wins.
//
// Heuristics are intentionally conservative: when in doubt → Sonnet.

const HAIKU = "claude-haiku-4-5-20251001";
const SONNET = "claude-sonnet-4-5-20250929";
// OpenRouter fallback IDs (used when Anthropic provider fails or as cross-provider backup)
const OR_HAIKU = "anthropic/claude-3-5-haiku-20241022";
const OR_SONNET = "anthropic/claude-3-5-sonnet-20241022";
const OR_GPT5 = "openai/gpt-5";
const OR_GEMINI_PRO = "google/gemini-2.5-pro";

const COMPLEX_KEYWORDS = [
  "refactor", "architecture", "design", "schema", "migration", "auth",
  "database", "rls", "policy", "scaffold", "admin panel", "build the",
  "implement", "create app", "new feature", "debug", "fix the bug",
  "error", "broken", "doesn't work", "not working", "stripe", "payment",
  "supabase", "edge function", "stream", "realtime",
];

const SIMPLE_KEYWORDS = [
  "rename", "typo", "spelling", "color", "padding", "margin", "spacing",
  "font size", "text size", "change text", "update text", "label",
  "placeholder", "icon", "button color", "title", "heading",
];

// Reasoning-heavy keywords → bias to highest-capability tier
const REASONING_KEYWORDS = [
  "algorithm", "optimize", "complexity", "proof", "explain why",
  "architecture review", "race condition", "deadlock", "concurrency",
];

export interface RouteContext {
  lastUserText: string;
  messageCount: number;
  override?: string | null;
  mode?: string; // "edit" | "ask" | etc.
  hasImages?: boolean;
}

export interface RouteDecision {
  modelId: string;
  reason: string;
  tier: "haiku" | "sonnet" | "vision" | "reasoning" | "override";
  /** Ordered fallback model IDs (cross-provider). First entry = primary alternative. */
  fallbacks: string[];
}


export function pickModel(ctx: RouteContext): RouteDecision {
  const override = (ctx.override || "").trim();
  if (override) {
    return { modelId: override, reason: "user override", tier: "override" };
  }

  const text = (ctx.lastUserText || "").toLowerCase().trim();
  const len = text.length;

  // Empty / no user turn → default to Sonnet.
  if (!text) return { modelId: SONNET, reason: "no user text", tier: "sonnet" };

  // Long prompts ⇒ usually substantive work.
  if (len > 280) return { modelId: SONNET, reason: "long prompt", tier: "sonnet" };

  // Many turns deep ⇒ likely accumulated complexity.
  if (ctx.messageCount > 14) {
    return { modelId: SONNET, reason: "long conversation", tier: "sonnet" };
  }

  const hitsComplex = COMPLEX_KEYWORDS.some((k) => text.includes(k));
  if (hitsComplex) return { modelId: SONNET, reason: "complex keyword", tier: "sonnet" };

  const hitsSimple = SIMPLE_KEYWORDS.some((k) => text.includes(k));
  if (hitsSimple && len < 160) {
    return { modelId: HAIKU, reason: "simple cosmetic edit", tier: "haiku" };
  }

  // Very short prompts that look like cosmetic asks → Haiku.
  if (len < 80) return { modelId: HAIKU, reason: "very short prompt", tier: "haiku" };

  return { modelId: SONNET, reason: "default", tier: "sonnet" };
}

export function extractLastUserText(messages: any[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "user") continue;
    if (typeof m.content === "string") return m.content;
    const parts = m.parts ?? [];
    if (Array.isArray(parts)) {
      return parts.filter((p: any) => p?.type === "text").map((p: any) => p.text).join("\n");
    }
  }
  return "";
}
