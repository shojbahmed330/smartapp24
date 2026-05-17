// Design Prototype generator — single-shot OpenRouter call to Claude Opus.
// Returns a self-contained mobile HTML prototype the user can preview & approve
// BEFORE the main agent starts writing React code. Cheap iteration loop.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY")!;
const MODEL = "anthropic/claude-opus-4.7";

const SYSTEM = `You are a senior mobile product designer. Given a user's app idea, produce a SINGLE self-contained HTML file that renders a beautiful, realistic MOBILE APP prototype (390x844 viewport, iPhone-class).

STRICT RULES:
- Output ONLY the HTML, no commentary, no markdown fences.
- Use Tailwind CSS via <script src="https://cdn.tailwindcss.com"></script>.
- Use Google Fonts via <link> for a tasteful typography pair (e.g. "Inter", "Space Grotesk", "Plus Jakarta Sans", "DM Sans"). Pick fonts that match the product mood.
- Lock the viewport to 390px wide. Show the MAIN/most representative screen of the app (not a splash). Render a realistic status bar, header, content, AND bottom nav if applicable.
- Use REAL-looking copy, real product/category names, real numbers — never "Lorem ipsum", never "Item 1/2/3".
- Use SVG icons inline or Heroicons via inline SVG. Do NOT use external icon libraries.
- Include subtle depth: soft shadows, rounded-2xl/3xl cards, gradients where appropriate, but stay tasteful.
- Commit to a bold, specific aesthetic — pick a strong color palette and stick to it. Avoid generic purple-gradient-on-white.
- Ensure proper contrast. No floating elements that overlap the bottom nav.
- Include placeholder images via https://images.unsplash.com/photo-... URLs OR https://picsum.photos/seed/<word>/<w>/<h> when product imagery is needed.
- Output must be a complete HTML document starting with <!DOCTYPE html>.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { prompt } = await req.json();
    if (!prompt || typeof prompt !== "string") {
      return new Response(JSON.stringify({ error: "prompt required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://oneclick.studio",
        "X-Title": "OneClick Design Mode",
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: `App idea: ${prompt}\n\nDesign the main screen as a beautiful mobile prototype.` },
        ],
        temperature: 0.8,
        max_tokens: 8000,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      console.error("[design-prototype] OpenRouter error:", res.status, text);
      return new Response(JSON.stringify({ error: `Model error ${res.status}`, detail: text.slice(0, 500) }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await res.json();
    let html: string = data?.choices?.[0]?.message?.content ?? "";
    // Strip accidental markdown fences
    html = html.trim()
      .replace(/^```html\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```\s*$/i, "")
      .trim();
    if (!html.toLowerCase().includes("<!doctype") && !html.toLowerCase().includes("<html")) {
      return new Response(JSON.stringify({ error: "Model returned non-HTML output", preview: html.slice(0, 200) }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ html, model: MODEL }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[design-prototype] exception:", e);
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
