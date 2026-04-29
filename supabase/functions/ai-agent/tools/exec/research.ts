// ═══════════════════════════════════════════════════════════════════════════
// TOOL EXECUTORS — Research (7 handlers)
// ───────────────────────────────────────────────────────────────────────────
// Handlers for tools defined in ../schemas/research.ts. Dispatched by
// ./index.ts → execTool(name, args, ctx, callId).
// ═══════════════════════════════════════════════════════════════════════════

import type { ToolContext } from "../../types.ts";
import { getSnippetByName, listSnippetNamesForDomain } from "../../snippets.ts";

export type ToolHandler = (
  args: any,
  ctx: ToolContext,
  callId: string,
) => Promise<{ result: any; askUser?: boolean }>;

export const exec_web_search: ToolHandler = async (args, ctx, callId) => {
if (typeof args.query !== "string" || args.query.length === 0) {
  return { result: { error: "query required" } };
}
const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 10);

// ── 1. Tavily (preferred — proper search API, no bot blocks) ──
const tavilyKey = Deno.env.get("TAVILY_API_KEY");
if (tavilyKey) {
  try {
    const r = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: tavilyKey,
        query: args.query,
        max_results: limit,
        search_depth: "basic",
        include_answer: false,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (r.ok) {
      const data = await r.json();
      const results = (data.results || []).slice(0, limit).map((it: any) => ({
        title: String(it.title || "").slice(0, 200),
        url: it.url,
        snippet: String(it.content || "").slice(0, 300),
      }));
      return {
        result: { query: args.query, count: results.length, results, provider: "tavily" },
      };
    }
    console.warn("[web_search] tavily failed", r.status, "— falling back to DDG");
  } catch (e: any) {
    console.warn("[web_search] tavily error", e?.message, "— falling back to DDG");
  }
}

// ── 2. DuckDuckGo HTML fallback (often bot-blocked) ──
try {
  const r = await fetch(
    `https://duckduckgo.com/html/?q=${encodeURIComponent(args.query)}`,
    { headers: { "User-Agent": "Mozilla/5.0 (compatible; LovableAgent/1.0)" } },
  );
  if (!r.ok) {
    return {
      result: {
        error: `search failed: ${r.status}. Set TAVILY_API_KEY secret for reliable web search.`,
      },
    };
  }
  const html = await r.text();
  const results: { title: string; url: string; snippet: string }[] = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null && results.length < limit) {
    const stripTags = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    let url = m[1];
    const u = url.match(/uddg=([^&]+)/);
    if (u) try { url = decodeURIComponent(u[1]); } catch {}
    results.push({
      title: stripTags(m[2]).slice(0, 200),
      url,
      snippet: stripTags(m[3]).slice(0, 300),
    });
  }
  if (results.length === 0) {
    return {
      result: {
        query: args.query,
        count: 0,
        results: [],
        warning: "DuckDuckGo returned no parseable results (likely bot-blocked). Add TAVILY_API_KEY secret for reliable search.",
      },
    };
  }
  return { result: { query: args.query, count: results.length, results, provider: "duckduckgo" } };
} catch (e: any) {
  return { result: { error: `search error: ${e?.message ?? e}` } };
}
};

export const exec_fetch_url: ToolHandler = async (args, ctx, callId) => {
if (typeof args.url !== "string" || !/^https?:\/\//.test(args.url)) {
  return { result: { error: "valid http(s) url required" } };
}
try {
  const r = await fetch(args.url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; LovableAgent/1.0)" },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) return { result: { error: `fetch failed: ${r.status}`, url: args.url } };
  const ct = r.headers.get("content-type") || "";
  let body = await r.text();
  if (/html/i.test(ct)) {
    // Strip scripts/styles, then tags
    body = body
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  const truncated = body.length > 8000;
  return {
    result: {
      url: args.url,
      content_type: ct,
      length: body.length,
      truncated,
      content: body.slice(0, 8000),
    },
  };
} catch (e: any) {
  return { result: { error: `fetch error: ${e?.message ?? e}` } };
}
};

export const exec_lookup_npm_package: ToolHandler = async (args, ctx, callId) => {
if (typeof args.name !== "string" || !args.name.trim()) {
  return { result: { error: "name (string) required" } };
}
try {
  const r = await fetch(`https://registry.npmjs.org/${encodeURIComponent(args.name)}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) return { result: { error: `npm registry: ${r.status}`, name: args.name } };
  const j: any = await r.json();
  const latest = j["dist-tags"]?.latest;
  const meta = latest ? j.versions?.[latest] : null;
  return {
    result: {
      name: j.name,
      latest_version: latest,
      description: j.description ?? meta?.description ?? null,
      homepage: j.homepage ?? null,
      repository: typeof j.repository === "object" ? j.repository?.url : j.repository,
      license: j.license ?? meta?.license ?? null,
      keywords: (j.keywords ?? []).slice(0, 12),
      readme_url: `https://www.npmjs.com/package/${j.name}`,
      types: meta?.types || meta?.typings || null,
      dependencies: meta?.dependencies ? Object.keys(meta.dependencies).slice(0, 20) : [],
    },
  };
} catch (e: any) {
  return { result: { error: `lookup failed: ${e?.message ?? e}` } };
}
};

