// Aggressive turn-level history compression.
//
// `contextCompression.ts` already shrinks individual tool inputs/outputs.
// This file goes one level higher: when there are many old turns, fold the
// oldest N into a single `[older turns summary]` system message so the model
// keeps situational awareness without paying full per-turn token cost.
//
// Strategy:
//   - Always preserve the LAST `keepRecent` messages verbatim.
//   - Older messages → produce a 1-message bullet summary:
//       • user asks
//       • files touched (deduped)
//       • tools used (counts)
//       • last assistant text snippet
//   - Returns the summary message + the verbatim tail.

import type { UIMessage } from "npm:ai@5.0.26";

const DEFAULT_KEEP = 12;
const MAX_FILES_LIST = 20;
const MAX_USER_QUOTE = 90;

function textOf(m: any): string {
  if (typeof m?.content === "string") return m.content;
  const parts = m?.parts;
  if (Array.isArray(parts)) {
    return parts.filter((p: any) => p?.type === "text").map((p: any) => p.text || "").join(" ");
  }
  return "";
}

function collectToolStats(messages: any[]): { tools: Record<string, number>; files: Set<string> } {
  const tools: Record<string, number> = {};
  const files = new Set<string>();
  for (const m of messages) {
    const parts = m?.parts;
    if (!Array.isArray(parts)) continue;
    for (const p of parts) {
      if (!p?.type?.startsWith?.("tool-")) continue;
      const name = p.type.slice(5);
      tools[name] = (tools[name] ?? 0) + 1;
      const path = p?.input?.path;
      if (typeof path === "string") files.add(path);
    }
  }
  return { tools, files };
}

export interface CompressionResult {
  messages: UIMessage[];
  summarized: number;
}

export function compressHistory(messages: UIMessage[], keepRecent = DEFAULT_KEEP): CompressionResult {
  if (messages.length <= keepRecent + 2) return { messages, summarized: 0 };

  const cut = messages.length - keepRecent;
  const old = messages.slice(0, cut) as any[];
  const tail = messages.slice(cut);

  const userQs: string[] = [];
  let lastAssistant = "";
  for (const m of old) {
    if (m.role === "user") {
      const t = textOf(m).trim();
      if (t) userQs.push(t.slice(0, MAX_USER_QUOTE));
    } else if (m.role === "assistant") {
      const t = textOf(m).trim();
      if (t) lastAssistant = t.slice(0, 220);
    }
  }
  const { tools, files } = collectToolStats(old);
  const toolLine = Object.entries(tools)
    .sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([k, v]) => `${k}×${v}`).join(", ");
  const fileList = [...files].slice(0, MAX_FILES_LIST);

  const summary = [
    `[older turns summary — ${old.length} msgs folded]`,
    userQs.length ? `User asked: ${userQs.slice(0, 6).map((q) => `“${q}”`).join("; ")}` : "",
    toolLine ? `Tools used: ${toolLine}` : "",
    fileList.length ? `Files touched: ${fileList.join(", ")}${files.size > fileList.length ? `, +${files.size - fileList.length} more` : ""}` : "",
    lastAssistant ? `Last assistant note: ${lastAssistant}` : "",
  ].filter(Boolean).join("\n");

  const summaryMsg: any = {
    id: `summary-${Date.now()}`,
    role: "system",
    parts: [{ type: "text", text: summary }],
  };

  return { messages: [summaryMsg, ...tail] as UIMessage[], summarized: old.length };
}
