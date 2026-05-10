function base64UrlFromBytes(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlEncode(value: string): string {
  return base64UrlFromBytes(new TextEncoder().encode(value));
}

async function signPreviewProxy(encodedOrigin: string, expiresAt: number): Promise<string> {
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

export async function toPreviewProxyUrl(rawUrl: string): Promise<string> {
  const functionsBase = Deno.env.get("SUPABASE_URL");
  if (!functionsBase) return rawUrl;
  const parsed = new URL(rawUrl);
  const encodedOrigin = base64UrlEncode(parsed.origin);
  const expiresAt = Math.floor(Date.now() / 1000) + 86400;
  const signature = await signPreviewProxy(encodedOrigin, expiresAt);
  const path = parsed.pathname === "/" ? "/" : parsed.pathname;
  return `${functionsBase}/functions/v1/daytona-preview/${expiresAt}/${signature}/${encodedOrigin}${path}${parsed.search}`;
}