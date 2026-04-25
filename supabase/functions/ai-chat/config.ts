// Central runtime config + model routing for ai-chat.
// Extracted from index.ts so toggles (RAW_MODE, FREEDOM_MODE, model chain)
// live in one small, scannable file.

// ═══ RAW MODE (NUCLEAR) ═══
// When true, EVERYTHING extra is bypassed: blueprints, validators
// (Babel/import/typecheck), autofix, localfix, contract checks, interaction
// checks, smoke trace, fallback retries. Whatever the AI returns is streamed
// straight to the preview as-is.
export const RAW_MODE = false;

// ═══ TWO-LAYER MODE ═══
// Layer 1 = validator + autofix + localfix + lightTypeCheck (fast, free).
// Layer 2 = Claude (via OpenRouter) deep semantic review — only invoked
// when Layer 1 + retries fail.
export const ENABLE_CLAUDE_LAYER_2 = true;

// ═══ FREEDOM MODE ═══
// When true, the AI is given creative freedom: NO data contract, NO interaction
// validator, NO smoke-test, NO feature-coverage / screen-completeness rules.
// We only keep what prevents crashes: TSX syntax check, import resolution,
// auto-fix, and light type check.
export const FREEDOM_MODE = true;

export const GATEWAY = "https://openrouter.ai/api/v1/chat/completions";

// Primary (build/generate/edit): Gemini 2.5 Flash — cheap + fast + strong instruction following.
export const MODEL = "google/gemini-2.5-flash";
// CHAT_MODEL — used for plain chat replies (cheap + fast Gemini Flash Lite).
export const CHAT_MODEL = "google/gemini-2.5-flash-lite";
// REPAIR_MODEL — used for ALL patches, rewrites, and Layer 2 reviews.
export const REPAIR_MODEL = "google/gemini-2.5-flash";
// Fallback chain if primary fails (stronger backups for hard cases).
export const FALLBACK_MODELS = [
  "google/gemini-2.5-pro",
  "openai/gpt-4.1-mini",
];

// Low temperature for code generation. Plan/chat overrides to ~0.5.
export const CODE_TEMPERATURE = 0.1;
export const PROSE_TEMPERATURE = 0.5;

// Pick the next model in the chain; returns null when exhausted.
export function nextModel(current: string): string | null {
  if (current === MODEL) return FALLBACK_MODELS[0] ?? null;
  const idx = FALLBACK_MODELS.indexOf(current);
  if (idx === -1) return null;
  return FALLBACK_MODELS[idx + 1] ?? null;
}

// Detect errors that almost never recover via a small targeted patch.
// Examples: unclosed JSX tags, unbalanced braces, "Unexpected end of file".
// For these, jumping STRAIGHT to a full rewrite (with REPAIR_MODEL) saves
// 2+ wasted patch attempts and gets cleaner code faster.
export function isCascadeError(
  err: { message: string; line?: number } | null,
  content: string,
): boolean {
  if (!err) return false;
  const m = err.message.toLowerCase();
  if (/unexpected end|unterminated|expected corresponding jsx|unclosed|missing closing|expected `<\//i.test(m)) return true;
  const opens = (content.match(/[{(\[]/g) || []).length;
  const closes = (content.match(/[})\]]/g) || []).length;
  if (Math.abs(opens - closes) >= 3) return true;
  const totalLines = content.split("\n").length;
  if (err.line && totalLines > 30 && err.line >= totalLines - Math.max(5, totalLines * 0.1)) return true;
  return false;
}
