// Per-project memory: persistent "lessons learned" pulled into every prompt.
// Solves the "I said dark theme 5 times, AI still gives light" class of bug.
//
// Two halves:
//   1. loadProjectMemory(projectId, authHeader) → markdown block to inject into the system prompt.
//   2. extractAndSaveLessons(projectId, userMessage, authHeader, apiKey)
//      → lightweight LLM call that finds preferences/corrections/rules in the user
//        message and upserts them into project_memory. Fire-and-forget; never blocks
//        the main response. Hard cap of ~20 entries per project (oldest pruned).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { GATEWAY } from "./config.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

function getServiceClient() {
  if (!SUPABASE_URL || !SERVICE_KEY) return null;
  return createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
}

// Read the user's id from the JWT in authHeader (no DB call).
function userIdFromJwt(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const m = authHeader.match(/Bearer\s+(.+)/i);
  if (!m) return null;
  try {
    const parts = m[1].split(".");
    if (parts.length < 2) return null;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.sub || null;
  } catch {
    return null;
  }
}

export interface MemoryEntry {
  category: string;
  content: string;
  weight: number;
}

export async function loadProjectMemory(
  projectId: string | null,
  _authHeader: string | null,
): Promise<MemoryEntry[]> {
  if (!projectId) return [];
  const sb = getServiceClient();
  if (!sb) return [];
  try {
    const { data } = await sb
      .from("project_memory")
      .select("category, content, weight")
      .eq("project_id", projectId)
      .order("weight", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(20);
    return (data as MemoryEntry[]) || [];
  } catch {
    return [];
  }
}

export function renderMemoryForPrompt(entries: MemoryEntry[]): string {
  if (entries.length === 0) return "";
  const grouped: Record<string, string[]> = {};
  for (const e of entries) {
    (grouped[e.category] ||= []).push(e.content);
  }
  const lines: string[] = [];
  lines.push("\n═══ PROJECT MEMORY (lessons from previous turns — RESPECT THESE) ═══\n");
  for (const [cat, items] of Object.entries(grouped)) {
    lines.push(`\n**${cat}:**`);
    for (const it of items) lines.push(`  • ${it}`);
  }
  lines.push("\n═══ END PROJECT MEMORY ═══\n");
  return lines.join("\n");
}

// Lightweight extractor — single tool call to a fast model.
// Categories: design, preference, constraint, feature, correction.
const EXTRACT_TOOL = {
  type: "function" as const,
  function: {
    name: "save_lessons",
    description: "Extract durable preferences/rules/corrections from the user message that should be remembered for future turns of THIS project. Skip one-off requests.",
    parameters: {
      type: "object",
      properties: {
        lessons: {
          type: "array",
          items: {
            type: "object",
            properties: {
              category: {
                type: "string",
                enum: ["design", "preference", "constraint", "feature", "correction"],
                description: "design = colors/fonts/layout. preference = how user wants things done. constraint = forbidden things. feature = required behavior. correction = user explicitly fixing AI mistake.",
              },
              content: {
                type: "string",
                description: "Single short rule. <120 chars. Imperative. e.g. 'Use dark theme by default'. NO meta-commentary.",
              },
              weight: {
                type: "integer",
                minimum: 1,
                maximum: 5,
                description: "1=mild, 3=normal, 5=user explicitly corrected/repeated. Corrections always get 5.",
              },
            },
            required: ["category", "content", "weight"],
          },
        },
      },
      required: ["lessons"],
    },
  },
};

const EXTRACTION_SYSTEM = `You read a single user message to an AI app builder and extract DURABLE preferences/rules to remember for later turns of this project.

EXTRACT:
- Explicit preferences: "use dark theme", "always use Tailwind", "Bengali language", "make it minimal"
- Constraints/forbids: "don't use modal dialogs", "no purple", "no auth"
- Corrections of AI: "I told you to use X", "again, dark mode", "stop adding Y"
- Architecture/feature rules: "all forms must validate inline", "use react-query for fetching"

DO NOT EXTRACT:
- One-off code asks ("add a button to homepage")
- Bug reports / fix requests
- Questions
- Generic praise/complaints

If nothing durable, return {"lessons": []}.`;

async function callExtractor(apiKey: string, userMessage: string): Promise<any[]> {
  try {
    const r = await fetch(GATEWAY, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://lovable.dev",
        "X-Title": "Lovable Memory Extractor",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash-lite",
        temperature: 0.1,
        messages: [
          { role: "system", content: EXTRACTION_SYSTEM },
          { role: "user", content: userMessage.slice(0, 4000) },
        ],
        tools: [EXTRACT_TOOL],
        tool_choice: { type: "function", function: { name: "save_lessons" } },
      }),
    });
    if (!r.ok) return [];
    const j = await r.json();
    const tc = j?.choices?.[0]?.message?.tool_calls?.[0];
    if (!tc?.function?.arguments) return [];
    const args = JSON.parse(tc.function.arguments);
    return Array.isArray(args.lessons) ? args.lessons : [];
  } catch {
    return [];
  }
}

