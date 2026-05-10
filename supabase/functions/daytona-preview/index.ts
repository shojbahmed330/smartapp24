import { corsHeaders } from "../_shared/cors.ts";

const DAYTONA_API_URL = Deno.env.get("DAYTONA_API_URL") || "https://app.daytona.io/api";
const DAYTONA_API_KEY = Deno.env.get("DAYTONA_API_KEY") || "";

function decodeBase64Url(value: string): string | null {
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
    return atob(padded);
  } catch {
    return null;
  }
}

function isSafePreviewTarget(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /(^|\.)daytona\.work$/.test(url.hostname);
  } catch {
    return false;
  }
}

async function getFreshSignedUrl(value: string): Promise<string | null> {
  if (!DAYTONA_API_KEY) return null;
  const match = value.match(/^https:\/\/(?<port>\d+)-(?<id>[0-9a-f-]{36})(?:\.|$)/i);
  const port = match?.groups?.port;
  const id = match?.groups?.id;
  if (!port || !id) return null;

  const res = await fetch(
    `${DAYTONA_API_URL}/sandbox/${id}/ports/${port}/signed-preview-url?expiresInSeconds=86400`,
    { headers: { Authorization: `Bearer ${DAYTONA_API_KEY}` } },
  );
  if (!res.ok) return null;
  const json = await res.json().catch(() => null) as { url?: string } | null;
  return json?.url ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const requestUrl = new URL(req.url);
  const parts = requestUrl.pathname.split("/").filter(Boolean);
  const encodedTarget = parts.at(-1) || "";
  const decodedTarget = decodeBase64Url(encodedTarget);

  if (decodedTarget && isSafePreviewTarget(decodedTarget)) {
    return Response.redirect(decodedTarget + requestUrl.search, 302);
  }
  if (decodedTarget) {
    const freshUrl = await getFreshSignedUrl(decodedTarget).catch(() => null);
    if (freshUrl) return Response.redirect(freshUrl, 302);
  }

  return new Response(
    JSON.stringify({
      error: "preview_link_expired",
      message: "This preview link is from an older build. Ask the agent to run the app again to generate a fresh preview URL.",
    }),
    { status: 410, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
