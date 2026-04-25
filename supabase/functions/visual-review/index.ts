// Visual feedback loop: client captures Sandpack iframe (html2canvas-style),
// posts the PNG data URL + the current file list. We send to Gemini vision
// to detect UI issues a static parser can't see — overlapping text, off-screen
// content, missing CTAs, broken layouts.
//
// Returns: { issues: [{ severity, message, suggestion }], summary }
//
// This is fire-and-forget from the builder UI's perspective: response is
// purely advisory. The user can click "auto-fix" to feed issues back into
// the next agent loop as targeted guidance.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const VISION_MODEL = "google/gemini-2.5-flash"; // strong multimodal vision via OpenRouter
const GATEWAY = "https://openrouter.ai/api/v1/chat/completions";

interface VisualReviewBody {
  screenshot: string;          // data URL: data:image/png;base64,...
  viewportWidth?: number;
  viewportHeight?: number;
  appDescription?: string;     // optional: what the user asked for
  filePaths?: string[];        // optional: just paths, for reference
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get("OPENROUTER_API_KEY");
    if (!apiKey) {
      return json({ error: "OPENROUTER_API_KEY not configured" }, 500);
    }

    const body = (await req.json()) as VisualReviewBody;
    if (!body.screenshot || !body.screenshot.startsWith("data:image/")) {
      return json({ error: "screenshot must be a data:image/...;base64 URL" }, 400);
    }

    const w = body.viewportWidth ?? 390;
    const h = body.viewportHeight ?? 844;
    const desc = body.appDescription?.trim() || "(no description provided)";
    // Note: filePaths intentionally NOT forwarded to the vision model — it
    // doesn't read code, only the screenshot, so file paths are pure bloat
    // (~100 tokens/call). Kept in the request body for backward compat.

    const systemPrompt = `You are a senior mobile-app design reviewer. You will be shown a screenshot of an in-progress preview at viewport ${w}×${h}.
Identify SPECIFIC, ACTIONABLE visual issues a code-only validator cannot see:
- Text overlapping other text or images
- Content extending off-screen / cut off (right/bottom edge)
- Missing or invisible CTAs (no obvious primary button)
- Broken alignment, weirdly large/small text, illegible contrast
- Empty white blocks where content should be
- Multiple tab bars, duplicated headers, broken layout grids
- Content that clearly contradicts the app's purpose (e.g. ride-hailing app showing recipes)

DO NOT report:
- Pure code/architecture concerns
- Generic style suggestions ("could be more colorful")
- Anything you cannot clearly see in the screenshot

For EACH issue return: severity (error|warn), message (what's wrong, where), suggestion (one specific fix).
Output ONLY a JSON object: { "summary": "...", "issues": [...] }. No markdown fences.`;

    const userText = `App description: ${desc}
Files in project: ${fileList}

Review the screenshot and report concrete visual problems. If the app looks fine, return { "summary": "Looks good — no visual issues detected.", "issues": [] }.`;

    const resp = await fetch(GATEWAY, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://lovable.dev",
        "X-Title": "Lovable Visual Review",
      },
      body: JSON.stringify({
        model: VISION_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: [
              { type: "text", text: userText },
              { type: "image_url", image_url: { url: body.screenshot } },
            ],
          },
        ],
        temperature: 0.2,
        response_format: { type: "json_object" },
      }),
    });

    if (resp.status === 429) {
      return json({ error: "Rate limit reached on OpenRouter." }, 429);
    }
    if (resp.status === 402) {
      return json({ error: "OpenRouter credits exhausted." }, 402);
    }
    if (!resp.ok) {
      const t = await resp.text();
      console.error("vision gateway error", resp.status, t);
      return json({ error: `Vision model error (${resp.status})` }, 500);
    }

    const data = await resp.json();
    const raw = data?.choices?.[0]?.message?.content ?? "{}";

    let parsed: any;
    try {
      parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch {
      // Sometimes models wrap in fences despite response_format
      const cleaned = String(raw).replace(/```json|```/g, "").trim();
      try { parsed = JSON.parse(cleaned); } catch { parsed = { summary: String(raw).slice(0, 400), issues: [] }; }
    }

    const issues = Array.isArray(parsed.issues) ? parsed.issues : [];
    const normalized = issues
      .map((i: any) => ({
        severity: i.severity === "error" ? "error" : "warn",
        message: String(i.message ?? "").trim(),
        suggestion: String(i.suggestion ?? "").trim(),
      }))
      .filter((i: any) => i.message.length > 0);

    return json({
      summary: String(parsed.summary ?? "").trim() || "Review complete.",
      issues: normalized,
      model: VISION_MODEL,
    });
  } catch (e) {
    console.error("visual-review error", e);
    return json({ error: e instanceof Error ? e.message : "Unknown error" }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