export const exec_read_attachment: ToolHandler = async (args, ctx, callId) => {
const list = ctx.attachments ?? [];
if (!args.name) {
  return {
    result: {
      count: list.length,
      attachments: list.map((a) => ({ name: a.name, kind: a.kind, size: a.size, mime: a.mime })),
      note: list.some((a) => a.kind === "image")
        ? "Image attachments are already visible in your context — describe/use them directly without calling this tool."
        : undefined,
    },
  };
}
const found = list.find((a) => a.name === args.name);
if (!found) {
  return { result: { error: `Attachment "${args.name}" not found.`, available: list.map((a) => a.name) } };
}
if (found.kind === "image") {
  return { result: { name: found.name, kind: "image", note: "Image already visible in context — reference it directly." } };
}
return {
  result: {
    name: found.name,
    kind: found.kind,
    size: found.size,
    mime: found.mime,
    content: found.content,
  },
};
};

export const exec_read_console_logs: ToolHandler = async (args, ctx, callId) => {
const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
let q = ctx.supabase
  .from("project_error_history")
  .select("file_path, error_message, error_stack, fix_kind, created_at")
  .eq("project_id", ctx.projectId)
  .order("created_at", { ascending: false })
  .limit(limit);
const { data, error } = await q;
if (error) return { result: { error: error.message } };
let rows = (data ?? []) as any[];
if (typeof args.search === "string" && args.search.length > 0) {
  const needle = args.search.toLowerCase();
  rows = rows.filter((r) =>
    (r.error_message || "").toLowerCase().includes(needle),
  );
}
return {
  result: {
    count: rows.length,
    entries: rows.map((r) => ({
      file: r.file_path,
      kind: r.fix_kind,
      message: r.error_message,
      stack: r.error_stack ? String(r.error_stack).slice(0, 500) : null,
      at: r.created_at,
    })),
  },
};
};

export const exec_read_network_requests: ToolHandler = async (args, ctx, callId) => {
const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
const errorsOnly = (args.status_filter ?? "errors") !== "all";
// Try a network-events table; if it doesn't exist, fall back to project_error_history with kind=network.
let q = ctx.supabase
  .from("project_error_history")
  .select("file_path, error_message, error_stack, fix_kind, created_at")
  .eq("project_id", ctx.projectId)
  .order("created_at", { ascending: false })
  .limit(limit * 3);
const { data, error } = await q;
if (error) return { result: { error: error.message } };
let rows = (data ?? []) as any[];
// Filter for network-ish entries
rows = rows.filter((r) => {
  const msg = String(r.error_message || "");
  return /\b(fetch|network|cors|http|status\s*[45]\d\d|failed to fetch|xhr|api)\b/i.test(msg) ||
         String(r.fix_kind || "").includes("network");
});
if (errorsOnly) {
  rows = rows.filter((r) => /\b(fail|error|[45]\d\d)\b/i.test(String(r.error_message || "")));
}
rows = rows.slice(0, limit);
return {
  result: {
    count: rows.length,
    entries: rows.map((r) => ({
      message: r.error_message,
      stack: r.error_stack ? String(r.error_stack).slice(0, 300) : null,
      at: r.created_at,
    })),
  },
};
};

export const exec_get_snippet: ToolHandler = async (args, ctx, callId) => {
if (typeof args.name !== "string" || !args.name.trim()) {
  return { result: { error: "name (string) required" } };
}
const snip = getSnippetByName(args.name);
if (!snip) {
  // Suggest valid names from the matched domain (if any) for guidance.
  const suggestions = ctx.matchedDomainId
    ? listSnippetNamesForDomain(ctx.matchedDomainId)
    : [];
  return {
    result: {
      error: `Snippet "${args.name}" not found.`,
      available: suggestions,
    },
  };
}
return {
  result: {
    name: snip.name,
    why: snip.why,
    uses: snip.uses ?? [],
    code: snip.code,
    note:
      "Adapt — don't copy verbatim. Rename identifiers, swap colors to your palette, wire to real props from your data layer.",
  },
};
};

export const RESEARCH_EXEC: Record<string, ToolHandler> = {
  web_search: exec_web_search,
  fetch_url: exec_fetch_url,
  lookup_npm_package: exec_lookup_npm_package,
  read_attachment: exec_read_attachment,
  read_console_logs: exec_read_console_logs,
  read_network_requests: exec_read_network_requests,
  get_snippet: exec_get_snippet,
};
