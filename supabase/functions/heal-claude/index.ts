// Layer-2 heal: when the auto-heal loop is about to give up, this function
// asks Claude (via OpenRouter) to deeply review the suspected file using the
// runtime error context and returns a corrected full-file rewrite.
//
// Auth: requires a Supabase JWT (verify_jwt=true by default).
// The function verifies the user owns the project, loads the file from
// `project_files`, calls Claude, validates the response, and upserts the
// corrected content back. Frontend then refreshes the project to apply.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const GATEWAY = "https://openrouter.ai/api/v1/chat/completions";
const MODEL = "anthropic/claude-sonnet-4.6";

const SYSTEM_PROMPT = `You are an expert React + TypeScript + Vite mobile-app code reviewer.
You receive a single TSX/TS file that crashed the live preview at runtime, plus the runtime error and stack.

Your job: return ONLY the corrected full file content — no markdown, no fences, no explanation.

Hard rules:
- Keep the file's original intent, structure, and styling. Do NOT rewrite from scratch.
- Allowed imports ONLY: react, react-dom, lucide-react, framer-motion, and relative imports (./, ../).
- Forbidden: next/*, react-router*, react-native*, @supabase/*, axios, node built-ins, image URLs.
- Functional components only. Hooks at top level only.
- Balanced brackets, closed JSX tags, className/htmlFor, semicolons.
- Default-export the main component when the file is /src/App.tsx, /src/screens/* or /src/components/*.

RUNTIME SAFETY (this is the whole point — apply aggressively):
- Hook destructuring MUST have defaults:
    const { balance = 0, transactions = [], user = null } = useXxx()
- Array methods on uncertain values MUST be guarded:
    BAD: items.map(...)        GOOD: (items ?? []).map(...)
- Number methods on uncertain values MUST be guarded:
    BAD: balance.toFixed(2)    GOOD: (balance ?? 0).toFixed(2)
- .length on uncertain values MUST use optional chaining:
    BAD: items.length          GOOD: items?.length ?? 0
- Object property access MUST use optional chaining when the object can be null/undefined:
    BAD: user.name             GOOD: user?.name ?? ""
- Component props receiving uncertain data must default in the signature:
    BAD: function List({ items })   GOOD: function List({ items = [] })

Return the corrected file content as raw text. NOTHING ELSE.`;

function stripFences(raw: string): string {
  let s = raw.trim();
  const fence = s.match(/^```(?:tsx?|jsx?|typescript|javascript)?\s*\n([\s\S]*?)\n```$/);
  if (fence) s = fence[1];
  return s.trim();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY");

    if (!OPENROUTER_API_KEY) {
      return new Response(
        JSON.stringify({ error: "OPENROUTER_API_KEY not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing authorization" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Auth-scoped client to verify the user
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = userData.user.id;

    const body = await req.json().catch(() => ({}));
    const {
      projectId,
      filePath,
      errorMessage,
      errorStack,
      componentStack,
      errorLine,
      errorColumn,
    } = body ?? {};

    if (!projectId || !filePath) {
      return new Response(
        JSON.stringify({ error: "projectId and filePath required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Service-role client for project + file access (we already verified ownership next)
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: project, error: projErr } = await admin
      .from("projects")
      .select("id, user_id")
      .eq("id", projectId)
      .maybeSingle();
    if (projErr || !project) {
      return new Response(JSON.stringify({ error: "Project not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (project.user_id !== userId) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: fileRow, error: fileErr } = await admin
      .from("project_files")
      .select("id, content")
      .eq("project_id", projectId)
      .eq("path", filePath)
      .maybeSingle();
    if (fileErr || !fileRow) {
      return new Response(JSON.stringify({ error: `File not found: ${filePath}` }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const brokenContent = String(fileRow.content ?? "");
    if (brokenContent.length < 10) {
      return new Response(JSON.stringify({ error: "File too short to heal" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userMsg = `File: ${filePath}

Runtime error: ${errorMessage || "(no message)"}${errorLine ? ` (line ${errorLine}${errorColumn ? `, col ${errorColumn}` : ""})` : ""}

Stack trace:
${(errorStack || "(no stack)").slice(0, 2000)}

${componentStack ? `React component stack:\n${String(componentStack).slice(0, 1000)}\n\n` : ""}Broken file content:
\`\`\`tsx
${brokenContent}
\`\`\`

Return the corrected full file content as raw text. No fences, no explanation.`;

    const resp = await fetch(GATEWAY, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://lovable.dev",
        "X-Title": "Lovable Heal Layer 2",
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.1,
        max_tokens: 4000,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userMsg },
        ],
      }),
    });

    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      console.error(`[heal-claude] gateway ${resp.status}: ${txt.slice(0, 200)}`);
      if (resp.status === 429) {
        return new Response(JSON.stringify({ error: "Rate limited — try again in a moment." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (resp.status === 402) {
        return new Response(JSON.stringify({ error: "Heal credits exhausted." }), {
          status: 402,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: `Gateway error (${resp.status})` }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await resp.json();
    const raw: string | undefined = data?.choices?.[0]?.message?.content;
    if (!raw || typeof raw !== "string") {
      return new Response(JSON.stringify({ error: "Empty response from Claude" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const fixed = stripFences(raw);
    if (fixed.length < 20) {
      return new Response(JSON.stringify({ error: "Claude response too short" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (fixed === brokenContent) {
      return new Response(
        JSON.stringify({ error: "Claude returned identical content — no fix produced" }),
        { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Persist the corrected file
    const { error: updErr } = await admin
      .from("project_files")
      .update({ content: fixed, updated_at: new Date().toISOString() })
      .eq("project_id", projectId)
      .eq("path", filePath);
    if (updErr) {
      console.error(`[heal-claude] update failed:`, updErr);
      return new Response(JSON.stringify({ error: "Failed to save corrected file" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(
      JSON.stringify({
        success: true,
        path: filePath,
        bytesBefore: brokenContent.length,
        bytesAfter: fixed.length,
        content: fixed,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error(`[heal-claude] uncaught:`, err);
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
