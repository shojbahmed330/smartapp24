// Dynamic context builder — assembles per-turn enrichment for the agent:
//   1. Project tree summary (top files in sandbox)
//   2. @file mentions from last user message → inject file contents
//   3. Sliding window: summarize older messages, keep last 20 verbatim
//   4. Project memory rules from project_memory table
//
// Returns a single string to inject as a system message, plus the
// (possibly trimmed) message list to send to the model.

import type { DaytonaSandbox } from "./daytona.ts";
import type { UIMessage } from "npm:ai@5.0.26";

const RECENT_KEEP = 6;          // keep a short local window; older is summarized
const KEEP_VERBATIM_TAIL = 1;   // only the current/latest user msg stays verbatim
const MAX_TOOL_OUTPUT_CHARS = 320; // compress historical tool outputs to ~80 tokens
const MAX_FILES_TREE = 30;
const MAX_MENTIONS = 3;        // user usually mentions 2-3; 8 was overkill
const MAX_HEAD_BYTES = 1500;   // first slice (imports, types, top-level decls)
const MAX_TAIL_BYTES = 1000;   // last slice (exports, default export, hooks)
const SMALL_FILE_THRESHOLD = MAX_HEAD_BYTES + MAX_TAIL_BYTES + 400; // send whole file under this
const MAX_MEMORY = 20;

function extractText(m: any): string {
  if (typeof m?.content === "string") return m.content;
  const parts = m?.parts ?? [];
  if (Array.isArray(parts)) {
    return parts.filter((p: any) => p?.type === "text").map((p: any) => p.text).join("\n");
  }
  return "";
}

// Quick non-cryptographic hash so we can log cache invalidations cheaply.
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

