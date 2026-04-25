// Lightweight key/value cache backed by the ai_response_cache table.
// Used to memoise:
//   • domain classification per (project_id, userMessage hash)
//   • design tokens per (project_id, css content hash)
//   • anything else cheap to recompute but wasteful to call AI/regex on every turn
//
// Why ai_response_cache: the table already exists with TTL (`expires_at`),
// hit_count, and an unrestricted (admin-only) RLS policy — the service-role
// client bypasses RLS so writes from edge functions are safe.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sha1 } from "./gateway.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

function getServiceClient() {
  if (!SUPABASE_URL || !SERVICE_KEY) return null;
  return createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
}

/** Build a stable cache key for a namespace + identity inputs. */
export async function buildCacheKey(namespace: string, ...parts: (string | null | undefined)[]): Promise<string> {
  const joined = parts.filter((p) => p != null && p !== "").join("|");
  const hash = await sha1(joined);
  return `${namespace}:${hash}`;
}

/** Read a cached value. Returns null on any miss / error. */
export async function readCache<T = any>(key: string): Promise<T | null> {
  const sb = getServiceClient();
  if (!sb) return null;
  try {
    const { data } = await sb
      .from("ai_response_cache")
      .select("response, expires_at")
      .eq("cache_key", key)
      .maybeSingle();
    if (!data) return null;
    // TTL check (defence in depth — the column has a default of now()+7 days)
    if (data.expires_at && new Date(data.expires_at as string).getTime() < Date.now()) {
      return null;
    }
    // Best-effort last-hit bump; never block on it. Use void to swallow the
    // PromiseLike returned by the query builder.
    void sb
      .from("ai_response_cache")
      .update({ last_hit_at: new Date().toISOString() })
      .eq("cache_key", key);
    return (data.response ?? null) as T;
  } catch {
    return null;
  }
}

/** Write a value into the cache. Best-effort — swallows any error. */
export async function writeCache<T = any>(
  key: string,
  value: T,
  opts: { model?: string; ttlDays?: number } = {},
): Promise<void> {
  const sb = getServiceClient();
  if (!sb) return;
  try {
    const ttlDays = opts.ttlDays ?? 7;
    const expiresAt = new Date(Date.now() + ttlDays * 86_400_000).toISOString();
    await sb
      .from("ai_response_cache")
      .upsert(
        {
          cache_key: key,
          model: opts.model ?? "internal",
          response: value as any,
          expires_at: expiresAt,
          last_hit_at: new Date().toISOString(),
        },
        { onConflict: "cache_key" },
      );
  } catch {
    /* best-effort */
  }
}
