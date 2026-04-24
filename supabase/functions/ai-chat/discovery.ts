// Agent-style DISCOVERY step that runs BEFORE plan_files in build mode.
//
// Why this exists:
//   The planner historically saw only file PATHS + auto-generated SUMMARIES,
//   not real source. So requests like "Settings page full implement koro"
//   couldn't tell whether Settings.tsx already existed or what shape it had,
//   and often ended up creating duplicate/conflicting files.
//
// What it does:
//   Runs a small tool-calling loop (max N iterations) where the AI can call
//     • list_files   → see all paths
//     • read_file    → fetch full contents of a specific file
//     • search_files → grep for a literal string across the project
//     • finish_discovery → exit the loop and proceed to planning
//
//   When done, returns the list of files whose FULL contents should replace
//   the summary-only entries before the regular planner runs. The planner
//   prompt then sees real code for the relevant files instead of a summary.
//
// Cost guard:
//   - Max 4 iterations.
//   - Max 6 read_file calls total.
//   - search_files capped at 20 hits per call.
//   - Each tool result truncated.
//
// This module is deliberately self-contained — it doesn't touch the existing
// planFileList / inline planner code, so it's a low-risk addition.

import { MODEL } from "./config.ts";
import { callGateway } from "./gateway.ts";
import {
  READ_FILE_TOOL,
  LIST_FILES_TOOL,
  SEARCH_FILES_TOOL,
  FINISH_DISCOVERY_TOOL,
} from "./tools.ts";

const MAX_ITERATIONS = 4;
const MAX_READS = 6;
const MAX_FILE_BYTES = 12_000;
const MAX_SEARCH_HITS = 20;

export type DiscoveryFile = { path: string; content: string };

export interface DiscoveryResult {
  /** Paths the AI explicitly read during discovery. Used to hydrate files
   *  array with FULL contents (replacing summaries) before planning. */
  readPaths: Set<string>;
  /** Short note from the AI summarising what it learned. Empty if loop
   *  finished without finish_discovery. */
  summary: string;
  /** Number of iterations actually consumed (for status events). */
  iterations: number;
}

const EMPTY: DiscoveryResult = { readPaths: new Set(), summary: "", iterations: 0 };

/**
 * Decide whether discovery is worth running.
 *
 * Skip when:
 *   - No existing files (nothing to discover).
 *   - "generate" mode with empty project.
 *   - Pure resume requests (the resume planner already has its own logic).
 *
 * Run when:
 *   - Edit mode with existing files AND the user mentions a surface
 *     (page/screen/component/feature) — these are the cases that need to
 *     see real code before planning.
 */
export function shouldRunDiscovery(opts: {
  mode: string;
  userMessage: string;
  existingPaths: string[];
  isResume: boolean;
}): boolean {
  if (opts.existingPaths.length === 0) return false;
  if (opts.isResume) return false;
  if (opts.mode !== "edit") return false;
  // Trigger on any "surface" word — page/screen/component/feature/section/tab/
  // dialog/modal/sheet/drawer/route/view/module — OR explicit verbs that imply
  // touching existing code: implement/add/update/fix/change/improve/refactor/
  // make + Bangla equivalents.
  const surfaceRe = /\b(page|screen|view|section|tab|feature|component|module|dialog|modal|sheet|drawer|route|widget)\b/i;
  const verbRe = /\b(implement|add|update|fix|change|improve|refactor|make|build|extend|enhance|edit|modify|rebuild|redo|polish|tweak|banao|baniye|toiri|koro|kor|hobe|edit\s+kor|update\s+kor|fix\s+kor)\b/i;
  return surfaceRe.test(opts.userMessage) || verbRe.test(opts.userMessage);
}

/** Truncate file contents for tool responses so we don't blow the window. */
function truncate(content: string, max = MAX_FILE_BYTES): { text: string; truncated: boolean } {
  if (content.length <= max) return { text: content, truncated: false };
  return {
    text: content.slice(0, max) + `\n\n/* …truncated, ${content.length - max} more chars… */`,
    truncated: true,
  };
}

/** Literal, case-insensitive grep across files. Returns at most MAX_SEARCH_HITS rows. */
function searchFiles(files: DiscoveryFile[], query: string, maxResults: number) {
  const q = query.toLowerCase();
  const hits: { path: string; line: number; preview: string }[] = [];
  for (const f of files) {
    const lines = f.content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(q)) {
        hits.push({
          path: f.path,
          line: i + 1,
          preview: lines[i].trim().slice(0, 200),
        });
        if (hits.length >= maxResults) return hits;
      }
    }
  }
  return hits;
}

const SYSTEM_PROMPT = `You are about to plan code changes for a user's app. BEFORE planning, you have a brief DISCOVERY phase.

Your goal: gather just enough context so the upcoming plan_files call is accurate.

Available tools:
  • list_files() — list every existing file path
  • read_file(path) — read the FULL contents of one file (use sparingly: max 6 reads)
  • search_files(query) — case-insensitive literal search across all files
  • finish_discovery(reason) — call this AS SOON AS you have enough context

Rules:
  • Read ONLY files that are clearly relevant to the user's request. Do NOT read every file.
  • Prefer search_files when you don't know which file owns a feature.
  • Stop early. If the request is "implement Settings page" and you've read the settings file + its parent (App.tsx / router), call finish_discovery.
  • You have at most 4 tool-call rounds. Use them wisely.
  • Do NOT write code in this phase. Do NOT propose a plan. Discovery only.

When you call finish_discovery, write a 1-sentence reason like:
  "Settings.tsx exists with profile + theme sections; need to add notifications + account deletion."`;