// Compact tree — used ONLY on the very first turn so the agent has a sense
// of what the scaffold contains. Subsequent turns rely on the deferred
// `project_tree` / `list_dir` tools, saving ~1 000 tokens per turn.
// Files are grouped by directory and config/test/.d.ts noise is filtered out.
async function projectTree(sandbox: DaytonaSandbox, cwd: string): Promise<{ tree: string; hash: string; count: number }> {
  try {
    const r = await sandbox.exec(
      `find . -path ./node_modules -prune -o -path ./.git -prune -o -path ./dist -prune -o -path ./build -prune -o -path ./.next -prune -o -path ./android -prune -o -path ./ios -prune -o -type f \\( -name '*.tsx' -o -name '*.ts' -o -name '*.css' -o -name '*.html' -o -name 'package.json' -o -name 'tailwind.config.*' -o -name 'vite.config.*' -o -name 'capacitor.config.*' \\) ! -name '*.test.*' ! -name '*.spec.*' ! -name '*.d.ts' ! -name 'vite-env*' -printf '%p|%s|%T@\\n' 2>/dev/null | sort | head -n ${MAX_FILES_TREE * 4}`,
      cwd, 10,
    );
    const raw = String((r as any).stdout ?? (r as any).result ?? "").trim();
    if (!raw) return { tree: "", hash: "00000000", count: 0 };
    const lines = raw.split("\n");
    const hash = fnv1a(lines.join("\n"));
    const paths = lines.slice(0, MAX_FILES_TREE).map((l) => l.split("|")[0].replace(/^\.\//, ""));
    // Compact: group files by directory.
    const byDir = new Map<string, string[]>();
    for (const p of paths) {
      const idx = p.lastIndexOf("/");
      const dir = idx === -1 ? "." : p.slice(0, idx);
      const file = idx === -1 ? p : p.slice(idx + 1);
      if (!byDir.has(dir)) byDir.set(dir, []);
      byDir.get(dir)!.push(file);
    }
    const out: string[] = [];
    for (const [dir, files] of [...byDir.entries()].sort()) {
      out.push(`${dir}/  ${files.join(", ")}`);
    }
    return { tree: out.join("\n"), hash, count: paths.length };
  } catch { return { tree: "", hash: "00000000", count: 0 }; }
}

// Smart head+tail truncation: keep imports/types up top + exports/default down
// bottom; skip the middle. Common case has enough signal here; the agent can
// always pull the full file via read_file when needed.
function smartTruncate(content: string): { body: string; truncated: boolean } {
  const len = content.length;
  if (len <= SMALL_FILE_THRESHOLD) return { body: content, truncated: false };
  const head = content.slice(0, MAX_HEAD_BYTES);
  const tail = content.slice(-MAX_TAIL_BYTES);
  const skipped = len - MAX_HEAD_BYTES - MAX_TAIL_BYTES;
  const body =
    head +
    `\n\n… [middle ${skipped} bytes truncated — call read_file to fetch the full ${len}-byte source] …\n\n` +
    tail;
  return { body, truncated: true };
}

async function fileMentions(
  sandbox: DaytonaSandbox,
  cwd: string,
  text: string,
  history: UIMessage[],
): Promise<{ blobs: string[]; hash: string; deduped: number }> {
  const re = /@([a-zA-Z0-9_./\\-]+\.(?:tsx?|jsx?|css|json|md|html|svg))/g;
  const seen = new Set<string>();
  const blobs: string[] = [];
  const hashParts: string[] = [];
  let deduped = 0;

  // Build a haystack of prior conversation text — used to skip re-injecting
  // the same `@path (sha:HASH)` blob if it already appeared earlier.
  const historyHaystack = history
    .map((m) => extractText(m))
    .filter(Boolean)
    .join("\n");

  for (const m of text.matchAll(re)) {
    const path = m[1].replace(/^\/+/, "");
    if (seen.has(path)) continue;
    seen.add(path);
    if (seen.size > MAX_MENTIONS) break;
    try {
      const content = await sandbox.readFile(`${cwd}/${path}`);
      const fileHash = fnv1a(content);
      hashParts.push(`${path}:${fileHash}`);

      // Dedupe: same file+hash already shown earlier? Emit a 1-line stub.
      const marker = `@${path} (sha:${fileHash}`;
      if (historyHaystack.includes(marker)) {
        deduped++;
        blobs.push(`### @${path} (sha:${fileHash}) — unchanged since earlier in this conversation; call read_file if you need the body again.`);
        continue;
      }

      const { body, truncated } = smartTruncate(content);
      const header = truncated
        ? `### @${path} (sha:${fileHash}, ${content.length} bytes — head+tail)`
        : `### @${path} (sha:${fileHash})`;
      blobs.push(`${header}\n\`\`\`\n${body}\n\`\`\``);
    } catch { /* file not found, skip */ }
  }
  return { blobs, hash: fnv1a(hashParts.join("|")), deduped };
}

async function memoryRules(supabase: any, projectId: string, userId: string): Promise<string[]> {
  try {
    const { data } = await supabase
      .from("project_memory")
      .select("category, content, weight")
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .order("weight", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(MAX_MEMORY);
    return (data ?? []).map((m: any) => `- [${m.category}] ${m.content}`);
  } catch { return []; }
}

// Compress a long tool output to its first chunk + meta. Keeps enough signal
// for the agent to remember what happened without re-paying full token cost
// every turn (build_app errors, file dumps, smoke logs, etc.).
function compactValue(value: any, max = MAX_TOOL_OUTPUT_CHARS): any {
  if (value == null) return value;
  if (typeof value === "string") return value.length > max ? `${value.slice(0, max)}…` : value;
  if (Array.isArray(value)) return value.slice(0, 8).map((v) => compactValue(v, Math.max(80, Math.floor(max / 3))));
  if (typeof value !== "object") return value;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value).slice(0, 12)) {
    out[k] = compactValue(v, Math.max(80, Math.floor(max / 3)));
  }
  return out;
}

function compressToolOutput(output: any): { value: any; compressed: boolean } {
  if (output == null) return { value: output, compressed: false };
  if (typeof output === "string") {
    if (output.length <= MAX_TOOL_OUTPUT_CHARS) return { value: output, compressed: false };
    const lines = output.split("\n");
    const headLines = lines.slice(0, 12).join("\n");
    return {
      value: `${headLines.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n… [truncated — original ${output.length} chars / ${lines.length} lines; call the tool again or read_file for full output]`,
      compressed: true,
    };
  }
  try {
    const json = JSON.stringify(output);
    if (json.length <= MAX_TOOL_OUTPUT_CHARS) return { value: output, compressed: false };
    // Preserve top-level status/ok/error keys if present, drop heavy bodies.
    const meta: Record<string, any> = {};
    if (typeof output === "object") {
      for (const k of ["ok", "status", "success", "error", "errorCount", "exitCode", "path", "count", "iteration", "repeated", "hint"]) {
        if (k in output) meta[k] = (output as any)[k];
      }
      if (Array.isArray((output as any).errors)) meta.errors = compactValue((output as any).errors.slice(0, 3));
      if (Array.isArray((output as any).entries)) meta.entries = compactValue((output as any).entries.slice(0, 20));
      if (typeof (output as any).content === "string") meta.content_preview = compactValue((output as any).content);
    }
    return {
      value: {
        ...meta,
        _truncated: true,
        _originalChars: json.length,
        _preview: json.slice(0, MAX_TOOL_OUTPUT_CHARS) + "…",
      },
      compressed: true,
    };
  } catch {
    return { value: output, compressed: false };
  }
}

function compressToolInput(input: any): { value: any; compressed: boolean } {
  if (input == null) return { value: input, compressed: false };
  const raw = typeof input === "string" ? input : JSON.stringify(input);
  if (raw.length <= MAX_TOOL_OUTPUT_CHARS) return { value: input, compressed: false };
  if (typeof input !== "object" || Array.isArray(input)) {
    return { value: compactValue(input), compressed: true };
  }
  const meta: Record<string, any> = {};
  for (const k of ["path", "command", "query", "name", "pattern", "packages", "timeout_sec"]) {
    if (k in input) meta[k] = compactValue((input as any)[k]);
  }
  for (const k of ["content", "old_string", "new_string", "replacement", "spec_content"]) {
    if (typeof (input as any)[k] === "string") meta[`${k}_preview`] = compactValue((input as any)[k]);
  }
  return {
    value: { ...meta, _truncatedInput: true, _originalChars: raw.length },
    compressed: true,
  };
}

// Walk recent messages and compress tool-call outputs in all but the last
// KEEP_VERBATIM_TAIL messages. Big saver on tool-heavy turns (build_app
// errors, smoke test logs, file reads): ~2000 → ~200 tokens per old result.
function compressOldToolResults(messages: UIMessage[]): { messages: UIMessage[]; compressedCount: number } {
  if (messages.length <= KEEP_VERBATIM_TAIL) return { messages, compressedCount: 0 };
  const cutoff = messages.length - KEEP_VERBATIM_TAIL;
  let compressedCount = 0;
  const out = messages.map((msg, idx) => {
    if (idx >= cutoff) return msg;
    const parts = (msg as any).parts;
    if (!Array.isArray(parts)) return msg;
    let touched = false;
    const newParts = parts.map((p: any) => {
      if (!p || typeof p !== "object") return p;
      const isToolPart = typeof p.type === "string" && p.type.startsWith("tool-");
      if (!isToolPart) return p;
      // ai sdk v5: tool parts carry { state, input, output, ... }
      let next = p;
      if (p.input !== undefined) {
        const { value, compressed } = compressToolInput(p.input);
        if (compressed) {
          touched = true;
          compressedCount++;
          next = { ...next, input: value };
        }
      }
      if (p.output !== undefined) {
        const { value, compressed } = compressToolOutput(p.output);
        if (compressed) {
          touched = true;
          compressedCount++;
          next = { ...next, output: value };
        }
      }
      return next;
    });
    return touched ? { ...(msg as any), parts: newParts } : msg;
  });
  return { messages: out, compressedCount };
}

async function summarizeOlder(older: UIMessage[]): Promise<string | null> {
  const key = Deno.env.get("LOVABLE_API_KEY");
  if (!key || older.length === 0) return null;
  const flat = older
    .map((m) => `[${m.role}] ${extractText(m).slice(0, 600)}`)
    .join("\n\n")
    .slice(0, 12_000);
  try {
    const r = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash-lite",
        messages: [
          { role: "system", content: "Summarize this user↔agent coding conversation in ≤200 words. Capture: explicit user requests, decisions, files created/edited, unresolved errors, current state. Bullet form. No fluff." },
          { role: "user", content: flat },
        ],
      }),
    });
    if (!r.ok) return null;
    const data = await r.json();
    const out = data?.choices?.[0]?.message?.content;
    return typeof out === "string" ? out.trim() : null;
  } catch { return null; }
}

