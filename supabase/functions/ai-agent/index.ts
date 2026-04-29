// ═══════════════════════════════════════════════════════════════════════════
// AI AGENT — Lovable-style agentic loop
// ═══════════════════════════════════════════════════════════════════════════
// This is the SOLE AI build pipeline. It runs an AGENT LOOP:
//   1. Send user message + system prompt + tool schemas to LLM
//   2. LLM responds with text and/or tool calls
//   3. We execute tools server-side (read_file, write_file, ask_user, etc.)
//   4. Send tool results back to LLM
//   5. LLM continues thinking; loop until LLM returns no more tool calls
//
// The frontend SSE stream emits structured events:
//   { type: "thinking", text }       — assistant reasoning text chunk
//   { type: "tool_call", id, name, args }  — agent invoked a tool
//   { type: "tool_result", id, result }    — tool finished
//   { type: "ask_user", id, question, options }  — agent needs user input
//   { type: "file_changed", path, action } — convenience event for UI
//   { type: "done", summary }        — loop finished
//   { type: "error", message }
// ═══════════════════════════════════════════════════════════════════════════

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  matchDomainByKeyword,
  classifyDomainWithLLM,
  renderDomainHint,
  DOMAINS,
  type DomainTemplate,
} from "./domains.ts";
import {
  renderDomainSnippetIndex,
  getSnippetByName,
  listSnippetNamesForDomain,
} from "./snippets.ts";

// ── Phase 1 refactor: shared modules ─────────────────────────────────────
// CORS, configuration constants, system prompts, and the multimodal user
// message helper now live in dedicated sibling files. This keeps index.ts
// focused on the agent loop + tool execution. See:
//   ./cors.ts      — corsHeaders
//   ./config.ts    — GATEWAY, DEFAULT_MODEL, timeouts, loop caps
//   ./prompts.ts   — PROMPT_* sections + buildSystemPrompt + AGENT_SYSTEM_PROMPT
//   ./messages.ts  — buildUserMessage (multimodal text+image content)
import { corsHeaders } from "./cors.ts";
import {
  GATEWAY,
  DEFAULT_MODEL,
  GROK_FALLBACK_MODEL,
  MAX_LOOP_ITERATIONS,
  LLM_STREAM_IDLE_HEARTBEAT_MS,
  LLM_STREAM_BODY_TIMEOUT_MS,
  LLM_FIRST_EVENT_TIMEOUT_MS,
  LLM_NEXT_EVENT_TIMEOUT_MS,
  LLM_IDLE_NOTICE_MS,
  MAX_AUTO_HEAL,
} from "./config.ts";
import {
  PROMPT_CORE,
  PROMPT_MEMORY_RULES,
  PROMPT_WORKFLOW,
  PROMPT_SCRATCH_BUILD,
  PROMPT_EDIT_EXISTING,
  PROMPT_MULTIMODAL_RESEARCH,
  PROMPT_FINAL_FORMAT,
  AGENT_SYSTEM_PROMPT,
  buildSystemPrompt,
} from "./prompts.ts";
import { buildUserMessage } from "./messages.ts";

// ═══════════════════════════════════════════════════════════════════════════
// TOOL DEFINITIONS — moved to ./tools/registry.ts (Phase 2 refactor)
// ───────────────────────────────────────────────────────────────────────────
// The full JSON-schema array (~790 lines) was extracted to keep this file
// focused on agent-loop + execution logic. The execTool switch below still
// owns the runtime behaviour for each tool name.
// ═══════════════════════════════════════════════════════════════════════════
import { TOOLS } from "./tools/registry.ts";

// ═══════════════════════════════════════════════════════════════════════════
// VALIDATION / AUTO-FIX / QUALITY GATES — split modules (Phase 3a.5)
// ───────────────────────────────────────────────────────────────────────────
//   ./types.ts                 — ToolContext, ValidationIssue, GateFinding/Result, AutoFix
//   ./validation/parsers.ts    — low-level parsers + structural scrubbers (FORBIDDEN_IMPORT_PATTERNS, etc.)
//   ./validation/checks.ts     — validateFile, validateProject (high-level validators)
//   ./autofix.ts               — LUCIDE_ICONS, REACT_NAMED, autoFixFile, autoFixBatch
//   ./quality-gates.ts         — lint, a11y, security, tests, runAllQualityGates, classifyRuntimeError
// ═══════════════════════════════════════════════════════════════════════════
import type { ToolContext, ValidationIssue, GateFinding, GateResult, AutoFix } from "./types.ts";
import {
  FORBIDDEN_IMPORT_PATTERNS,
  ALLOWED_BARE_PACKAGES,
  RUNTIME_SAFETY_PATTERNS,
  SAFE_GLOBAL_NAMES,
  extractImports,
  normalizePath,
  resolveRelativeImport,
  stripStringsAndComments,
  bracketDelta,
  jsxTagDelta,
  requiresDefaultExport,
  isComponentFile,
  scanRuntimeSafety,
  fileExports,
  parseImportNames,
} from "./validation/parsers.ts";
import { validateFile, validateProject } from "./validation/checks.ts";
import {
  LUCIDE_ICONS,
  REACT_NAMED,
  findUsedComponentIdents,
  findUsedBareIdents,
  parseImportMap,
  upsertImport,
  resolveAliasToRelative,
  relativizePath,
  inferDefaultExportIdent,
  autoFixFile,
  autoFixBatch,
} from "./autofix.ts";
import {
  lintFile,
  a11yScanFile,
  runSecurityAudit,
  runTestsGate,
  runLintGate,
  runA11yGate,
  runAllQualityGates,
  classifyRuntimeError,
} from "./quality-gates.ts";

// ═══════════════════════════════════════════════════════════════════════════
// TOOL EXECUTORS — moved to ./tools/exec/* (Phase 3b refactor)
// ───────────────────────────────────────────────────────────────────────────
// The 1,460-line `execTool` switch has been split into 10 category files
// under `tools/exec/`, each one mirroring its schema sibling under
// `tools/schemas/`. The dispatcher in `tools/exec/index.ts` exposes a
// drop-in `execTool(name, args, ctx, callId)` function.
// ═══════════════════════════════════════════════════════════════════════════
import { execTool } from "./tools/exec/index.ts";

// ═══════════════════════════════════════════════════════════════════════════
// LLM gateway helper
// ═══════════════════════════════════════════════════════════════════════════
// ── Tool subset selection (Priority 1 token optimisation) ────────────────
// Each tool is tagged with a "category". Based on the user's intent + the
// current iteration, we send only the relevant subset to the LLM. This
// trims ~1,500 tokens/iteration vs. always sending all 17 tools.
//
//   core         → always sent (read/write/bulk-write/edit/list_files, write_memory)
//   search       → grep_files (search_files dropped, redundant)
//   memory_read  → read_memory, list_memory (sent on iter 0 only)
//   interactive  → ask_user (only when request is ambiguous)
//   verify       → run_typecheck, validate_files (after iter ≥ 2 OR files changed)
//   debug        → read_console_logs (only on bug/error intent)
//   backend      → db_migration, deploy_edge_function (only on backend intent)
//   deps         → add_dependency (only on dep intent)
//   destructive  → delete_file (only on cleanup/refactor intent)
const TOOL_CATEGORY: Record<string, string> = {
  read_file: "core",
  write_file: "core",
  bulk_write_files: "core",
  edit_file: "core",
  list_files: "core",
  write_memory: "core",
  grep_files: "search",
  search_files: "search_alt",
  read_memory: "memory_read",
  list_memory: "memory_read",
  ask_user: "interactive",
  // Phase 11 — richer interaction
  request_file_upload: "interactive",
  request_confirmation: "interactive",
  report_progress: "core",
  run_typecheck: "verify",
  validate_files: "verify",
  auto_fix_file: "verify",
  read_console_logs: "debug",
  db_migration: "backend",
  deploy_edge_function: "backend",
  add_dependency: "deps",
  delete_file: "destructive",
  get_snippet: "snippet",
  // Phase 2 — research/external & ops tools
  web_search: "research",
  fetch_url: "research",
  lookup_npm_package: "research",
  read_attachment: "core",
  read_network_requests: "debug",
  list_secrets: "backend",
  generate_image: "assets",
  read_edge_function_logs: "debug",
  // Phase 5 — database integration tools
  list_tables: "backend",
  introspect_schema: "backend",
  read_query: "backend",
  suggest_rls_policy: "backend",
  // Phase 6 — backend awareness
  request_secret: "backend",
  delete_secret: "backend",
  list_edge_functions: "backend",
  invoke_edge_function: "backend",
  // Phase 10 — Quality Gates
  run_quality_gates: "verify",
  code_quality_lint: "verify",
  accessibility_scan: "verify",
  security_audit: "verify",
  run_tests: "verify",
};

