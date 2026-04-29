// Central configuration for ai-agent-v2 (model ids, timeouts, env, regexes).

export const PRIMARY_MODEL = "google/gemini-2.5-flash";
export const FALLBACK_EXECUTOR_MODEL = "google/gemini-2.5-flash";
export const PLANNER_MODEL = "google/gemini-2.5-flash";

export const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
export const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
export const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
export const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY");

export const MAX_RETRIES = 2;

export const EXECUTOR_TOTAL_TIMEOUT_MS = 540_000;
export const EXECUTOR_IDLE_HEARTBEAT_MS = 15_000;
export const EXECUTOR_FIRST_EVENT_TIMEOUT_MS = 240_000;
export const EXECUTOR_NEXT_EVENT_TIMEOUT_MS = 240_000;
export const EXECUTOR_IDLE_NOTICE_MS = 30_000;
export const PLANNER_TIMEOUT_MS = 8_000;

// OUR OWN injected idle notice text prefix — only these are excluded from
// productive-event detection. The model's own thinking events must count.
export const OUR_IDLE_NOTICE_PREFIX =
  /^\s*(Still waiting for|Waiting for .*to start code generation)/;

export const PARALLEL_CAP = 3;
