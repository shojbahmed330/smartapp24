// OpenRouter gateway client + 2-tier prompt cache (memory + Postgres) + shared HTTP helpers.
// Memory cache = same edge instance hot path. Postgres cache = cross-instance, 7-day TTL,
// survives cold starts. Both keyed by sha1(model + messages + tools + tool_choice).
import { GATEWAY, MODEL, CODE_TEMPERATURE } from "./config.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// L1: in-memory (per-instance) cache.
const promptCache = new Map<string, any>();
const PROMPT_CACHE_MAX = 200;

// L2: Postgres cache via service role (bypasses RLS). Lazy singleton.
let pgClient: ReturnType<typeof createClient> | null = null;
function getPg() {
  if (pgClient) return pgClient;
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  pgClient = createClient(url, key, { auth: { persistSession: false } });
  return pgClient;
}

export async function sha1(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function memSet(key: string, json: any) {
  if (promptCache.size >= PROMPT_CACHE_MAX) {
    const firstKey = promptCache.keys().next().value;
    if (firstKey) promptCache.delete(firstKey);
  }
  promptCache.set(key, json);
}

async function pgGet(key: string): Promise<any | null> {
  const pg = getPg();
  if (!pg) return null;
  try {
    const { data } = await pg
      .from("ai_response_cache")
      .select("response, expires_at, hit_count")
      .eq("cache_key", key)
      .maybeSingle();
    if (!data) return null;
    if (new Date((data as any).expires_at as string).getTime() < Date.now()) return null;
    // Fire-and-forget hit-count bump.
    pg.from("ai_response_cache")
      .update({ hit_count: ((data as any).hit_count ?? 0) + 1, last_hit_at: new Date().toISOString() })
      .eq("cache_key", key)
      .then(() => {}, () => {});
    return (data as any).response;
  } catch {
    return null;
  }
}

async function pgSet(key: string, model: string, json: any) {
  const pg = getPg();
  if (!pg) return;
  try {
    await pg.from("ai_response_cache").upsert({
      cache_key: key,
      model,
      response: json,
      last_hit_at: new Date().toISOString(),
    }, { onConflict: "cache_key" });
  } catch {
    // best-effort
  }
}

// Streaming requests + tool-call requests with side effects shouldn't be cached;
// callers can opt out via body.__noCache = true.
export async function callGateway(apiKey: string, body: any) {
  if (!body.model) body.model = MODEL;
  if (body.temperature == null) body.temperature = CODE_TEMPERATURE;

  const noCache = body.__noCache === true || body.stream === true;
  if (body.__noCache !== undefined) delete body.__noCache;

  let cacheKey = "";
  if (!noCache) {
    cacheKey = await sha1(
      JSON.stringify({
        m: body.model,
        msgs: body.messages,
        t: body.temperature,
        tools: body.tools,
        tc: body.tool_choice,
      }),
    );
    // L1 check
    const memHit = promptCache.get(cacheKey);
    if (memHit) {
      return new Response(JSON.stringify(memHit), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Cache": "HIT-MEM" },
      });
    }
    // L2 check
    const pgHit = await pgGet(cacheKey);
    if (pgHit) {
      memSet(cacheKey, pgHit);
      return new Response(JSON.stringify(pgHit), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Cache": "HIT-PG" },
      });
    }
  }

  const r = await fetch(GATEWAY, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://lovable.dev",
      "X-Title": "Lovable App Builder",
    },
    body: JSON.stringify(body),
  });

  if (r.ok && !noCache) {
    try {
      const cloned = r.clone();
      const json = await cloned.json();
      memSet(cacheKey, json);
      // Fire-and-forget pg write.
      pgSet(cacheKey, body.model, json);
    } catch {
      // Non-JSON or parse error — skip caching.
    }
  }
  return r;
}

export function jsonError(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
