// OpenRouter gateway client + in-memory prompt cache + shared HTTP helpers.
// Extracted from index.ts so the call/cache layer is reusable and testable.
import { GATEWAY, MODEL, CODE_TEMPERATURE } from "./config.ts";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// In-memory prompt cache. Key = sha1(model + JSON.stringify(messages) + tool_choice).
// Same prompt during the same edge-function instance returns the cached response
// instantly without hitting the gateway. Saves cost on retry loops where the
// AI is asked the same question more than once.
const promptCache = new Map<string, any>();
const PROMPT_CACHE_MAX = 200;

export async function sha1(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function callGateway(apiKey: string, body: any) {
  if (!body.model) body.model = MODEL;
  if (body.temperature == null) body.temperature = CODE_TEMPERATURE;

  const cacheKey = await sha1(
    JSON.stringify({
      m: body.model,
      msgs: body.messages,
      t: body.temperature,
      tools: body.tools,
      tc: body.tool_choice,
    }),
  );
  const hit = promptCache.get(cacheKey);
  if (hit) {
    return new Response(JSON.stringify(hit), {
      status: 200,
      headers: { "Content-Type": "application/json", "X-Cache": "HIT" },
    });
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

  if (r.ok) {
    try {
      const cloned = r.clone();
      const json = await cloned.json();
      if (promptCache.size >= PROMPT_CACHE_MAX) {
        const firstKey = promptCache.keys().next().value;
        if (firstKey) promptCache.delete(firstKey);
      }
      promptCache.set(cacheKey, json);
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