type Intent = {
  backend: boolean;
  deps: boolean;
  debug: boolean;
  destructive: boolean;
  ambiguous: boolean;
  uiOnly: boolean;
  research: boolean;
  assets: boolean;
};

function classifyIntent(message: string): Intent {
  const m = (message || "").toLowerCase();
  const backend = /\b(database|table|column|sql|migration|rls|policy|trigger|edge\s*function|webhook|api\s*key|auth|signup|login|server[-\s]?side|supabase\s+(table|function)|secret|env\s*var)\b/.test(m);
  const deps = /\b(install|add)\s+(?:a\s+)?(?:npm\s+|the\s+)?(?:package|library|dep(?:endency)?)|\bpackage\.json\b|\bnpm\s+install\b/.test(m);
  const debug = /\b(error|bug|broken|crash|blank\s*screen|not\s*working|fix\s+(?:the|this)|console|undefined|cannot\s+read|stack\s*trace|network|fetch\s*fail|cors|404|500)\b/.test(m);
  const destructive = /\b(delete|remove|drop)\s+(?:the\s+)?(?:file|component|page|screen)\b/.test(m);
  const ambiguous = m.trim().length < 12 || /\b(something|anything|whatever|stuff|idk|not sure)\b/.test(m);
  const uiOnly = !backend && !deps && /\b(color|colour|style|font|theme|dark|light|button|layout|ui|design|spacing|padding|margin|hero|landing|card|navbar|header|footer|responsive|mobile|tailwind)\b/.test(m);
  const research = /\b(search|look\s*up|google|docs?\s+for|documentation|how\s+to\s+(?:use|integrate)|latest\s+version|stack\s*overflow|github)\b/.test(m);
  const assets = /\b(image|illustration|icon|logo|hero\s*image|placeholder\s*image|asset|generate\s+(?:an?\s+)?(?:image|picture|photo))\b/.test(m);
  return { backend, deps, debug, destructive, ambiguous, uiOnly, research, assets };
}

// ── Priority 4: Trim resumed conversation history ─────────────────────
// When the agent paused on ask_user, the client posts back the full prior
// conversation so we can resume mid-thought. That history includes every
// tool result the agent has seen — read_file dumps, list_files arrays,
// grep matches — and can easily reach 20k+ tokens. We don't actually need
// the full body; a one-line summary preserves the tool_call_id contract
// and lets the model re-call the tool if it really needs the data again.
//
// Rules:
//   • Tool messages whose content > TOOL_TRIM_THRESHOLD chars are replaced
//     with `[Trimmed: <bytes> chars from `<tool>`. Re-call if needed.]`.
//   • Tool name resolved by walking back to the matching assistant tool_call.
//   • Assistant messages with tool_calls are kept verbatim (small + needed
//     for OpenAI tool-call referential integrity).
//   • The most recent N tool messages are LEFT INTACT so the model still has
//     fresh context to reason about its last actions.
const TOOL_TRIM_THRESHOLD = 800;
const KEEP_RECENT_TOOLS = 2;

function trimResumedHistory(history: any[]): any[] {
  if (!Array.isArray(history) || history.length === 0) return history;

  // Build a map: tool_call_id -> tool name (from assistant tool_calls).
  const idToName = new Map<string, string>();
  for (const msg of history) {
    if (msg?.role === "assistant" && Array.isArray(msg.tool_calls)) {
      for (const tc of msg.tool_calls) {
        const id = tc?.id;
        const name = tc?.function?.name;
        if (id && name) idToName.set(id, name);
      }
    }
  }

  // Find indices of all tool messages so we can preserve the last N intact.
  const toolIdxs: number[] = [];
  for (let i = 0; i < history.length; i++) {
    if (history[i]?.role === "tool") toolIdxs.push(i);
  }
  const keepFromIdx = toolIdxs.length > KEEP_RECENT_TOOLS
    ? toolIdxs[toolIdxs.length - KEEP_RECENT_TOOLS]
    : -1;

  let trimmedCount = 0;
  let savedChars = 0;
  const out = history.map((msg, i) => {
    if (msg?.role !== "tool") return msg;
    if (i >= keepFromIdx) return msg; // keep recent ones intact
    const content = typeof msg.content === "string" ? msg.content : "";
    if (content.length <= TOOL_TRIM_THRESHOLD) return msg;
    const toolName = idToName.get(msg.tool_call_id) || "tool";
    trimmedCount++;
    savedChars += content.length;
    return {
      ...msg,
      content:
        `[Trimmed: ${content.length} chars from \`${toolName}\` result. ` +
        `Re-call \`${toolName}\` if you need this data again.]`,
    };
  });

  if (trimmedCount > 0) {
    console.log(
      `[ai-agent] resume trim: ${trimmedCount} tool message(s), saved ~${savedChars} chars (~${Math.round(savedChars / 4)} tokens)`,
    );
  }
  return out;
}

function selectTools(
  intent: Intent,
  iter: number,
  ctx: { filesChanged: { path: string; action: string }[]; matchedDomainId?: string | null },
  forced: Set<string>,
): typeof TOOLS {
  const allow = new Set<string>(["core"]);

  // search: keep grep_files only (drop literal search_files, redundant).
  allow.add("search");

  // First iteration: let the agent see what it remembers.
  if (iter === 0) allow.add("memory_read");

  // Verification tools: only after the agent has actually written files,
  // OR from iter ≥ 2 onward (where it's likely sanity-checking).
  if (ctx.filesChanged.length > 0 || iter >= 2) allow.add("verify");

  // Backend / deps / debug / destructive / research / assets — only on matching intent.
  if (intent.backend) allow.add("backend");
  if (intent.deps) allow.add("deps");
  if (intent.debug) allow.add("debug");
  if (intent.destructive) allow.add("destructive");
  if (intent.research || intent.deps || intent.backend) allow.add("research");
  if (intent.assets) allow.add("assets");

  // ask_user only when request is genuinely ambiguous.
  if (intent.ambiguous) allow.add("interactive");

  // Snippet lazy-loading: only useful when the iter-0 system prompt actually
  // listed snippet names (i.e. domain matched). Without that index, the
  // model has nothing to look up.
  if (ctx.matchedDomainId) allow.add("snippet");

  // Escalation: if a previous iteration the model tried to call a tool we
  // didn't expose, the loop adds that category to `forced` so the next call
  // includes it. Guarantees we never lock the agent out of a needed tool.
  for (const c of forced) allow.add(c);

  return TOOLS.filter((t) => {
    const cat = TOOL_CATEGORY[t.function.name] ?? "core";
    return allow.has(cat);
  });
}

// ── Prompt caching (Anthropic / Claude via OpenRouter) ───────────────────
// OpenRouter passes Anthropic's `cache_control: { type: "ephemeral" }`
// breakpoints straight through to the Anthropic API, giving us a 90%
// discount on cached input tokens (5-minute TTL). Anthropic allows up to
// 4 cache breakpoints per request — we use 2:
//   1. System prompt   (huge, identical across iterations of a turn)
//   2. Tools array     (also identical across iterations)
// Conversation/tool messages stay uncached because they grow every turn.
//
// Gemini does implicit caching automatically (no code change needed).
// GPT-5 does automatic caching too. So we only inject markers for Claude.
//
// References:
//   • https://openrouter.ai/docs/features/prompt-caching
//   • https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching
function isClaudeModel(model: string): boolean {
  return /^anthropic\//i.test(model) || /\bclaude\b/i.test(model);
}

