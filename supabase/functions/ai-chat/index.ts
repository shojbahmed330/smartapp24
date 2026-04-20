// Lovable AI edge function — handles plan/generate/edit/chat modes
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SYSTEM_PROMPTS: Record<string, string> = {
  plan: `You are an expert product architect. Given a user's app idea, return a structured JSON plan via the "create_plan" tool. Include 5-8 features, 3-6 screens, 2-5 data models. Be concise and practical.`,
  generate: `You are an expert React/TypeScript engineer. Given an approved plan, generate a complete starter codebase using the "generate_files" tool. Use React + Vite + Tailwind. Create 4-8 files including App.tsx, pages, and components. Each file must be production-ready code.`,
  edit: `You are an expert React engineer. The user wants to modify their existing project. Given the current files, propose the minimal set of file updates via the "generate_files" tool. Only return files that need to change.`,
  chat: `You are a helpful AI coding assistant. Answer the user's question about their project clearly and concisely using markdown.`,
};

const PLAN_TOOL = {
  type: "function",
  function: {
    name: "create_plan",
    description: "Return a structured project plan",
    parameters: {
      type: "object",
      properties: {
        appName: { type: "string" },
        description: { type: "string" },
        features: { type: "array", items: { type: "string" } },
        screens: {
          type: "array",
          items: {
            type: "object",
            properties: { name: { type: "string" }, description: { type: "string" } },
            required: ["name", "description"],
          },
        },
        dataModels: {
          type: "array",
          items: {
            type: "object",
            properties: { name: { type: "string" }, fields: { type: "array", items: { type: "string" } } },
            required: ["name", "fields"],
          },
        },
        summary: { type: "string", description: "Short markdown summary for the chat" },
      },
      required: ["appName", "description", "features", "screens", "dataModels", "summary"],
    },
  },
};

const FILES_TOOL = {
  type: "function",
  function: {
    name: "generate_files",
    description: "Return generated/updated project files",
    parameters: {
      type: "object",
      properties: {
        files: {
          type: "array",
          items: {
            type: "object",
            properties: { path: { type: "string" }, content: { type: "string" } },
            required: ["path", "content"],
          },
        },
        summary: { type: "string", description: "Markdown summary of what was built" },
      },
      required: ["files", "summary"],
    },
  },
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { mode, userMessage, plan, files } = await req.json();
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const systemPrompt = SYSTEM_PROMPTS[mode] || SYSTEM_PROMPTS.chat;
    const messages: any[] = [{ role: "system", content: systemPrompt }];

    if (mode === "generate" || mode === "edit") {
      const ctx = `Current plan: ${JSON.stringify(plan || {})}\n\nCurrent files: ${(files || [])
        .map((f: any) => `--- ${f.path} ---\n${f.content}`)
        .join("\n\n")}`;
      messages.push({ role: "system", content: ctx });
    }
    messages.push({ role: "user", content: userMessage });

    const body: any = {
      model: "google/gemini-2.5-flash",
      messages,
    };

    if (mode === "plan") {
      body.tools = [PLAN_TOOL];
      body.tool_choice = { type: "function", function: { name: "create_plan" } };
    } else if (mode === "generate" || mode === "edit") {
      body.tools = [FILES_TOOL];
      body.tool_choice = { type: "function", function: { name: "generate_files" } };
    }

    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (response.status === 429) {
      return new Response(JSON.stringify({ error: "Rate limit reached. Please wait a moment." }), {
        status: 429,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (response.status === 402) {
      return new Response(JSON.stringify({ error: "AI credits exhausted. Top up your Lovable workspace." }), {
        status: 402,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!response.ok) {
      const t = await response.text();
      console.error("AI gateway error:", response.status, t);
      return new Response(JSON.stringify({ error: "AI gateway error" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await response.json();
    const choice = data.choices?.[0];
    const toolCall = choice?.message?.tool_calls?.[0];

    let result: any = { text: choice?.message?.content || "" };

    if (toolCall) {
      try {
        const args = JSON.parse(toolCall.function.arguments);
        result.text = args.summary || result.text || "Done.";
        if (toolCall.function.name === "create_plan") {
          result.plan = {
            appName: args.appName,
            description: args.description,
            features: args.features,
            screens: args.screens,
            dataModels: args.dataModels,
            approved: false,
          };
        } else if (toolCall.function.name === "generate_files") {
          result.files = args.files;
        }
      } catch (e) {
        console.error("tool args parse error", e);
      }
    }

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("ai-chat error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
