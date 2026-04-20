// Lovable AI edge function — handles plan/generate/edit/chat modes
// Generates MOBILE-FIRST React apps that look and feel like native iOS/Android apps.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MOBILE_RULES = `
CRITICAL MOBILE APP RULES — the generated app MUST look and behave like a real native mobile app (iOS/Android), NOT a website:

1. Layout: Full-height viewport (100vh / 100dvh). Single-column, mobile-first. Max width 420px centered. NEVER use desktop layouts, sidebars, or wide grids.
2. Navigation: Use a fixed BOTTOM TAB BAR (4-5 icons) for primary nav, and a top app bar with title + back button. NO desktop navbar with horizontal links.
3. Components: Use mobile patterns — cards, list rows with chevrons, floating action buttons (FAB), bottom sheets, pull-to-refresh feel, segmented controls, swipeable cards.
4. Touch targets: Minimum 44x44px. Generous padding. Large tap areas.
5. Typography: System font stack ("-apple-system, BlinkMacSystemFont, 'SF Pro Display', Roboto, sans-serif"). Larger base size (16px+).
6. Safe areas: Add top padding for status bar (env(safe-area-inset-top) or 44px) and bottom padding for home indicator (34px).
7. Icons: Use lucide-react icons everywhere — they look native.
8. Animations: Smooth transitions with framer-motion (slide, fade) — feel snappy like a real app.
9. Colors: Pick a bold mobile-app palette (e.g., iOS-style with vibrant accents, or Material You). Use gradients on hero/cards.
10. State: Use useState for screen switching (simulate native navigation between Home / Search / Profile / Settings tabs).
11. NO web tropes: NO hero sections with "Get Started" CTAs, NO marketing landing pages, NO desktop footers, NO breadcrumbs.
12. Build a REAL app feature: todo list, notes, fitness tracker, recipe app, chat app, habit tracker, etc. — fully interactive with mock data.

The user must look at the preview and immediately think "this is a mobile app", not "this is a website".
`;

const SYSTEM_PROMPTS: Record<string, string> = {
  plan: `You are an expert MOBILE APP product architect. The user is building a NATIVE-FEELING mobile app (iOS/Android). Return a structured JSON plan via the "create_plan" tool.

Rules:
- Plan a MOBILE APP, not a website. Think iOS/Android app patterns.
- Screens should be mobile screens (Home, Search, Detail, Profile, Settings) — typically 4-6 screens connected by a bottom tab bar.
- Features should be mobile-app features (push-notification-style alerts, swipe gestures, camera/upload, offline cache, etc.).
- Data models should be simple and mobile-app appropriate.
- 4-7 features, 4-6 screens, 2-4 data models.
- Summary should describe it as a mobile app.`,

  generate: `You are an expert React + Tailwind mobile-app engineer. Generate a complete MOBILE APP codebase using the "generate_files" tool.

${MOBILE_RULES}

Tech: React 18 + TypeScript + inline styles OR Tailwind-style className via plain CSS. The Sandpack runtime is "react-ts" — use ONLY: react, react-dom, lucide-react, framer-motion. Do NOT import other packages.

Files to generate (5-9 files):
- /src/App.tsx — main app shell with bottom tab navigation, screen routing via useState
- /src/screens/HomeScreen.tsx, SearchScreen.tsx, ProfileScreen.tsx, etc.
- /src/components/BottomTabBar.tsx — fixed bottom tab bar
- /src/components/TopBar.tsx — mobile app top bar
- /src/components/Card.tsx or list components
- /src/styles.css — mobile-first global styles with safe areas, system font, no-scroll-bounce

Every file must be COMPLETE, production-ready code that runs in Sandpack react-ts template. App must be fully functional with mock data and real interactions.`,

  edit: `You are an expert React mobile-app engineer. The user wants to modify their existing mobile app. Given the current files, propose the minimal set of file updates via the "generate_files" tool. Only return files that need to change. PRESERVE the mobile-app feel (bottom tabs, mobile layout, native patterns) — never convert it to a website.`,

  chat: `You are a helpful mobile-app coding assistant. Answer the user's question about their mobile app project clearly using markdown.`,
};

const PLAN_TOOL = {
  type: "function",
  function: {
    name: "create_plan",
    description: "Return a structured mobile app plan",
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
        summary: { type: "string", description: "Short markdown summary describing the mobile app" },
      },
      required: ["appName", "description", "features", "screens", "dataModels", "summary"],
    },
  },
};

const FILES_TOOL = {
  type: "function",
  function: {
    name: "generate_files",
    description: "Return generated/updated mobile-app project files",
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
      const planCtx = plan
        ? `Approved plan:\n${JSON.stringify(plan, null, 2)}`
        : "No plan provided — infer a sensible mobile app from the user message.";
      const filesCtx =
        files && files.length > 0
          ? `Current files:\n${files.map((f: any) => `--- ${f.path} ---\n${f.content}`).join("\n\n")}`
          : "No existing files yet.";
      messages.push({ role: "system", content: `${planCtx}\n\n${filesCtx}` });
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