export interface DynamicContext {
  contextSystem: string | null;
  messages: UIMessage[];
}

export async function buildDynamicContext(opts: {
  sandbox: DaytonaSandbox;
  supabase: any;
  projectId: string;
  userId: string;
  messages: UIMessage[];
  cwd?: string;
  isFirstTurn?: boolean;
}): Promise<DynamicContext> {
  const cwd = opts.cwd ?? "/root/app";
  const sections: string[] = [];

  // Run independent fetches in parallel
  const lastUser = [...opts.messages].reverse().find((m) => m.role === "user");
  const lastUserText = lastUser ? extractText(lastUser) : "";

  const older = opts.messages.length > RECENT_KEEP
    ? opts.messages.slice(0, opts.messages.length - RECENT_KEEP)
    : [];
  const recentRaw = older.length ? opts.messages.slice(-RECENT_KEEP) : opts.messages;
  // Compress old tool outputs (everything except the tail) — biggest token win.
  const { messages: recent, compressedCount } = compressOldToolResults(recentRaw);

  // Tree is ONLY fetched on the first turn now. Later turns rely on the
  // deferred `project_tree` and `list_dir` tools — saves ~1 000 tokens/turn.
  const wantTree = !!opts.isFirstTurn;

  const [treeRes, mentionRes, rules, summary] = await Promise.all([
    wantTree
      ? projectTree(opts.sandbox, cwd)
      : Promise.resolve({ tree: "", hash: "skipped", count: 0 }),
    lastUserText
      ? fileMentions(opts.sandbox, cwd, lastUserText, opts.messages.slice(0, -1))
      : Promise.resolve({ blobs: [], hash: "00000000", deduped: 0 }),
    memoryRules(opts.supabase, opts.projectId, opts.userId),
    older.length ? summarizeOlder(older) : Promise.resolve(null),
  ]);

  console.log(
    `[ctx] tree=${treeRes.hash}${wantTree ? `(${treeRes.count})` : ""} ` +
    `mentions=${mentionRes.hash}${mentionRes.deduped ? `(deduped:${mentionRes.deduped})` : ""} rules=${rules.length} ` +
    `recent=${recent.length} older=${older.length} compressedTools=${compressedCount}` +
    `${summary ? " summary=on" : ""}`,
  );

  if (rules.length) {
    sections.push(`## Project memory — rules the user has set, follow them:\n${rules.join("\n")}`);
  }
  if (treeRes.tree) {
    sections.push(
      `## Initial project files (${treeRes.count}, fingerprint:${treeRes.hash}) — first-turn snapshot only.\n` +
      `Future turns: call \`project_tree\` (deferred — find via tool_search) or \`list_dir\` on demand.\n` +
      "```\n" + treeRes.tree + "\n```",
    );
  } else if (!wantTree) {
    sections.push(
      "## Project files\n" +
      "Tree is not auto-injected each turn. Call `list_dir` (eager) or `project_tree` (deferred — `tool_search(\"project tree\")`) when you need to know what exists.",
    );
  }
  if (mentionRes.blobs.length) {
    sections.push(`## Files referenced by the user with @mention (hash:${mentionRes.hash}):\n${mentionRes.blobs.join("\n\n")}`);
  }
  if (summary) {
    sections.push(`## Earlier conversation summary (older messages compressed):\n${summary}`);
  }

  return {
    contextSystem: sections.length ? sections.join("\n\n") : null,
    messages: recent,
  };
}