// Wrap a string into Anthropic's content-block array form with a cache marker
// at the end. OpenRouter accepts this shape for any provider but only Anthropic
// honours `cache_control` — others silently ignore it.
function withCacheMarker(text: string): any {
  return [
    {
      type: "text",
      text,
      cache_control: { type: "ephemeral" },
    },
  ];
}

// Apply cache markers to the system message + tool definitions (Claude only).
// We mutate copies, never the originals, so the in-memory conversation stays
// in plain string form for everything else (history echo, trimming, etc.).
function applyClaudeCaching(messages: any[], tools: any[]): { messages: any[]; tools: any[] } {
  // System message → wrap content as cached block.
  const cachedMessages = messages.map((m, i) => {
    if (i === 0 && m?.role === "system" && typeof m.content === "string" && m.content.length > 1024) {
      return { ...m, content: withCacheMarker(m.content) };
    }
    return m;
  });

  // Tools → mark the LAST tool's description with cache_control. Anthropic
  // caches everything up to and including that breakpoint, so one marker
  // covers the entire tool array.
  const cachedTools = tools.length > 0
    ? tools.map((t, i) => {
        if (i !== tools.length - 1) return t;
        // OpenRouter forwards `cache_control` placed at the function level
        // for tool definitions. We mirror Anthropic's tool-block shape.
        return {
          ...t,
          cache_control: { type: "ephemeral" },
        };
      })
    : tools;

  return { messages: cachedMessages, tools: cachedTools };
}

async function callLLM(
  messages: any[],
  apiKey: string,
  model: string,
  stream = false,
  tools: typeof TOOLS = TOOLS,
) {
  // Inject Anthropic cache breakpoints when talking to a Claude model.
  // No-op for Gemini / GPT (they have their own automatic caching).
  let outMessages = messages;
  let outTools: any[] = tools as any[];
  if (isClaudeModel(model)) {
    const cached = applyClaudeCaching(messages, tools as any[]);
    outMessages = cached.messages;
    outTools = cached.tools;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), stream ? LLM_STREAM_BODY_TIMEOUT_MS : 60_000);
  try {
    const resp = await fetch(GATEWAY, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://lovable.dev",
      "X-Title": "Lovable Agent",
    },
    body: JSON.stringify({
      model,
      messages: outMessages,
      tools: outTools,
      tool_choice: "auto",
      temperature: 0.4,
      stream,
      // Ask OpenRouter to include cache usage stats in the response so we
      // can log hit rates and verify caching is actually working.
      usage: { include: true },
      // Kimi K2.6 can spend a long time in hidden reasoning before emitting a
      // tool call. Keep reasoning lightweight so tool calls/code writes start
      // quickly instead of idling until the Edge worker aborts.
      reasoning: { effort: "low", exclude: true },
    }),
    signal: ctrl.signal,
  });
    clearTimeout(timer);
    return resp;
  } catch (e: any) {
    clearTimeout(timer);
    throw new Error(`LLM request failed: ${e?.name === "AbortError" ? "timeout before response" : (e?.message ?? e)}`);
  }
}

