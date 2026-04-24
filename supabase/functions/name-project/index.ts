// Generates a short, friendly project name (2-4 words, ~30 chars max)
// from a user prompt using Lovable AI Gateway.
// Falls back gracefully on error — caller should use local heuristic.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SYSTEM_PROMPT = `You name software projects.

Given a user's app idea (any language), return ONE short, memorable project name.

Rules:
- 2 to 4 words, Title Case
- Max 30 characters total
- Friendly, modern, brandable (e.g. "Aurora Weather", "Pulse Music", "Mood Social Hub")
- NO quotes, NO punctuation except spaces
- NO generic words alone like "App", "Project", "Website"
- Reflect the actual domain/idea (weather, music, chat, finance, etc.)
- If the idea is unclear, invent a tasteful brand-style name

Reply with ONLY the name. No explanation.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { prompt } = await req.json();
    const text = String(prompt ?? "").trim().slice(0, 800);

    if (!text) {
      return json({ name: null, reason: "empty" });
    }

    const apiKey = Deno.env.get("LOVABLE_API_KEY");
    if (!apiKey) return json({ name: null, reason: "no-key" });

    const resp = await fetch(
      "https://ai.gateway.lovable.dev/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "openai/gpt-5-mini",
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: text },
          ],
        }),
      },
    );

    if (!resp.ok) {
      const t = await resp.text().catch(() => "");
      console.error("name-project gateway error", resp.status, t);
      if (resp.status === 429) {
        return json({ name: null, reason: "rate-limit" }, 200);
      }
      if (resp.status === 402) {
        return json({ name: null, reason: "credits" }, 200);
      }
      return json({ name: null, reason: "gateway-error" }, 200);
    }

    const data = await resp.json();
    let name = String(data?.choices?.[0]?.message?.content ?? "").trim();

    // Sanitize: strip quotes/markdown, collapse whitespace, cap length.
    name = name
      .replace(/^[\s"'`*_#>-]+|[\s"'`*_#>-]+$/g, "")
      .replace(/[\r\n].*/s, "")
      .replace(/\s+/g, " ")
      .slice(0, 40);

    if (!name) return json({ name: null, reason: "empty-output" });

    return json({ name });
  } catch (e) {
    console.error("name-project error", e);
    return json({ name: null, reason: "exception" }, 200);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