// (cost) Pre-filter: only call the extractor LLM when the user message
// actually contains preference-signal vocabulary. Plain bug reports / "add a
// button" / "fix this" requests almost never carry durable preferences and
// were paying for an LLM call per turn for nothing.
const PREFERENCE_SIGNALS = /\b(always|never|prefer|don'?t|stop|again|told you|must|should|use only|only use|dark|light|theme|color|colour|font|language|bangla|bengali|english|minimal|brand|tailwind|react-query|supabase|no auth|require auth|require login|forbid|forbidden|disable|enable|in (bn|bengali|bangla|english))\b/i;

function shouldRunExtractor(msg: string): boolean {
  if (msg.trim().length < 8) return false;
  // Definitely run if the user is correcting / repeating themselves
  if (/\b(again|told you|i said|i asked|repeat(ed)?ly)\b/i.test(msg)) return true;
  // Otherwise require at least one preference signal word
  return PREFERENCE_SIGNALS.test(msg);
}

export async function extractAndSaveLessons(
  projectId: string | null,
  userMessage: string,
  authHeader: string | null,
  apiKey: string,
): Promise<void> {
  if (!projectId || !apiKey) return;
  if (!shouldRunExtractor(userMessage)) return;
  const userId = userIdFromJwt(authHeader);
  if (!userId) return;
  const sb = getServiceClient();
  if (!sb) return;

  const lessons = await callExtractor(apiKey, userMessage);
  if (lessons.length === 0) return;

  // Upsert each lesson. Unique on (project_id, lower(content)) → corrections
  // bump weight instead of duplicating.
  for (const l of lessons) {
    if (!l?.content || typeof l.content !== "string") continue;
    const content = l.content.trim().slice(0, 200);
    if (!content) continue;
    const category = ["design", "preference", "constraint", "feature", "correction"].includes(l.category)
      ? l.category
      : "preference";
    const weight = Math.min(5, Math.max(1, Number(l.weight) || 3));
    try {
      // Try insert; on conflict, increment weight.
      const { error } = await sb.from("project_memory").insert({
        project_id: projectId,
        user_id: userId,
        category,
        content,
        source: "auto",
        weight,
      });
      if (error && /duplicate|unique/i.test(error.message)) {
        // Bump weight on existing row.
        const { data: existing } = await sb
          .from("project_memory")
          .select("id, weight")
          .eq("project_id", projectId)
          .ilike("content", content)
          .maybeSingle();
        if (existing) {
          await sb.from("project_memory")
            .update({ weight: Math.min(5, ((existing as any).weight || 1) + 1) })
            .eq("id", (existing as any).id);
        }
      }
    } catch {
      // best-effort
    }
  }

  // Prune: keep top 20 by weight desc, then updated_at desc.
  try {
    const { data: keep } = await sb
      .from("project_memory")
      .select("id")
      .eq("project_id", projectId)
      .order("weight", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(20);
    if (keep && keep.length === 20) {
      const keepIds = keep.map((r: any) => r.id);
      await sb.from("project_memory")
        .delete()
        .eq("project_id", projectId)
        .not("id", "in", `(${keepIds.map((id) => `"${id}"`).join(",")})`);
    }
  } catch {
    // best-effort
  }
}
