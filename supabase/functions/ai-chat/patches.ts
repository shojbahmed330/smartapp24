// Raw-text patch + code-block extraction helpers.
// All file writes and syntax patches use raw markdown extraction (no tool
// calls) to avoid JSON escape bugs that corrupt code with extra \n / \"
// characters. This module owns that extraction.

// Strip leaked patch-instruction marker comments that the AI sometimes copies
// verbatim from the diff-patch prompt example (e.g. "// new code that REPLACES
// lines 12-23 (inclusive) of the original file"). These are never valid in a
// generated source file and confuse the user.
export function stripPatchMarkerComments(code: string): string {
  if (!code) return code;
  return code
    .split("\n")
    .filter((ln) => {
      const t = ln.trim();
      if (!t.startsWith("//")) return true;
      if (/new code that REPLACES lines/i.test(t)) return false;
      if (/new single-line replacement for line/i.test(t)) return false;
      if (/of the original file\b/i.test(t) && /REPLACES|replacement/i.test(t)) return false;
      return true;
    })
    .join("\n");
}

// Pull a code block out of an AI markdown response. Handles ```tsx, ```ts,
// ```jsx, ```js, ```css, ```html, or plain ```. Returns the code WITHOUT the
// fences. If no fenced block, returns the trimmed input as-is.
export function extractCodeBlock(raw: string): string {
  if (!raw) return "";
  const text = raw.trim();
  const fenceRe = /```(?:tsx|ts|jsx|js|javascript|typescript|css|html|json)?\s*\r?\n([\s\S]*?)```/;
  const m = text.match(fenceRe);
  if (m && m[1]) return stripPatchMarkerComments(m[1].replace(/\s+$/g, "")) + "\n";
  return stripPatchMarkerComments(text) + (text.endsWith("\n") ? "" : "\n");
}

// Extract a numbered patch block from a raw AI reply. Expected format:
//   START_LINE: 12
//   END_LINE: 14
//   REPLACEMENT:
//   ```tsx
//   ...code...
//   ```
export function extractPatch(
  raw: string,
): { startLine: number; endLine: number; replacement: string } | null {
  if (!raw) return null;
  const startMatch = raw.match(/START_LINE\s*[:=]\s*(\d+)/i);
  const endMatch = raw.match(/END_LINE\s*[:=]\s*(\d+)/i);
  if (!startMatch || !endMatch) return null;
  const startLine = parseInt(startMatch[1], 10);
  const endLine = parseInt(endMatch[1], 10);
  const afterEnd = raw.slice(raw.indexOf(endMatch[0]) + endMatch[0].length);
  const replacement = extractCodeBlock(afterEnd);
  if (!Number.isFinite(startLine) || !Number.isFinite(endLine)) return null;
  return { startLine, endLine, replacement: replacement.replace(/\n$/, "") };
}

// Extract MULTIPLE patches from one AI reply. Each patch must be marked with:
//   @@ PATCH @@
//   START_LINE: x
//   END_LINE: y
//   REPLACEMENT:
//   ```tsx
//   ...code...
//   ```
// Patches are returned in REVERSE line order so they can be applied without
// recomputing offsets.
export function extractMultiPatches(
  raw: string,
): { startLine: number; endLine: number; replacement: string }[] {
  if (!raw) return [];
  const patches: { startLine: number; endLine: number; replacement: string }[] = [];
  const chunks = raw.split(/@@\s*PATCH\s*@@/i).map((c) => c.trim()).filter(Boolean);
  for (const chunk of chunks) {
    const p = extractPatch(chunk);
    if (p) patches.push(p);
  }
  patches.sort((a, b) => b.startLine - a.startLine);
  return patches;
}

// Apply a list of patches (already sorted descending by startLine) to a file's
// lines. Returns the new content. Out-of-range patches are clamped.
export function applyPatches(
  original: string,
  patches: { startLine: number; endLine: number; replacement: string }[],
): string {
  let lines = original.split("\n");
  for (const p of patches) {
    const s = Math.max(1, Math.min(lines.length, p.startLine));
    const e = Math.max(s, Math.min(lines.length, p.endLine));
    const before = lines.slice(0, s - 1);
    const after = lines.slice(e);
    const repl = p.replacement.split("\n");
    lines = [...before, ...repl, ...after];
  }
  return lines.join("\n");
}
