// Heuristic validator: detect when an LLM output was truncated mid-file
// (e.g. token cap hit while streaming a long write_file). When validation
// fails, the tool returns ok:false WITHOUT writing the file, so the agent
// retries with a fresh complete write instead of saving half a component.

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|json|css|scss|html)$/i;

const TRUNCATION_TAILS = [
  /\/\/\s*\.{3,}\s*(rest|continue|truncated|more)?[^\n]*$/i,
  /\/\*\s*\.{3,}[^*]*\*\/\s*$/,
  /\.{3,}\s*$/,
  /<<<\s*TRUNCATED\s*>>>/i,
];

function balanced(content: string): { ok: boolean; reason?: string } {
  // Strip strings + comments before counting brackets to avoid false negatives.
  const stripped = content
    .replace(/\\./g, "")            // escaped chars
    .replace(/`[\s\S]*?`/g, "``")   // template literals
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/\/\/[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const counts: Record<string, number> = { "{": 0, "}": 0, "(": 0, ")": 0, "[": 0, "]": 0 };
  for (const ch of stripped) if (ch in counts) counts[ch]++;
  if (counts["{"] !== counts["}"]) return { ok: false, reason: `unbalanced braces (${counts["{"]} open, ${counts["}"]} close)` };
  if (counts["("] !== counts[")"]) return { ok: false, reason: `unbalanced parens (${counts["("]}/${counts[")"]})` };
  if (counts["["] !== counts["]"]) return { ok: false, reason: `unbalanced brackets (${counts["["]}/${counts["]"]})` };
  return { ok: true };
}

export function validateWriteContent(path: string, content: string):
  { ok: true } | { ok: false; reason: string } {
  if (!CODE_EXT.test(path)) return { ok: true };
  if (content.length === 0) return { ok: false, reason: "empty content" };

  const trimmed = content.trimEnd();
  for (const re of TRUNCATION_TAILS) {
    if (re.test(trimmed.split("\n").slice(-3).join("\n"))) {
      return { ok: false, reason: "file ends with a truncation marker (…) — looks incomplete" };
    }
  }

  // JSX/TSX must end with a closing tag, `;`, `}`, or `)` — never a comma or bare identifier.
  const lastChar = trimmed.slice(-1);
  if (![";", "}", ")", "]", ">", "`", '"', "'"].includes(lastChar)) {
    // CSS/JSON have their own tails; only enforce for .ts/.tsx/.js/.jsx.
    if (/\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(path)) {
      return { ok: false, reason: `file ends with "${lastChar}" — likely cut off mid-statement` };
    }
  }

  if (/\.(ts|tsx|js|jsx|mjs|cjs|json)$/i.test(path)) {
    const b = balanced(content);
    if (!b.ok) return { ok: false, reason: b.reason! };
  }

  return { ok: true };
}