// Parses an OpenAI-compatible streaming chat-completion response, calling
// `onTextDelta(chunk)` for every assistant content delta and accumulating
// tool_calls into their final shape. Returns the assembled assistant message
// (text + tool_calls) once the stream closes — same shape as a non-stream
// response's `choices[0].message`, so the rest of the loop can stay unchanged.
async function consumeLLMStream(
  resp: Response,
  onTextDelta: (delta: string) => void,
  onIdle?: (elapsedMs: number) => void,
  opts?: { firstEventTimeoutMs?: number; idleNoticeMs?: number },
): Promise<{ content: string; tool_calls: any[] }> {
  const reader = resp.body!.getReader();
  const dec = new TextDecoder();
  let buffer = "";
  let content = "";
  const startedAt = Date.now();
  let sawModelEvent = false;
  let lastModelEventAt = startedAt;
  let lastIdleNoticeAt = 0;
  // tool_calls arrive as deltas keyed by `index`. We assemble each one then
  // sort by index at the end so the outgoing array matches OpenAI's order.
  const toolCallsByIndex = new Map<
    number,
    { id?: string; type?: string; function: { name?: string; arguments: string } }
  >();

  try {
  while (true) {
    const remaining = LLM_STREAM_BODY_TIMEOUT_MS - (Date.now() - startedAt);
    if (remaining <= 0) throw new Error("LLM stream body timed out");
    let idleTimer: number | undefined;
    const chunk = await Promise.race([
      reader.read().then((result) => ({ kind: "read" as const, result })),
      new Promise<{ kind: "idle" }>((resolve) => {
        idleTimer = setTimeout(() => resolve({ kind: "idle" }), Math.min(LLM_STREAM_IDLE_HEARTBEAT_MS, remaining));
      }),
    ]);
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    if (chunk.kind === "idle") {
      const elapsed = Date.now() - startedAt;
      if (!sawModelEvent && elapsed >= (opts?.firstEventTimeoutMs ?? LLM_FIRST_EVENT_TIMEOUT_MS)) {
        throw new Error(`No model stream events after ${Math.round(elapsed / 1000)}s`);
      }
      if (sawModelEvent && Date.now() - lastModelEventAt >= LLM_NEXT_EVENT_TIMEOUT_MS) {
        throw new Error(`No further model stream events for ${Math.round((Date.now() - lastModelEventAt) / 1000)}s`);
      }
      if (elapsed - lastIdleNoticeAt >= (opts?.idleNoticeMs ?? LLM_IDLE_NOTICE_MS)) {
        lastIdleNoticeAt = elapsed;
        onIdle?.(elapsed);
      }
      continue;
    }
    const { done, value } = chunk.result;
    if (done) break;
    buffer += dec.decode(value, { stream: true });

    let sepIdx: number;
    while ((sepIdx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, sepIdx).trim();
      buffer = buffer.slice(sepIdx + 1);
      if (!line || !line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") continue;
      let json: any;
      try {
        json = JSON.parse(payload);
      } catch {
        continue;
      }

      // Log Anthropic cache stats when present (final SSE chunk usually carries `usage`).
      // Helps verify caching is actually working — look for `cache_read_input_tokens > 0`.
      const u = json.usage;
      if (u && (u.cache_read_input_tokens != null || u.cache_creation_input_tokens != null)) {
        console.log(
          `[cache] read=${u.cache_read_input_tokens ?? 0} created=${u.cache_creation_input_tokens ?? 0} input=${u.prompt_tokens ?? u.input_tokens ?? 0} output=${u.completion_tokens ?? u.output_tokens ?? 0}`,
        );
      }

      const delta = json.choices?.[0]?.delta;
      if (!delta) continue;
      sawModelEvent = true;
      lastModelEventAt = Date.now();

      if (typeof delta.content === "string" && delta.content.length > 0) {
        content += delta.content;
        onTextDelta(delta.content);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = typeof tc.index === "number" ? tc.index : 0;
          let acc = toolCallsByIndex.get(idx);
          if (!acc) {
            acc = { function: { arguments: "" } };
            toolCallsByIndex.set(idx, acc);
          }
          if (tc.id) acc.id = tc.id;
          if (tc.type) acc.type = tc.type;
          if (tc.function?.name) acc.function.name = tc.function.name;
          if (typeof tc.function?.arguments === "string") {
            acc.function.arguments += tc.function.arguments;
          }
        }
      }
    }
  }
  } finally {
    try { reader.cancel().catch(() => {}); } catch { /* noop */ }
  }

  const tool_calls = [...toolCallsByIndex.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => ({
      id: v.id ?? crypto.randomUUID(),
      type: v.type ?? "function",
      function: {
        name: v.function.name ?? "",
        arguments: v.function.arguments ?? "{}",
      },
    }));

  return { content, tool_calls };
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN HANDLER
// ═══════════════════════════════════════════════════════════════════════════
serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Auth
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
  const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY");

  if (!OPENROUTER_API_KEY) {
    return new Response(
      JSON.stringify({
        error:
          "OPENROUTER_API_KEY missing. Add it in Supabase edge function secrets.",
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });

  const token = authHeader.replace("Bearer ", "");
  const { data: claimsData, error: claimsErr } = await supabase.auth.getClaims(token);
  if (claimsErr || !claimsData?.claims) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const userId = claimsData.claims.sub as string;

  // Parse request body
  let body: any;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const projectId: string | undefined = body.projectId;
  const userMessage: string | undefined = body.message;
  const priorMessages: any[] = Array.isArray(body.messages) ? body.messages : [];
  // resumedHistory: full OpenAI-format conversation (assistant tool_calls,
  // tool results, user messages) returned by the previous `paused` event.
  // When present, we use it directly instead of rebuilding from priorMessages —
  // this preserves all tool_call_ids and avoids dedup / reordering bugs.
  const resumedHistoryRaw: any[] = Array.isArray(body.resumedHistory)
    ? body.resumedHistory
    : [];
  // Priority 4: resumed history can balloon to 20k+ tokens because it
  // includes every prior tool result (read_file dumps, list_files arrays,
  // grep results). Trim large tool-message bodies down to summaries before
  // the loop ever sees them.
  const resumedHistory = trimResumedHistory(resumedHistoryRaw);
  const model: string = typeof body.model === "string" ? body.model : DEFAULT_MODEL;

  // ── Phase 9: Multi-modal attachments ──────────────────────────────────
  // The client may pass `attachments: [{name,kind,size,content,mime}]`
  // where `content` is either plain text (kind="file") or a data URL
  // (kind="image"). We split them into:
  //   • imageAttachments → injected as `image_url` parts in the first user
  //     message so the multimodal model can SEE the screenshot/Figma export.
  //   • textAttachments  → appended to the text portion as labeled fences
  //     (PDFs are pre-parsed client-side or kept as raw text excerpts).
  // Stored on ToolContext so the `read_attachment` tool can list them later.
  type RawAttachment = { id?: string; name: string; kind: "file" | "image"; size?: number; content: string; mime?: string };
  const rawAttachments: RawAttachment[] = Array.isArray(body.attachments)
    ? body.attachments.filter((a: any) => a && typeof a.name === "string" && typeof a.content === "string")
    : [];
  // Sanity caps to protect token budget: max 6 attachments, max 200KB text each.
  const attachments = rawAttachments.slice(0, 6).map((a) => ({
    id: a.id || crypto.randomUUID(),
    name: a.name,
    kind: a.kind === "image" ? "image" : "file",
    size: a.size ?? a.content.length,
    mime: a.mime || (a.kind === "image" ? "image/png" : "text/plain"),
    content: a.kind === "image"
      ? a.content // keep data URL intact for image_url
      : (a.content || "").slice(0, 200_000),
  })) as RawAttachment[];
  const imageAttachments = attachments.filter((a) => a.kind === "image" && /^data:image\//.test(a.content));
  const textAttachments = attachments.filter((a) => a.kind !== "image");

  // Build the textual attachment block (file-fenced).
  const attachmentTextBlock = textAttachments.length > 0
    ? "\n\n## Attached files\n" + textAttachments.map((a) => {
        const ext = (a.name.split(".").pop() || "").toLowerCase();
        const lang = ["ts","tsx","js","jsx","json","css","html","md","py","sql","yaml","yml","sh","bash"].includes(ext) ? ext : "";
        return `\n### ${a.name} (${a.size} bytes)\n\`\`\`${lang}\n${a.content}\n\`\`\``;
      }).join("\n")
    : "";

  if (!projectId || !userMessage) {
    return new Response(
      JSON.stringify({ error: "projectId and message are required" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  // Verify the user owns this project
  const { data: project, error: projErr } = await supabase
    .from("projects")
    .select("id, user_id, name")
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

  // ═══ Build the SSE stream ═══
  let __closed = false; // shared between start() and cancel()
  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      let __seq = 0;
      const send = (event: any) => {
        if (__closed) return;
        try {
          controller.enqueue(enc.encode(`data: ${JSON.stringify({ ...event, seq: __seq++ })}\n\n`));
        } catch (e) {
          // Client disconnected (refresh / nav away). Mark closed so we stop
          // trying to write — without this, every subsequent enqueue throws
          // and crashes the agent loop mid-polish.
          __closed = true;
          console.warn("[ai-agent] stream closed by client, suppressing further writes");
        }
      };

      const ctx: ToolContext = {
        supabase,
        userId,
        projectId,
        pendingAsk: null,
        filesChanged: [],
        memoryDirty: false,
        readCache: new Map(),
        matchedDomainId: null,
        userJwt: token,
        attachments,
        send,
        progress: null,
      };

      // Tracks how many times we've auto-injected a "fix these errors" prompt
      // this run. Reset per request (i.e., per top-level user message).
      let autoHealAttempts = 0;
      // Per-file heal counter — if the same file keeps failing validation,
      // suppress the validator for that file (likely a heuristic false positive)
      // instead of looping forever. Cap matches MAX_AUTO_HEAL.
      const perFileHealCount = new Map<string, number>();
      const suppressedFiles = new Set<string>();
      // Per-file write counter — guards against the LLM endlessly re-writing
      // the same file with truncated output (the "BottomNav.tsx stalled" bug
      // where 5 consecutive bulk_write_files all targeted the same file).
      const perFileWriteCount = new Map<string, number>();
      const MAX_WRITES_PER_FILE = 3;
      // Batch-level guard: GPT-4o-mini can sometimes emit a dozen
      // bulk_write_files calls in ONE assistant turn. Executing all of them
      // floods the UI with "bulk_write_files" rows and can burn the whole
      // Edge Function window before our post-write guards run.
      const MAX_WRITE_TOOL_CALLS_PER_TURN = 3;
      const MAX_BULK_WRITE_CALLS_PER_TURN = 2;
      const MAX_FILE_WRITES_PER_TURN = 24;
      // Global guard: how many bulk_write turns have happened in a row without
      // the validator going green. Prevents the "endless bulk_write_files"
      // loop where the LLM rotates through 4-5 files indefinitely (no single
      // file hits MAX_WRITES_PER_FILE quickly, but the run never converges).
      let consecutiveBulkWriteTurns = 0;
      const MAX_CONSECUTIVE_BULK_WRITES = 6;

      // Conversation history we feed back to the LLM each turn.
      // Two paths:
      //   1) RESUME after ask_user — client sends `resumedHistory` (full
      //      OpenAI message array including assistant tool_calls + tool
      //      results). We append the user's answer as a synthetic user
      //      message and continue the loop.
      //   2) FRESH turn — build from priorMessages (plain text history) +
      //      the new user message.
      let conversation: any[];
      // Tracks whether the project is essentially empty (no App.tsx). Drives
      // which workflow guidance section we include on iter 0.
      let isEmptyProject = false;
      if (resumedHistory.length > 0) {
        console.log(
          `[ai-agent] RESUME with ${resumedHistory.length} prior messages, answer="${userMessage.slice(0, 80)}"`,
        );
        conversation = [
          { role: "system", content: AGENT_SYSTEM_PROMPT },
          ...resumedHistory,
          buildUserMessage(userMessage + attachmentTextBlock, imageAttachments),
        ];
      } else {
        // ── Fetch full file list (path-only is cheap) so we can build a
        // compact structure tree AND project-state hint in one query.
        const { data: filesProbe } = await supabase
          .from("project_files")
          .select("path")
          .eq("project_id", projectId);
        const allPaths: string[] = (filesProbe ?? []).map((f: any) => f.path);
        const fileCount = allPaths.length;
        const hasAppEntry = allPaths.some((p) =>
          ["/src/App.tsx", "src/App.tsx", "/App.tsx", "App.tsx"].includes(p),
        );
        isEmptyProject = !hasAppEntry;

        // ── Build compact structure summary (max ~80 paths shown). For
        // large projects we group by top-level dir and show counts so the
        // model still gets shape awareness without 500-line tree dumps.
        const structureSummary = (() => {
          if (fileCount === 0) return "";
          const sorted = [...allPaths].sort();
          if (sorted.length <= 80) {
            return "Project files:\n" + sorted.map((p) => `  ${p}`).join("\n");
          }
          const byDir = new Map<string, string[]>();
          for (const p of sorted) {
            const seg = p.replace(/^\//, "").split("/")[0] || "/";
            if (!byDir.has(seg)) byDir.set(seg, []);
            byDir.get(seg)!.push(p);
          }
          const lines: string[] = ["Project files (grouped, large project):"];
          for (const [dir, paths] of byDir) {
            lines.push(`  ${dir}/  (${paths.length} files)`);
            for (const p of paths.slice(0, 8)) lines.push(`    ${p}`);
            if (paths.length > 8) lines.push(`    … +${paths.length - 8} more`);
          }
          return lines.join("\n");
        })();

        // ── Load persistent memory so the agent remembers prior decisions
        // (design tokens, user preferences, project purpose) without the
        // user having to repeat them.
        let memorySummary = "";
        try {
          // Pull both buckets:
          //  • agent-written entries (category 'agent:*', source 'agent') — key/value
          //  • freeform journal entries (other categories) — content snippets
          // We surface up to 20 most recent of each.
          const { data: mem } = await supabase
            .from("project_memory")
            .select("category, content, source, updated_at")
            .eq("project_id", projectId)
            .order("updated_at", { ascending: false })
            .limit(40);
          if (mem && mem.length > 0) {
            const lines = mem.slice(0, 20).map((m: any) => {
              const isAgent = m.source === "agent";
              const label = isAgent
                ? (m.category as string).replace(/^agent:/, "")
                : `[${m.category}]`;
              return `  • ${label}: ${(m.content as string).slice(0, 200)}`;
            });
            memorySummary =
              "Persistent project memory (from previous sessions):\n" +
              lines.join("\n");
          }
        } catch (_) { /* non-fatal */ }

        // ── Load recent error/fix history so the agent learns from past
        // failures without the user having to remind it. We surface the
        // last 5 entries and detect "recurring" errors (same error message
        // ≥3 times) so the agent can flag fragile code paths.
        let errorHistorySummary = "";
        try {
          const { data: errs } = await supabase
            .from("project_error_history")
            .select("file_path, error_message, fix_kind, fix_summary, created_at")
            .eq("project_id", projectId)
            .order("created_at", { ascending: false })
            .limit(20);
          if (errs && errs.length > 0) {
            // Detect recurring errors (normalized message → count).
            const counts = new Map<string, number>();
            for (const e of errs) {
              const key = String(e.error_message || "").slice(0, 120).toLowerCase();
              if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
            }
            const recurring = [...counts.entries()].filter(([, c]) => c >= 3);

            const recent = errs.slice(0, 5).map((e: any) => {
              const file = (e.file_path || "?").split("/").pop();
              const msg = String(e.error_message || "").slice(0, 140);
              const fix = String(e.fix_summary || e.fix_kind || "").slice(0, 80);
              return `  • ${file} — ${msg}${fix ? ` → fixed: ${fix}` : ""}`;
            });

            const lines = ["Recent error history (past auto-heals — avoid repeating these mistakes):", ...recent];
            if (recurring.length > 0) {
              lines.push("");
              lines.push("⚠️ RECURRING ERRORS (≥3x — these patterns are fragile, change approach if you encounter them again):");
              for (const [msg, c] of recurring.slice(0, 3)) {
                lines.push(`  • ${c}× — ${msg}`);
              }
            }
            errorHistorySummary = lines.join("\n");
          }
        } catch (_) { /* non-fatal */ }

        const projectStateHint =
          fileCount === 0
            ? `[Project state: EMPTY — no files yet. You are building from scratch. Skip list_files and start scaffolding directly: create components first, then /src/App.tsx as the entry point.]`
            : !hasAppEntry
            ? `[Project state: ${fileCount} file(s) exist but NO /src/App.tsx entry point. Treat this as a scratch build and create the full scaffold.]`
            : `[Project state: ${fileCount} existing file(s) including /src/App.tsx. This is an EDIT — read_file BEFORE changing things. The file tree below is already provided, so you do NOT need to call list_files unless you suspect it's stale.]`;

        const contextBlock = [
          projectStateHint,
          structureSummary,
          memorySummary,
          errorHistorySummary,
        ]
          .filter(Boolean)
          .join("\n\n");

        const HISTORY_KEEP = 6; // ~3 user/assistant pairs
        const filteredPrior = priorMessages
          .filter(
            (m) => m && typeof m.role === "string" && typeof m.content === "string",
          )
          .map((m) => ({ role: m.role, content: m.content }));
        const truncatedPrior =
          filteredPrior.length > HISTORY_KEEP
            ? filteredPrior.slice(-HISTORY_KEEP)
            : filteredPrior;
        console.log(
          `[ai-agent] FRESH turn, files=${fileCount}, mem=${memorySummary ? "yes" : "no"}, errHist=${errorHistorySummary ? "yes" : "no"}, ${truncatedPrior.length}/${filteredPrior.length} prior msgs, msg="${userMessage.slice(0, 80)}"`,
        );
        conversation = [
          { role: "system", content: AGENT_SYSTEM_PROMPT },
          ...truncatedPrior,
          buildUserMessage(`${contextBlock}\n\n${userMessage}${attachmentTextBlock}`, imageAttachments),
        ];
      }

      // ── Domain blueprint injection (Phase 1: hybrid keyword + LLM tiebreak)
      // Only for fresh empty-project turns (scratch builds). Selects the best-
      // matching app archetype from the registry and injects a compact
      // blueprint into the iter-0 system prompt so the agent builds on top of
      // a real, opinionated foundation instead of inventing a generic shell.
      let domainHint: string | undefined;
      if (isEmptyProject && resumedHistory.length === 0) {
        try {
          const kw = matchDomainByKeyword(userMessage);
          let chosen: DomainTemplate = kw.domain;
          if (kw.ambiguous) {
            // Pick the top 4 keyword candidates and ask the configured model to disambiguate.
            const text = " " + userMessage.toLowerCase() + " ";
            const candidates = DOMAINS
              .map((d) => ({
                d,
                s: d.keywords.reduce(
                  (n, k) => n + (text.includes(k.toLowerCase()) ? 1 : 0),
                  0,
                ),
              }))
              .filter((x) => x.s > 0)
              .sort((a, b) => b.s - a.s)
              .slice(0, 4)
              .map((x) => x.d);
            chosen = await classifyDomainWithLLM(
              userMessage,
              candidates.length > 0 ? candidates : DOMAINS.slice(0, 8),
              async (sys, usr) => {
                const r = await fetch(GATEWAY, {
                  method: "POST",
                  headers: {
                    Authorization: `Bearer ${Deno.env.get("OPENROUTER_API_KEY")}`,
                    "Content-Type": "application/json",
                    "HTTP-Referer": "https://lovable.dev",
                    "X-Title": "Lovable Agent",
                  },
                  body: JSON.stringify({
                    model,
                    messages: [
                      { role: "system", content: sys },
                      { role: "user", content: usr },
                    ],
                    temperature: 0,
                    max_tokens: 16,
                  }),
                });
                const j = await r.json();
                return j?.choices?.[0]?.message?.content ?? "";
              },
            );
          }
          domainHint = renderDomainHint(chosen) + renderDomainSnippetIndex(chosen.id);
          ctx.matchedDomainId = chosen.id;
          console.log(
            `[ai-agent] domain matched: ${chosen.id} (kw_conf=${kw.confidence.toFixed(2)}, ambiguous=${kw.ambiguous})`,
          );
        } catch (e) {
          console.warn("[ai-agent] domain match failed, falling back:", e);
        }
      }

      try {
        // Classify the user's intent ONCE — drives tool subsetting per iter.
        const intent = classifyIntent(userMessage);
        const forcedCategories = new Set<string>();
        console.log(
          `[ai-agent] intent: backend=${intent.backend} deps=${intent.deps} debug=${intent.debug} destructive=${intent.destructive} ambiguous=${intent.ambiguous} uiOnly=${intent.uiOnly}`,
        );

        // ── Priority 3: Context block lifecycle ─────────────────────────
        // The big context block (file tree + memory + error history) was
        // injected into the first user message of this turn. It can be
        // 2-5k tokens and gets re-sent on every iteration. After the model
        // has had a few iterations to absorb it, we replace that first user
        // message with a slim stub and append a fresh DELTA refresh listing
        // only what changed (new files written, new auto-heal issues seen).
        // This keeps the model oriented without paying the full block cost
        // on every middle iteration.
        const isFreshTurn = resumedHistory.length === 0;
        const firstUserIdx = conversation.length - 1; // last entry pushed
        const originalFirstUser = isFreshTurn ? conversation[firstUserIdx] : null;
        let contextStripped = false;
        let lastRefreshedFileCount = 0;
        const REFRESH_EVERY = 3;

        for (let iter = 0; iter < MAX_LOOP_ITERATIONS; iter++) {
          send({ type: "iteration", n: iter + 1 });

          const toolsForIter = selectTools(intent, iter, ctx, forcedCategories);

          // Per-iter system prompt (Priority 2): full guidance only on iter 0;
          // middle iters carry just CORE+MEMORY; only re-add FINAL_FORMAT in
          // the last few iters so wrap-up rules are present.
          // IMPORTANT: keep this DETERMINISTIC (function of `iter` only) so the
          // system prompt prefix stays byte-identical across mid-iters → Claude
          // cache_control prefix stays valid → cache_read_input_tokens > 0.
          // Previously we flipped on `filesChanged.length > 0 && iter >= 2`,
          // which broke the cache prefix mid-loop and forced full re-billing.
          const finalLikely = iter >= MAX_LOOP_ITERATIONS - 3;
          conversation[0] = {
            role: "system",
            content: buildSystemPrompt({
              iter,
              isEmpty: isEmptyProject,
              finalLikely,
              domainHint,
              hasAttachments: Array.isArray(ctx.attachments) && ctx.attachments.length > 0,
            }),
          };

          // Priority 3: At iter==REFRESH_EVERY, strip the original context
          // block from the first user message (model has seen it 3 times,
          // it's in attention now). At every multiple of REFRESH_EVERY
          // thereafter, append a small delta refresh if anything changed.
          if (
            isFreshTurn &&
            originalFirstUser &&
            iter > 0 &&
            iter % REFRESH_EVERY === 0
          ) {
            if (!contextStripped) {
              conversation[firstUserIdx] = {
                role: "user",
                content:
                  `[Context block (file tree + memory + error history) shown earlier in this turn — trimmed to save tokens. The original request follows.]\n\n${userMessage}`,
              };
              contextStripped = true;
              console.log(`[ai-agent] iter ${iter}: stripped context block from first user message`);
            }
            // Build a delta of files changed since last refresh.
            const newChanges = ctx.filesChanged.slice(lastRefreshedFileCount);
            if (newChanges.length > 0) {
              const lines = newChanges
                .slice(0, 30)
                .map((c) => `  • ${c.action}: ${c.path}`);
              const more = newChanges.length > 30 ? `\n  … +${newChanges.length - 30} more` : "";
              conversation.push({
                role: "user",
                content:
                  `[Context refresh — files changed since the last refresh (${newChanges.length} total):\n${lines.join("\n")}${more}]`,
              });
              lastRefreshedFileCount = ctx.filesChanged.length;
              console.log(`[ai-agent] iter ${iter}: injected delta refresh (${newChanges.length} file changes)`);
            }
          }



          // Stream this iteration so token-level deltas reach the UI as the
          // model thinks. We still aggregate the full message at the end so
          // the rest of the loop (tool execution, history bookkeeping) sees
          // the same shape it did before.
          let activeModel = model;
          let resp = await callLLM(conversation, OPENROUTER_API_KEY, activeModel, true, toolsForIter);

          if (!resp.ok && /^x-ai\/grok-4\.1-fast$/i.test(activeModel)) {
            const txt = await resp.text().catch(() => "");
            console.error("Grok gateway error, falling back:", resp.status, txt);
            send({ type: "thinking", text: "Grok did not start reliably, switching executor model…" });
            activeModel = GROK_FALLBACK_MODEL;
            resp = await callLLM(conversation, OPENROUTER_API_KEY, activeModel, true, toolsForIter);
          }

          if (resp.status === 429) {
            send({
              type: "error",
              message: "Rate limit reached. Please wait a moment and try again.",
            });
            break;
          }
          if (resp.status === 402) {
            send({
              type: "error",
              message:
                "AI credits exhausted. Top up at Lovable workspace settings.",
            });
            break;
          }
          if (!resp.ok) {
            const txt = await resp.text();
            console.error("LLM gateway error:", resp.status, txt);
            send({ type: "error", message: `AI gateway error (${resp.status})` });
            break;
          }

          let textContent = "";
          let toolCalls: any[] = [];
          try {
            let sawVisibleOutput = false;
            const assembled = await consumeLLMStream(resp, (delta) => {
              // Each delta is a small chunk; the UI appends them in order.
              sawVisibleOutput = true;
              send({ type: "thinking", text: delta });
            }, (elapsedMs) => {
              send({
                type: "thinking",
                text: sawVisibleOutput
                  ? "\nStill waiting for the model to continue…"
                  : `Waiting for ${activeModel} to start code generation (${Math.round(elapsedMs / 1000)}s)…`,
              });
            }, { firstEventTimeoutMs: LLM_FIRST_EVENT_TIMEOUT_MS, idleNoticeMs: LLM_IDLE_NOTICE_MS });
            textContent = assembled.content;
            toolCalls = assembled.tool_calls;
          } catch (streamErr: any) {
            if (/^x-ai\/grok-4\.1-fast$/i.test(activeModel) && /No model stream events/i.test(String(streamErr?.message ?? ""))) {
              send({ type: "thinking", text: "Grok stayed silent, switching executor model…" });
              activeModel = GROK_FALLBACK_MODEL;
              const retryResp = await callLLM(conversation, OPENROUTER_API_KEY, activeModel, true, toolsForIter);
              if (retryResp.ok) {
                let sawRetryOutput = false;
                const retryAssembled = await consumeLLMStream(retryResp, (delta) => {
                  sawRetryOutput = true;
                  send({ type: "thinking", text: delta });
                }, (elapsedMs) => {
                  send({ type: "thinking", text: sawRetryOutput ? "\nStill waiting for the model to continue…" : `Waiting for ${activeModel} to start code generation (${Math.round(elapsedMs / 1000)}s)…` });
                }, { firstEventTimeoutMs: LLM_FIRST_EVENT_TIMEOUT_MS, idleNoticeMs: LLM_IDLE_NOTICE_MS });
                textContent = retryAssembled.content;
                toolCalls = retryAssembled.tool_calls;
              } else {
                const txt = await retryResp.text().catch(() => "");
                console.error("Fallback gateway error:", retryResp.status, txt);
                send({ type: "error", message: `AI gateway error (${retryResp.status})` });
                break;
              }
            } else {
            console.error("stream consume error:", streamErr);
            send({
              type: "error",
              message: `AI stream interrupted: ${streamErr?.message || "unknown"}`,
            });
            break;
            }
          }

          // No tool calls → agent thinks it's done. Run ONE final full-project
          // validation as a safety net. If issues remain and we still have
          // self-heal budget, force one more iteration.
          if (toolCalls.length === 0) {
            if (ctx.filesChanged.length > 0 && autoHealAttempts < MAX_AUTO_HEAL) {
              const finalCheck = await validateProject(ctx);
              // Filter out suppressed files (likely false positives that we
              // already tried to fix repeatedly).
              const liveIssues = finalCheck.issues.filter(
                (i) => !suppressedFiles.has(i.path),
              );
              if (!finalCheck.ok && liveIssues.length > 0) {
                // Bump per-file counter; suppress files that hit the cap.
                for (const i of liveIssues) {
                  const next = (perFileHealCount.get(i.path) ?? 0) + 1;
                  perFileHealCount.set(i.path, next);
                  if (next >= MAX_AUTO_HEAL) {
                    suppressedFiles.add(i.path);
                    console.log(
                      `[ai-agent] suppressing validator for ${i.path} after ${next} failed heal attempts (likely false positive)`,
                    );
                  }
                }
                autoHealAttempts++;
                const issueText = liveIssues
                  .slice(0, 12)
                  .map((i) => {
                    const sev = i.severity === "warn" ? "⚠️" : "❌";
                    const hint = i.hint ? `\n   → ${i.hint}` : "";
                    return `${sev} ${i.path}: ${i.problem}${hint}`;
                  })
                  .join("\n");
                send({
                  type: "auto_verify",
                  ok: false,
                  checked: finalCheck.checked,
                  issue_count: liveIssues.length,
                  attempt: autoHealAttempts,
                  final: true,
                  issues: liveIssues.slice(0, 12).map((i) => ({
                    path: i.path,
                    problem: i.problem,
                    severity: i.severity,
                  })),
                });
                conversation.push({ role: "assistant", content: textContent });
                conversation.push({
                  role: "user",
                  content:
                    `[Final validation failed (attempt ${autoHealAttempts}/${MAX_AUTO_HEAL}). ` +
                    `${liveIssues.length} issue(s) across the project:\n\n${issueText}\n\n` +
                    `Fix these now with write_file before finishing. Do NOT write a final summary yet.]`,
                });
                continue;
              }
            }
            conversation.push({ role: "assistant", content: textContent });
            send({
              type: "done",
              summary: textContent,
              files_changed: ctx.filesChanged,
            });
            break;
          }

          // Push the assistant's tool-call message into the conversation
          // EXACTLY as the LLM returned it (required by the OpenAI tool-calling
          // spec — tool results must reference these tool_call ids).
          conversation.push({
            role: "assistant",
            content: textContent || null,
            tool_calls: toolCalls,
          });

          // Pre-compute call ids + parsed args so we can fire the safe ones
          // in parallel. ask_user is the only tool that pauses the loop, so
          // it MUST run alone — if any tool call in this batch is ask_user,
          // fall back to sequential execution to preserve correctness.
          const prepared = toolCalls.map((tc) => {
            const callId: string = tc.id ?? crypto.randomUUID();
            const fnName: string = tc.function?.name ?? "";
            let args: any = {};
            try {
              args = JSON.parse(tc.function?.arguments ?? "{}");
            } catch (e) {
              console.error("tool args parse error", e, tc.function?.arguments);
            }
            return { tc, callId, fnName, args };
          });

          // Abort pathological single-turn write floods before executing them.
          // This catches the exact failure mode where the model outputs many
          // bulk_write_files calls, then the user sees only loading/spam until
          // the outer V2 watchdog eventually reports a stall.
          const writePrepared = prepared.filter((p) => p.fnName === "write_file" || p.fnName === "bulk_write_files");
          const bulkPrepared = prepared.filter((p) => p.fnName === "bulk_write_files");
          const fileWriteCountThisBatch = writePrepared.reduce((sum, p) => {
            if (p.fnName === "write_file") return sum + 1;
            return sum + (Array.isArray(p.args?.files) ? p.args.files.length : 0);
          }, 0);
          if (
            writePrepared.length > MAX_WRITE_TOOL_CALLS_PER_TURN ||
            bulkPrepared.length > MAX_BULK_WRITE_CALLS_PER_TURN ||
            fileWriteCountThisBatch > MAX_FILE_WRITES_PER_TURN
          ) {
            const msg = `Stopped: the model attempted ${writePrepared.length} write tool calls (${bulkPrepared.length} bulk_write_files, ${fileWriteCountThisBatch} files) in one turn. This is a runaway bulk-write loop, so no more writes were executed. Please retry with a smaller scope or a stronger model.`;
            console.warn(`[ai-agent] ${msg}`);
            send({ type: "error", message: msg });
            break;
          }

          // UI noise guard: models sometimes call read_file for the same path
          // repeatedly (or several times in one batch). The LLM still gets a
          // valid tool result for every tool_call_id, but the timeline only
          // shows the first visible read per path so users don't see spam.
          const visibleToolIds = new Set<string>();
          const batchReadPaths = new Set<string>();
          let hasDuplicateReadPath = false;
          for (const p of prepared) {
            if (p.fnName !== "read_file" || typeof p.args?.path !== "string") {
              visibleToolIds.add(p.callId);
              continue;
            }
            const norm = normalizePath(p.args.path);
            if (batchReadPaths.has(norm)) hasDuplicateReadPath = true;
            const alreadyRead = ctx.readCache.has(norm) || batchReadPaths.has(norm);
            if (!alreadyRead) visibleToolIds.add(p.callId);
            batchReadPaths.add(norm);
          }

          // Escalation: if the model invoked any tool whose category was NOT
          // exposed this iteration, add that category to `forcedCategories`
          // so subsequent iterations include it. Belt-and-braces — should
          // rarely fire because we filter the tools list, but covers
          // edge-cases where the model hallucinates an aliased tool name.
          for (const p of prepared) {
            const cat = TOOL_CATEGORY[p.fnName];
            if (cat && !forcedCategories.has(cat)) {
              const exposed = toolsForIter.some((t) => t.function.name === p.fnName);
              if (!exposed) {
                forcedCategories.add(cat);
                console.log(`[ai-agent] escalating tool category "${cat}" (model called ${p.fnName})`);
              }
            }
          }

          // Any tool that pauses the loop must run alone (ask_user, request_file_upload,
          // request_confirmation — and the secret_request/delete pause channels too).
          const PAUSING_TOOLS = new Set([
            "ask_user",
            "request_file_upload",
            "request_confirmation",
            "request_secret",
            "delete_secret",
          ]);
          const hasAskUser = prepared.some((p) => PAUSING_TOOLS.has(p.fnName));
          let pausedForUser = false;

          if (!hasAskUser && prepared.length > 1 && !hasDuplicateReadPath) {
            // Parallel path — emit all tool_call events first so the UI
            // shows every pending row, then run them concurrently.
            for (const p of prepared) {
              if (visibleToolIds.has(p.callId)) {
                send({ type: "tool_call", id: p.callId, name: p.fnName, args: p.args });
              }
            }
            const results = await Promise.all(
              prepared.map((p) => execTool(p.fnName, p.args, ctx, p.callId)),
            );
            for (let i = 0; i < prepared.length; i++) {
              const p = prepared[i];
              const { result } = results[i];
              if (visibleToolIds.has(p.callId)) {
                send({ type: "tool_result", id: p.callId, name: p.fnName, result });
              }
              conversation.push({
                role: "tool",
                tool_call_id: p.callId,
                content: JSON.stringify(result),
              });
              if (p.fnName === "write_file" && (result as any)?.success) {
                send({
                  type: "file_changed",
                  path: (result as any).path,
                  action: (result as any).action,
                });
              }
              if (p.fnName === "bulk_write_files" && (result as any)?.success && Array.isArray((result as any).files)) {
                for (const f of (result as any).files) send({ type: "file_changed", path: f.path, action: f.action });
              }
              if (p.fnName === "write_memory" && (result as any)?.saved) {
                send({ type: "memory_updated", key: (result as any).key });
              }
            }
          } else {
            // Sequential path — preserves ask_user pause semantics.
            for (const p of prepared) {
              if (visibleToolIds.has(p.callId)) {
                send({ type: "tool_call", id: p.callId, name: p.fnName, args: p.args });
              }
              const { result, askUser } = await execTool(
                p.fnName,
                p.args,
                ctx,
                p.callId,
              );
              if (visibleToolIds.has(p.callId)) {
                send({ type: "tool_result", id: p.callId, name: p.fnName, result });
              }
              conversation.push({
                role: "tool",
                tool_call_id: p.callId,
                content: JSON.stringify(result),
              });
              if (p.fnName === "write_file" && (result as any)?.success) {
                send({
                  type: "file_changed",
                  path: (result as any).path,
                  action: (result as any).action,
                });
              }
              if (p.fnName === "bulk_write_files" && (result as any)?.success && Array.isArray((result as any).files)) {
                for (const f of (result as any).files) send({ type: "file_changed", path: f.path, action: f.action });
              }
              if (p.fnName === "write_memory" && (result as any)?.saved) {
                send({ type: "memory_updated", key: (result as any).key });
              }
              if (askUser && ctx.pendingAsk) {
                send({
                  type: "ask_user",
                  id: ctx.pendingAsk.id,
                  question: ctx.pendingAsk.question,
                  options: ctx.pendingAsk.options,
                  allow_other: ctx.pendingAsk.allow_other,
                });
                pausedForUser = true;
                break;
              }
            }
          }

          if (pausedForUser) {
            // Echo the full conversation (minus system prompt) so the client
            // can pass it back verbatim on resume. This preserves all
            // tool_call_ids and prevents the LLM from "forgetting" what it
            // already did or asking the same question twice.
            const historyEcho = conversation.slice(1);
            console.log(
              `[ai-agent] PAUSED for ask_user, echoing ${historyEcho.length} messages`,
            );
            send({
              type: "paused",
              reason: "ask_user",
              files_changed: ctx.filesChanged,
              history: historyEcho,
            });
            break;
          }

          // ── Auto-verify written files (silent self-heal) ───────────────
          const writtenThisTurn = prepared
            .flatMap((p) => p.fnName === "write_file"
              ? [p.args?.path]
              : p.fnName === "bulk_write_files" && Array.isArray(p.args?.files)
              ? p.args.files.map((f: any) => f?.path)
              : [])
            .filter((x): x is string => typeof x === "string");

          // Track per-file write count and abort runaway loops where the LLM
          // keeps re-writing the same file (truncated output / endless retry).
          let runawayFile: string | null = null;
          for (const path of writtenThisTurn) {
            const next = (perFileWriteCount.get(path) ?? 0) + 1;
            perFileWriteCount.set(path, next);
            if (next > MAX_WRITES_PER_FILE) runawayFile = path;
          }
          if (runawayFile) {
            const msg = `Stopped: the model rewrote ${runawayFile} ${perFileWriteCount.get(runawayFile)} times without progress. The file output is likely being truncated. Try a smaller scope, or split the file.`;
            console.warn(`[ai-agent] ${msg}`);
            send({ type: "error", message: msg });
            break;
          }

          // Global rotation guard — increments on EVERY turn that wrote any
          // file. Reset when validator returns ok. If we exceed the cap, abort
          // with an actionable error instead of letting the loop spin.
          const wroteAnyFile = writtenThisTurn.length > 0;
          if (wroteAnyFile) {
            consecutiveBulkWriteTurns++;
            // Only trigger "repeated file set" abort when we've seen the SAME
            // group rewritten multiple times — not just twice on a small set.
            // Requires: 3+ files in the turn AND every file rewritten 3+ times.
            const repeatedFileSet = writtenThisTurn.length >= 3 &&
              writtenThisTurn.every((path) => (perFileWriteCount.get(path) ?? 0) >= 3);
            if (consecutiveBulkWriteTurns > MAX_CONSECUTIVE_BULK_WRITES || repeatedFileSet) {
              const rotated = [...new Set(writtenThisTurn)].slice(0, 5).join(", ");
              const reason = repeatedFileSet
                ? "rewrote the same file set repeatedly after type-checking"
                : `performed ${consecutiveBulkWriteTurns} consecutive write turns without the project validating cleanly`;
              const msg = `Stopped: the model ${reason} (rotating through: ${rotated}) using ${activeModel}. This is a repair loop. Try a smaller scope or switch model.`;
              console.warn(`[ai-agent] ${msg}`);
              send({ type: "error", message: msg });
              break;
            }
          }

          if (writtenThisTurn.length > 0 && autoHealAttempts < MAX_AUTO_HEAL) {
            // ── Phase 7: Self-Healing — apply deterministic auto-fixes
            // BEFORE asking the LLM to repair. This handles the most common
            // failure modes (missing imports, @/ aliases, missing default
            // export) without burning a costly LLM round-trip.
            let autoFixed: AutoFix[] = [];
            try {
              const af = await autoFixBatch(ctx, writtenThisTurn);
              autoFixed = af.fixes;
              if (autoFixed.length > 0) {
                console.log(
                  `[ai-agent] auto-fix applied ${autoFixed.length} repair(s) across ${af.changedPaths.length} file(s):\n${
                    autoFixed.map((f) => `  ✓ ${f.path}: ${f.fix}`).join("\n")
                  }`,
                );
                send({
                  type: "auto_fix",
                  count: autoFixed.length,
                  changed_paths: af.changedPaths,
                  fixes: autoFixed.slice(0, 20),
                });
              }
            } catch (afErr) {
              console.warn("[ai-agent] auto-fix engine failed:", afErr);
            }

            const v = await validateProject(ctx, writtenThisTurn);
            // Drop issues for files we've already given up on (false positives).
            const liveIssues = v.issues.filter((i) => !suppressedFiles.has(i.path));
            if (!v.ok && liveIssues.length > 0) {
              for (const i of liveIssues) {
                const next = (perFileHealCount.get(i.path) ?? 0) + 1;
                perFileHealCount.set(i.path, next);
                if (next >= MAX_AUTO_HEAL) {
                  suppressedFiles.add(i.path);
                  console.log(
                    `[ai-agent] suppressing validator for ${i.path} after ${next} failed heal attempts (likely false positive)`,
                  );
                }
              }
              autoHealAttempts++;
              const issueText = liveIssues
                .slice(0, 12)
                .map((i) => {
                  const sev = i.severity === "warn" ? "⚠️" : "❌";
                  const hint = i.hint ? `\n   → ${i.hint}` : "";
                  return `${sev} ${i.path}: ${i.problem}${hint}`;
                })
                .join("\n");

              // Pull recent runtime errors and translate to actionable hints.
              let runtimeHintBlock = "";
              try {
                const { data: recentErrs } = await ctx.supabase
                  .from("project_error_history")
                  .select("file_path, error_message")
                  .eq("project_id", ctx.projectId)
                  .order("created_at", { ascending: false })
                  .limit(5);
                const hints: string[] = [];
                for (const e of (recentErrs ?? []) as any[]) {
                  const hint = classifyRuntimeError(e.error_message);
                  if (hint) hints.push(`  • ${(e.file_path || "?")}: ${hint}`);
                }
                if (hints.length > 0) {
                  runtimeHintBlock =
                    "\n\nRuntime/console errors detected — actionable hints:\n" +
                    hints.join("\n");
                }
              } catch (_) { /* non-fatal */ }

              const fixedBlock = autoFixed.length > 0
                ? `\n\n✅ Auto-fix engine already applied ${autoFixed.length} repair(s):\n${
                    autoFixed.slice(0, 8).map((f) => `  • ${f.path}: ${f.fix}`).join("\n")
                  }\n(These are saved — do not re-do them.)`
                : "";

              // Log full issue list so we can debug repair-loop causes from edge logs.
              console.log(
                `[ai-agent] auto-verify FAILED attempt=${autoHealAttempts}/${MAX_AUTO_HEAL} model=${activeModel} issues=${liveIssues.length}:\n${issueText}`,
              );
              send({
                type: "auto_verify",
                ok: false,
                checked: v.checked,
                issue_count: liveIssues.length,
                attempt: autoHealAttempts,
                auto_fixes_applied: autoFixed.length,
                issues: liveIssues.slice(0, 12).map((i) => ({
                  path: i.path,
                  problem: i.problem,
                  severity: i.severity,
                })),
              });
              conversation.push({
                role: "user",
                content:
                  `[Auto-verify failed (attempt ${autoHealAttempts}/${MAX_AUTO_HEAL}). ` +
                  `${liveIssues.length} issue(s) remaining in files you just wrote:\n\n${issueText}` +
                  `${fixedBlock}${runtimeHintBlock}\n\n` +
                  `Read the affected file(s) if needed, then fix all REMAINING issues with write_file/edit_file. ` +
                  `Do NOT write a final summary until validation passes.]`,
              });
              continue;
            } else {
              // Validation green — reset the consecutive-write counter so the
              // next batch of legitimate writes isn't punished.
              consecutiveBulkWriteTurns = 0;
              send({
                type: "auto_verify",
                ok: true,
                checked: v.checked,
                issue_count: 0,
                auto_fixes_applied: autoFixed.length,
              });
            }
          }

          if (iter === MAX_LOOP_ITERATIONS - 1) {
            send({
              type: "error",
              message: `Agent loop hit the safety limit of ${MAX_LOOP_ITERATIONS} iterations without finishing.`,
            });
            break; // defensive — ensure we exit even if loop condition changes later
          }
        }
      } catch (err: any) {
        console.error("agent loop error:", err);
        send({ type: "error", message: err?.message ?? "Agent error" });
      } finally {
        __closed = true;
        try { controller.close(); } catch { /* already closed by client */ }
      }
    },
    cancel() {
      // Client aborted (refresh / tab close). Flag so in-flight send() calls
      // become no-ops instead of throwing.
      __closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      ...corsHeaders,
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
});
