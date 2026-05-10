const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-encoding",
  "content-length",
]);

function base64UrlDecode(value: string): string {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function base64UrlFromBytes(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function expectedSignature(encodedOrigin: string, expiresAt: string): Promise<string> {
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("DAYTONA_API_KEY") || "";
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${encodedOrigin}.${expiresAt}`),
  );
  return base64UrlFromBytes(new Uint8Array(sig));
}

function timingSafeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const incoming = new URL(req.url);
    const marker = "/daytona-preview/";
    const markerAt = incoming.pathname.indexOf(marker);
    if (markerAt < 0) return text("Invalid preview URL", 400);

    const rest = incoming.pathname.slice(markerAt + marker.length);
    const [expiresAt, signature, encodedOrigin, ...pathParts] = rest.split("/");
    if (!expiresAt || !signature || !encodedOrigin) return text("Invalid preview URL", 400);
    if (Number(expiresAt) < Math.floor(Date.now() / 1000)) return text("Preview URL expired", 403);

    const expected = await expectedSignature(encodedOrigin, expiresAt);
    if (!timingSafeEqual(signature, expected)) return text("Invalid preview signature", 403);

    const upstreamOrigin = base64UrlDecode(encodedOrigin);
    const upstreamPath = `/${pathParts.join("/")}`;
    const upstreamUrl = new URL(upstreamPath, upstreamOrigin);
    upstreamUrl.search = incoming.search;

    const headers = new Headers(req.headers);
    headers.set("X-Daytona-Skip-Preview-Warning", "true");
    headers.set("X-Forwarded-Host", incoming.host);
    headers.delete("host");

    const upstream = await fetch(upstreamUrl, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : req.body,
      redirect: "manual",
    });

    const outHeaders = new Headers(corsHeaders);
    upstream.headers.forEach((value, key) => {
      if (!HOP_BY_HOP.has(key.toLowerCase())) outHeaders.set(key, value);
    });

    const location = upstream.headers.get("location");
    if (location) {
      const next = new URL(location, upstreamOrigin);
      outHeaders.set("location", makeProxyPath(incoming, expiresAt, signature, encodedOrigin, next));
    }

    const contentType = upstream.headers.get("content-type") || "";
    const upstreamPathname = upstreamUrl.pathname;
    if (shouldRewrite(contentType, upstreamPathname)) {
      const body = await upstream.text();
      // Force HTML/CSS/JS MIME after rewriting. Daytona can send the Vite HTML
      // as text/plain with `nosniff` and a restrictive CSP, which makes the
      // iframe show raw source instead of executing the app.
      const inferredType = inferContentType(contentType, upstreamPathname, body);
      outHeaders.delete("content-type");
      outHeaders.delete("content-security-policy");
      outHeaders.delete("x-content-type-options");
      outHeaders.set("Content-Type", inferredType);
      outHeaders.set("Cache-Control", "no-store");
      return new Response(new Blob([rewriteBody(body, incoming, expiresAt, signature, encodedOrigin)], { type: inferredType }), {
        status: upstream.status,
        headers: outHeaders,
      });
    }

    return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
  } catch (err) {
    console.error("[daytona-preview]", err);
    return text(String((err as Error)?.message || err), 500);
  }
});

function text(message: string, status: number) {
  return new Response(message, { status, headers: { ...corsHeaders, "Content-Type": "text/plain" } });
}

function shouldRewrite(contentType: string, pathname: string): boolean {
  if (/text\/html|text\/css|javascript|typescript|json|text\/plain/.test(contentType)) return true;
  return /\/$|\.html?$|\.(css|m?js|jsx|ts|tsx|json)$/i.test(pathname);
}

function inferContentType(contentType: string, pathname: string, body: string): string {
  if (/text\/html|text\/css|javascript|typescript|json/.test(contentType)) return contentType;
  const lowerPath = pathname.toLowerCase();
  const startsLikeHtml = /^\s*(<!doctype\s+html|<html[\s>])/i.test(body);
  if (startsLikeHtml || lowerPath.endsWith("/") || !lowerPath.split("/").pop()?.includes(".")) {
    return "text/html; charset=utf-8";
  }
  if (lowerPath.endsWith(".css")) return "text/css; charset=utf-8";
  if (/\.(m?js|jsx|ts|tsx)$/.test(lowerPath)) return "application/javascript; charset=utf-8";
  if (lowerPath.endsWith(".json")) return "application/json; charset=utf-8";
  return contentType || "text/plain; charset=utf-8";
}

function prefix(url: URL, expiresAt: string, signature: string, encodedOrigin: string): string {
  return `/functions/v1/daytona-preview/${expiresAt}/${signature}/${encodedOrigin}`;
}

function makeProxyPath(base: URL, expiresAt: string, signature: string, encodedOrigin: string, target: URL): string {
  return `${base.origin}${prefix(base, expiresAt, signature, encodedOrigin)}${target.pathname}${target.search}`;
}

function rewriteBody(body: string, url: URL, expiresAt: string, signature: string, encodedOrigin: string): string {
  const p = prefix(url, expiresAt, signature, encodedOrigin);
  return body
    .replace(/(src|href|action)=(['"])\/(?!\/)/g, `$1=$2${p}/`)
    .replace(/(url\(['"]?)\/(?!\/)/g, `$1${p}/`)
    .replace(/(from\s+['"])\/(?!\/)/g, `$1${p}/`)
    .replace(/(import\(['"])\/(?!\/)/g, `$1${p}/`)
    .replace(/(import\s+['"])\/(?!\/)/g, `$1${p}/`)
    .replace(/([\s({:,])(['"])\/(?!\/|functions\/v1\/daytona-preview\/)/g, `$1$2${p}/`);
}