export async function runDiscovery(opts: {
  userMessage: string;
  files: DiscoveryFile[];
  existingPaths: string[];
  apiKey: string;
  send: (event: any) => void;
}): Promise<DiscoveryResult> {
  const { userMessage, files, existingPaths, apiKey, send } = opts;

  if (existingPaths.length === 0) return EMPTY;

  const fileMap = new Map(files.map((f) => [f.path, f.content]));
  const readPaths = new Set<string>();

  // Conversation history for the discovery loop.
  const messages: any[] = [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "user",
      content:
        `User request: ${userMessage}\n\n` +
        `Project has ${existingPaths.length} files. Sample paths:\n` +
        existingPaths.slice(0, 30).map((p) => `  - ${p}`).join("\n") +
        (existingPaths.length > 30 ? `\n  …and ${existingPaths.length - 30} more (use list_files to see all).` : "") +
        `\n\nExplore as needed, then call finish_discovery.`,
    },
  ];

  send({ type: "status", message: "🔎 Exploring relevant files before planning..." });

  let summary = "";
  let iterations = 0;

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    iterations = i + 1;

    const tools: any[] = [LIST_FILES_TOOL, READ_FILE_TOOL, SEARCH_FILES_TOOL, FINISH_DISCOVERY_TOOL];
    // After max reads are spent, drop read_file from the tool list to nudge
    // the AI toward finish_discovery.
    const filteredTools = readPaths.size >= MAX_READS
      ? tools.filter((t) => t.function.name !== "read_file")
      : tools;

    let resp: Response;
    try {
      resp = await callGateway(apiKey, {
        model: MODEL,
        temperature: 0.1,
        messages,
        tools: filteredTools,
        tool_choice: "auto",
        __noCache: true,
      });
    } catch (e) {
      console.error("[discovery] gateway error", e);
      break;
    }

    if (!resp.ok) {
      console.error("[discovery] gateway non-ok", resp.status);
      break;
    }

    const data = await resp.json();
    const msg = data?.choices?.[0]?.message;
    if (!msg) break;

    const toolCalls = msg.tool_calls || [];
    if (toolCalls.length === 0) {
      // No tool calls — assume done.
      break;
    }

    // Push assistant msg to history (required for tool-call continuity).
    messages.push({
      role: "assistant",
      content: msg.content || "",
      tool_calls: toolCalls,
    });

    let finishCalled = false;

    for (const call of toolCalls) {
      const name = call.function?.name;
      let args: any = {};
      try {
        args = JSON.parse(call.function?.arguments || "{}");
      } catch {
        /* ignore */
      }

      let toolResult: any;

      if (name === "list_files") {
        toolResult = { paths: existingPaths };
      } else if (name === "read_file") {
        const path = String(args.path || "").trim();
        if (!path) {
          toolResult = { error: "Missing path." };
        } else if (!fileMap.has(path)) {
          // Try a loose match on basename so the AI doesn't get stuck on
          // wrong slashes / casing.
          const basename = path.split("/").pop()?.toLowerCase() ?? "";
          const fallback = existingPaths.find((p) => p.toLowerCase().endsWith("/" + basename) || p.toLowerCase() === path.toLowerCase());
          if (fallback) {
            const { text, truncated } = truncate(fileMap.get(fallback) || "");
            readPaths.add(fallback);
            toolResult = { path: fallback, content: text, truncated, note: `Resolved '${path}' to '${fallback}'` };
            send({ type: "status", message: `📄 Reading ${fallback.split("/").pop()}...` });
          } else {
            toolResult = { error: `No such file: ${path}. Try list_files first.` };
          }
        } else {
          const { text, truncated } = truncate(fileMap.get(path) || "");
          readPaths.add(path);
          toolResult = { path, content: text, truncated };
          send({ type: "status", message: `📄 Reading ${path.split("/").pop()}...` });
        }
      } else if (name === "search_files") {
        const query = String(args.query || "").trim();
        const max = Math.min(Number(args.max_results) || MAX_SEARCH_HITS, MAX_SEARCH_HITS);
        if (query.length < 2 || query.length > 80) {
          toolResult = { error: "Query must be 2-80 chars." };
        } else {
          const hits = searchFiles(files, query, max);
          toolResult = { query, hits, total: hits.length };
          send({ type: "status", message: `🔎 Searching for "${query.slice(0, 40)}"...` });
        }
      } else if (name === "finish_discovery") {
        summary = String(args.reason || "").trim();
        finishCalled = true;
        toolResult = { ok: true };
      } else {
        toolResult = { error: `Unknown tool: ${name}` };
      }

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(toolResult),
      });
    }

    if (finishCalled) break;
  }

  if (readPaths.size > 0) {
    send({
      type: "status",
      message: `✅ Discovery done — read ${readPaths.size} file${readPaths.size === 1 ? "" : "s"}${summary ? `: ${summary}` : ""}`,
    });
  }

  return { readPaths, summary, iterations };
}
