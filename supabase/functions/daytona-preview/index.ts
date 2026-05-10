import { corsHeaders } from "../_shared/cors.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const DAYTONA_API_URL = Deno.env.get("DAYTONA_API_URL") || "https://app.daytona.io/api";
const DAYTONA_API_KEY = Deno.env.get("DAYTONA_API_KEY") || "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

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
    return (url.protocol === "https:" || url.protocol === "http:") && isDaytonaPreviewHost(url.hostname);
  } catch {
    return false;
  }
}

function isDaytonaPreviewHost(hostname: string): boolean {
  return /(^|\.)daytona\.work$/i.test(hostname) || /(^|\.)daytonaproxy\d*\.net$/i.test(hostname);
}

function normalizeTarget(value: string): URL | null {
  if (!isSafePreviewTarget(value)) return null;
  const url = new URL(value);
  url.protocol = "https:";
  return url;
}

async function getFreshSignedUrl(value: string): Promise<string | null> {
  if (!DAYTONA_API_KEY) return null;
  const match = value.match(/^https?:\/\/(?<port>\d+)-(?<id>[0-9a-f-]{8,36})(?:\.|$)/i);
  const port = match?.groups?.port;
  let id = match?.groups?.id;
  if (!port || !id) return null;
  if (id.length < 36) id = await resolveSandboxId(id) ?? id;

  const res = await fetch(
    `${DAYTONA_API_URL}/sandbox/${id}/ports/${port}/signed-preview-url?expiresInSeconds=86400`,
    { headers: { Authorization: `Bearer ${DAYTONA_API_KEY}` } },
  );
  if (!res.ok) return null;
  const json = await res.json().catch(() => null) as { url?: string } | null;
  return json?.url ?? null;
}

async function resolveSandboxId(prefix: string): Promise<string | null> {
  if (!SUPABASE_URL || !SERVICE_ROLE) return null;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const { data } = await admin
    .from("daytona_workspaces")
    .select("workspace_id")
    .ilike("workspace_id", `${prefix}%`)
    .limit(1)
    .maybeSingle();
  return (data?.workspace_id as string | undefined) ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const requestUrl = new URL(req.url);
  const parts = requestUrl.pathname.split("/").filter(Boolean);
  const encodedTarget = parts.at(-1) || "";
  const decodedTarget = decodeBase64Url(encodedTarget);

  if (decodedTarget) {
    const target = normalizeTarget(decodedTarget);
    const freshUrl = await getFreshSignedUrl(decodedTarget).catch(() => null);
    if (freshUrl) return proxyPreview(req, new URL(freshUrl), requestUrl.search);
    if (target) return proxyPreview(req, target, requestUrl.search);
  }

  return new Response(
    JSON.stringify({
      error: "preview_link_expired",
      message: "This preview link is from an older build. Ask the agent to run the app again to generate a fresh preview URL.",
    }),
    { status: 410, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});

async function proxyPreview(req: Request, target: URL, originalSearch: string): Promise<Response> {
  if (originalSearch) {
    const params = new URLSearchParams(originalSearch);
    params.forEach((value, key) => target.searchParams.append(key, value));
  }

  const upstream = await fetch(target, {
    method: req.method,
    headers: { "X-Daytona-Skip-Preview-Warning": "true" },
    redirect: "manual",
  });

  if ([301, 302, 303, 307, 308].includes(upstream.status)) {
    const location = upstream.headers.get("location");
    if (location) {
      const next = new URL(location, target);
      if (isSafePreviewTarget(next.href)) return proxyPreview(req, next, "");
    }
  }

  const headers = new Headers(upstream.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.delete("content-security-policy");
  headers.delete("x-frame-options");
  return new Response(upstream.body, { status: upstream.status, headers });
}
