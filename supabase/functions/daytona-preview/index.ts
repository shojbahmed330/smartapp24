import { corsHeaders } from "../_shared/cors.ts";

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

Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const requestUrl = new URL(req.url);
  const parts = requestUrl.pathname.split("/").filter(Boolean);
  const encodedTarget = parts.at(-1) || "";
  const decodedTarget = decodeBase64Url(encodedTarget);

  if (decodedTarget && isSafePreviewTarget(decodedTarget)) {
    return Response.redirect(decodedTarget + requestUrl.search, 302);
  }

  return new Response(
    JSON.stringify({
      error: "preview_link_expired",
      message: "This preview link is from an older build. Ask the agent to run the app again to generate a fresh preview URL.",
    }),
    { status: 410, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
