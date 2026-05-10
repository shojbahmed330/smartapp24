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
  return (
    /(^|\.)daytona\.work$/i.test(hostname) ||
    /(^|\.)daytonaproxy\d*\.net$/i.test(hostname) ||
    /(^|\.)daytona\.app$/i.test(hostname) ||
    /(^|\.)daytonaapp\.io$/i.test(hostname) ||
    // Dynamic sandbox preview subdomains: PORT-SANDBOXID.somedomain
    /^\d+-[0-9a-z-]{8,}\./i.test(hostname)
  );
}

function normalizeTarget(value: string): URL | null {
  if (!isSafePreviewTarget(value)) return null;
  const url = new URL(value);
  url.protocol = "https:";
  return url;
}

async function getFreshSignedUrl(value: string): Promise<string | null> {
  if (!DAYTONA_API_KEY) return null;
  const match = value.match(/^https?:\/\/(?<port>\d+)-(?<id>[a-z0-9-]{8,64})(?:\.|$)/i);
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
  const functionIndex = parts.lastIndexOf("daytona-preview");
  const encodedIndex = functionIndex >= 0 ? functionIndex + 1 : parts.length - 1;
  const encodedTarget = parts[encodedIndex] || "";
  const proxiedPath = parts.slice(encodedIndex + 1).join("/");
  const decodedTarget = decodeBase64Url(encodedTarget);

  if (decodedTarget) {
    const target = normalizeTarget(decodedTarget);
    const freshUrl = await getFreshSignedUrl(decodedTarget).catch(() => null);
    if (freshUrl) return proxyPreview(req, new URL(freshUrl), requestUrl, encodedTarget, proxiedPath);
    if (target) return proxyPreview(req, target, requestUrl, encodedTarget, proxiedPath);
  }

  return new Response(
    JSON.stringify({
      error: "preview_link_expired",
      message: "This preview link is from an older build. Ask the agent to run the app again to generate a fresh preview URL.",
    }),
    { status: 410, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});

async function proxyPreview(req: Request, target: URL, requestUrl: URL, encodedTarget: string, proxiedPath: string): Promise<Response> {
  if (proxiedPath) target.pathname = `/${proxiedPath}`;
  target.search = "";
  if (requestUrl.search) {
    const params = new URLSearchParams(requestUrl.search);
    params.forEach((value, key) => target.searchParams.append(key, value));
  }
  target.protocol = "https:";

  const upstream = await fetch(target, {
    method: req.method,
    headers: proxyRequestHeaders(req.headers),
    body: req.method === "GET" || req.method === "HEAD" ? undefined : req.body,
    redirect: "manual",
  });

  if ([301, 302, 303, 307, 308].includes(upstream.status)) {
    const location = upstream.headers.get("location");
    if (location) {
      const next = new URL(location, target);
      if (isSafePreviewTarget(next.href)) return proxyPreview(req, next, requestUrl, encodedTarget, "");
    }
  }

  const headers = new Headers(upstream.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.delete("content-security-policy");
  headers.delete("x-frame-options");
  headers.delete("x-content-type-options");
  headers.delete("cross-origin-opener-policy");
  headers.delete("cross-origin-embedder-policy");
  headers.delete("cross-origin-resource-policy");
  const contentType = headers.get("content-type") || "";
  if (isRewritableContent(contentType)) {
    const proxyBase = `${requestUrl.origin.replace(/^http:/i, "https:")}/functions/v1/daytona-preview/${encodedTarget}`;
    const body = rewritePreviewPaths(await upstream.text(), proxyBase);
    headers.delete("content-length");
    headers.delete("content-encoding");
    headers.set("content-type", normalizedContentType(contentType));
    return new Response(body, { status: upstream.status, headers });
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}

function proxyRequestHeaders(headers: Headers): Headers {
  const next = new Headers();
  for (const key of ["accept", "accept-language", "content-type", "user-agent"]) {
    const value = headers.get(key);
    if (value) next.set(key, value);
  }
  next.set("X-Daytona-Skip-Preview-Warning", "true");
  return next;
}

function isRewritableContent(contentType: string): boolean {
  return /text\/html|text\/css|application\/javascript|text\/javascript/i.test(contentType);
}

function normalizedContentType(contentType: string): string {
  if (/text\/html/i.test(contentType)) return "text/html; charset=utf-8";
  if (/text\/css/i.test(contentType)) return "text/css; charset=utf-8";
  if (/javascript/i.test(contentType)) return "application/javascript; charset=utf-8";
  return contentType || "text/plain; charset=utf-8";
}

function rewritePreviewPaths(source: string, proxyBase: string): string {
  const base = proxyBase.replace(/\/$/, "");

  // Rewrite raw Daytona preview origins (e.g. http://5173-abc.daytona.work/...)
  source = source.replace(/https?:\/\/\d+-[a-z0-9-]{8,}[^"'`\s<>]*/gi, (url) => {
    try {
      const parsed = new URL(url);
      if (isDaytonaPreviewHost(parsed.hostname)) {
        return `${base}${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
      return url;
    } catch {
      return url;
    }
  });

  // Rewrite already-proxied Supabase function URLs (force https + re-root)
  source = source.replace(
    /https?:\/\/[^"'`\s<>]*\/functions\/v1\/daytona-preview\/[^"'`\s<>]*/gi,
    (url) => {
      try {
        const parsed = new URL(url);
        const match = parsed.pathname.match(/\/functions\/v1\/daytona-preview\/[^/]+(\/.*)$/);
        const subPath = match?.[1] ?? "/";
        return `${base}${subPath}${parsed.search}${parsed.hash}`;
      } catch {
        return url;
      }
    },
  );

  return source
    .replace(/\b(src|href|action)=(['"])\/(?!\/)/g, `$1=$2${base}/`)
    .replace(/url\(\/(?!\/)/g, `url(${base}/`)
    .replace(
      /([\"'`(=:\s])\/(?!\/)((?:@vite|@react-refresh|src|node_modules|assets|vite|favicon|manifest|placeholder)[^\"'`)\s]*)/g,
      `$1${base}/$2`,
    );
}
