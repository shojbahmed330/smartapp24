// Plan Mode chat — discussion-only assistant.
// Uses Lovable AI Gateway. NEVER writes code; only discusses, plans, and
// gives advice based on the project context (files + chat history) the
// frontend forwards. Streams the reply as SSE.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

type ChatMsg = { role: "user" | "assistant" | "system"; content: string };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { message, history = [], files = [], projectName = "" } =
      (await req.json()) as {
        message: string;
        history?: ChatMsg[];
        files?: { path: string; content?: string }[];
        projectName?: string;
      };

    if (!message?.trim()) {
      return new Response(JSON.stringify({ error: "message required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) {
      return new Response(
        JSON.stringify({ error: "LOVABLE_API_KEY not configured" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // Build a compact project snapshot — paths only + a small sample of
    // important files so the planner has real context but doesn't blow the
    // token budget.
    const fileList = files
      .map((f) => `- ${f.path}`)
      .slice(0, 200)
      .join("\n");

    const systemPrompt = `You are **Plan Mode** — a senior product + engineering thinking partner for the user's project${projectName ? ` "${projectName}"` : ""}.

YOUR JOB:
- Discuss the project, brainstorm features, debate trade-offs.
- Help the user PLAN changes step-by-step before they switch to Agent mode to actually build.
- Answer questions about architecture, UX, data modeling, edge cases.
- Reference the project's actual files (listed below) when relevant.

STRICT RULES:
- **NEVER write or output any code.** No code blocks, no snippets, not even one-liners.
- If the user asks for code, politely redirect: "Switch to Agent mode and I'll build it." Then summarize the plan in plain language.
- No file edits, no commands, no SQL.
- Keep replies focused, concrete, and conversational. Use bullet lists and short paragraphs.
- Reply in the language the user writes in.

PROJECT FILES (${files.length} total):
${fileList || "(empty project)"}
`;

    const messages: ChatMsg[] = [
      { role: "system", content: systemPrompt },
      ...history.slice(-20),
      { role: "user", content: message },
    ];

    const upstream = await fetch(
      "https://ai.gateway.lovable.dev/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${LOVABLE_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "google/gemini-2.5-flash",
          messages,
          stream: true,
        }),
      },
    );

    if (!upstream.ok) {
      const text = await upstream.text();
      let msg = `AI gateway error (${upstream.status})`;
      if (upstream.status === 429) msg = "Rate limit reached — try again in a moment.";
      if (upstream.status === 402) msg = "AI credits exhausted. Add credits in Lovable Cloud settings.";
      return new Response(JSON.stringify({ error: msg, detail: text }), {
        status: upstream.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Pass-through SSE stream
    return new Response(upstream.body, {
      headers: {
        ...corsHeaders,
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: (err as Error)?.message ?? "unknown error" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
