// Smart file retrieval — predict 1-3 files relevant to the user's last
// message, route, and recent errors WITHOUT a vector store. Uses
// cheap keyword + path-scoring heuristics so it adds <50 ms and ~200-1500
// extra tokens depending on hits.
//
// Token strategy:
//   - Skip entirely if user already used @mentions (handled elsewhere).
//   - Cache by content hash + dedupe against earlier turns (history grep).
//   - Send only the file HEAD (≤900 bytes). Agent reads full via read_file.

import type { DaytonaSandbox } from "./daytona.ts";

const MAX_PREDICTED = 3;
const HEAD_BYTES = 900;
const STOP = new Set([
  "the","and","for","with","that","this","from","into","what","when","why","how",
  "i","you","we","my","ami","amar","tumi","tomar","koro","kore","ki","kano","ei","oi",
  "page","app","add","fix","change","make","create","update","build","please","thanks",
  "error","issue","problem","help","need","want","not","work","working","working",
]);

function tokens(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? []).filter((t) => !STOP.has(t));
}

function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export interface PredictedFile {
  path: string;
  score: number;
  hash: string;
  head: string;
  truncated: boolean;
  fullBytes: number;
}

/**
 * Score every src file against (user query tokens + route tokens + error tokens).
 * Returns top N by score (≥2). Pure ripgrep — no embeddings, no extra LLM cost.
 */
export async function predictRelevantFiles(opts: {
  sandbox: DaytonaSandbox;
  cwd: string;
  query: string;
  route?: string;
  errorText?: string;
  excludePaths?: Set<string>;
  historyHaystack?: string;
}): Promise<{ files: PredictedFile[]; hash: string; deduped: number }> {
  const { sandbox, cwd } = opts;
  const queryToks = new Set([
    ...tokens(opts.query ?? ""),
    ...tokens(opts.route ?? ""),
    ...tokens(opts.errorText ?? ""),
  ]);
  if (queryToks.size === 0) return { files: [], hash: "00000000", deduped: 0 };

  // Cap pattern length to keep ripgrep snappy.
  const pat = [...queryToks].slice(0, 12).map((t) => t.replace(/[^\w]/g, "")).filter(Boolean).join("|");
  if (!pat) return { files: [], hash: "00000000", deduped: 0 };

  // Count hits per file (ripgrep -c).
  let raw = "";
  try {
    const r = await sandbox.exec(
      `rg -ci --glob '*.tsx' --glob '*.ts' --glob '*.jsx' --glob '*.js' --glob '*.css' ` +
      `--glob '!node_modules' --glob '!dist' --glob '!build' --glob '!.next' ` +
      `'${pat}' src 2>/dev/null | head -n 30 || true`,
      cwd, 8,
    );
    raw = String((r as any).stdout ?? (r as any).result ?? "");
  } catch { return { files: [], hash: "00000000", deduped: 0 }; }

  const scored: { path: string; score: number }[] = [];
  for (const line of raw.split("\n")) {
    const idx = line.lastIndexOf(":");
    if (idx === -1) continue;
    const path = line.slice(0, idx).trim();
    const count = parseInt(line.slice(idx + 1), 10);
    if (!path || !count || count < 1) continue;
    if (opts.excludePaths?.has(path)) continue;

    // Path bonuses: route segment, page/component name match.
    let pathBonus = 0;
    const routeBits = (opts.route ?? "").toLowerCase().split("/").filter(Boolean);
    for (const seg of routeBits) if (path.toLowerCase().includes(seg)) pathBonus += 2;
    if (/\/(pages|components|hooks)\//.test(path)) pathBonus += 1;

    scored.push({ path, score: count + pathBonus });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored.filter((s) => s.score >= 2).slice(0, MAX_PREDICTED);

  const out: PredictedFile[] = [];
  const hashParts: string[] = [];
  let deduped = 0;
  for (const s of top) {
    try {
      const content = await sandbox.readFile(`${cwd}/${s.path}`);
      const hash = fnv1a(content);
      hashParts.push(`${s.path}:${hash}`);
      // Dedupe against earlier turns.
      if (opts.historyHaystack && opts.historyHaystack.includes(`${s.path} (auto-sha:${hash}`)) {
        deduped++;
        continue;
      }
      const truncated = content.length > HEAD_BYTES;
      out.push({
        path: s.path, score: s.score, hash,
        head: truncated ? content.slice(0, HEAD_BYTES) : content,
        truncated, fullBytes: content.length,
      });
    } catch { /* file missing */ }
  }
  return { files: out, hash: fnv1a(hashParts.join("|")), deduped };
}

/** Render predicted files into a compact context section. */
export function renderPredictedFiles(files: PredictedFile[]): string {
  if (files.length === 0) return "";
  const blobs = files.map((f) => {
    const header = f.truncated
      ? `### ~${f.path} (auto-sha:${f.hash}, head ${HEAD_BYTES}/${f.fullBytes}B, score:${f.score})`
      : `### ~${f.path} (auto-sha:${f.hash}, score:${f.score})`;
    return `${header}\n\`\`\`\n${f.head}\n\`\`\``;
  });
  return `## Files I auto-loaded that look relevant (call read_file for full body):\n${blobs.join("\n\n")}`;
}
