// Centralised configuration constants for the AI agent edge function.
// Pulling these out of `index.ts` keeps tunables easy to find + audit, and
// lets sub-modules (callLLM, agent loop, autofix) import only what they need.

// ── LLM gateway ──────────────────────────────────────────────────────────
// We route through OpenRouter so we can swap providers without code changes.
export const GATEWAY = "https://openrouter.ai/api/v1/chat/completions";
export const DEFAULT_MODEL = "google/gemini-2.5-flash";
// Real fallback — different provider/model so transient Gemini failures
// don't just retry the same model. GPT-4o-mini via OpenRouter.
export const GROK_FALLBACK_MODEL = "openai/gpt-4o-mini";

// ── Loop safety + streaming timeouts ─────────────────────────────────────
// Hard safety cap — agent loop will never run more than this many turns,
// preventing runaway loops or infinite tool-calling.
export const MAX_LOOP_ITERATIONS = 40;
export const LLM_STREAM_IDLE_HEARTBEAT_MS = 15_000;
export const LLM_STREAM_BODY_TIMEOUT_MS = 480_000;
// Slower OpenRouter models (Claude/Gemini/etc.) can spend multiple minutes in
// hidden reasoning on large scratch builds before emitting the next stream
// event. These caps allow that without dropping the connection.
export const LLM_FIRST_EVENT_TIMEOUT_MS = 240_000;
export const LLM_NEXT_EVENT_TIMEOUT_MS = 240_000;
export const LLM_IDLE_NOTICE_MS = 30_000;

// Self-heal cap — if validation keeps failing after this many auto-fix turns,
// stop injecting fix prompts and let the agent finish (avoids runaway loops
// when the model can't resolve a particular issue).
export const MAX_AUTO_HEAL = 5;
