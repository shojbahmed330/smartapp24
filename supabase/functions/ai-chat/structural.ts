// Pre-Babel structural validator.
//
// Babel's error recovery is great at pointing out the FIRST syntax issue, but
// it surfaces only one error at a time and its messages are sometimes cryptic
// ("Unexpected token, expected ';'"). When the file has 50 missing semicolons,
// the loop:
//   1) parses → fails on line 12
//   2) auto-fixes one semicolon
//   3) re-parses → fails on line 13
//   4) repeats…
//
// This produces the noisy "🧹 Auto-fixed App.tsx: added 57 missing semicolons"
// chat log, and burns AI calls when the rewrite path kicks in.
//
// `preflightStructural()` runs BEFORE Babel and:
//   - Counts unbalanced brackets ()  []  {}  and unclosed JSX tags
//   - Scans every line for "obvious missing semicolon" patterns (statement
//     ends without a terminator AND next non-blank line starts a new
//     statement). Pure heuristics — never modifies code that's ambiguous.
//   - Returns a list of `StructuralIssue`s with line + a short human label.
//
// The caller decides what to do:
//   - Silent auto-fix: feed issues to a quiet local fixer, no chat noise
//   - Inject as hints: pass the issue summary into the AI rewrite prompt so
//     the model sees ALL problems at once instead of one-Babel-error at a time
//
// Returns `{ issues, hint }` where `hint` is a ready-to-paste markdown
// snippet the AI prompt can include.

export type StructuralIssueKind =
  | "missing_semicolon"
  | "unbalanced_paren"
  | "unbalanced_brace"
  | "unbalanced_bracket"
  | "unclosed_jsx"
  | "unclosed_string"
  | "unclosed_template"
  | "unclosed_block_comment";

export type StructuralIssue = {
  kind: StructuralIssueKind;
  line: number; // 1-indexed
  detail: string;
};

export type StructuralReport = {
  issues: StructuralIssue[];
  hint: string; // empty when no issues
  // True when issues are JSX/bracket cascades — caller should skip patch and
  // go straight to a full rewrite (a single semicolon won't save the file).
  isCascade: boolean;
};

const STMT_START =
  /^(import|export|const|let|var|return|throw|break|continue|await|yield|delete|void|typeof|[A-Za-z_$])/;

// A line-end is "terminator-friendly" when adding a semicolon would be wrong
// or pointless. Mirrors the conservative rule in autofix.ts so we don't
// double-report.
const SAFE_END = /[;,{}(\[\?\:\+\-\*\/&|=`>]\s*(?:\/\/.*)?$/;

const CONTROL_HEAD =
  /^(if|else|for|while|switch|do|try|catch|finally|function|class|interface|type|enum)\b/;

// Strip strings / template literals / comments from a single physical line so
// our bracket/semicolon scans don't get confused by `"const x = 1"` inside a
// string. We replace each removed span with spaces (same length) to preserve
// column numbers for diagnostics.
function stripNoise(line: string): string {
  let out = "";
  let i = 0;
  let inS: '"' | "'" | "`" | null = null;
  let inLineComment = false;
  while (i < line.length) {
    const ch = line[i];
    const nx = line[i + 1];
    if (inLineComment) {
      out += " ";
      i++;
      continue;
    }
    if (inS) {
      if (ch === "\\" && i + 1 < line.length) {
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === inS) inS = null;
      out += " ";
      i++;
      continue;
    }
    if (ch === "/" && nx === "/") {
      inLineComment = true;
      out += "  ";
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      inS = ch as any;
      out += " ";
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

// Walk the file once, return per-line stripped versions and global counters.
function scanFile(content: string): {
  stripped: string[];
  inTemplate: boolean;
  inBlockComment: boolean;
  inString: boolean;
  parens: number;
  braces: number;
  brackets: number;
} {
  const lines = content.split("\n");
  const stripped: string[] = [];
  let inTemplate = false;
  let inBlockComment = false;
  let inString = false;
  let parens = 0;
  let braces = 0;
  let brackets = 0;

  for (const raw of lines) {
    let working = "";
    let i = 0;
    let lineString: '"' | "'" | null = null;
    let lineComment = false;

    while (i < raw.length) {
      const ch = raw[i];
      const nx = raw[i + 1];

      if (inBlockComment) {
        if (ch === "*" && nx === "/") {
          inBlockComment = false;
          working += "  ";
          i += 2;
          continue;
        }
        working += " ";
        i++;
        continue;
      }
      if (inTemplate) {
        if (ch === "\\" && i + 1 < raw.length) {
          working += "  ";
          i += 2;
          continue;
        }
        if (ch === "`") {
          inTemplate = false;
        }
        working += " ";
        i++;
        continue;
      }
      if (lineString) {
        if (ch === "\\" && i + 1 < raw.length) {
          working += "  ";
          i += 2;
          continue;
        }
        if (ch === lineString) lineString = null;
        working += " ";
        i++;
        continue;
      }
      if (lineComment) {
        working += " ";
        i++;
        continue;
      }
      if (ch === "/" && nx === "*") {
        inBlockComment = true;
        working += "  ";
        i += 2;
        continue;
      }
      if (ch === "/" && nx === "/") {
        lineComment = true;
        working += "  ";
        i += 2;
        continue;
      }
      if (ch === "`") {
        inTemplate = true;
        working += " ";
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        lineString = ch as any;
        working += " ";
        i++;
        continue;
      }

      if (ch === "(") parens++;
      else if (ch === ")") parens--;
      else if (ch === "{") braces++;
      else if (ch === "}") braces--;
      else if (ch === "[") brackets++;
      else if (ch === "]") brackets--;

      working += ch;
      i++;
    }

    if (lineString) inString = true;
    stripped.push(working);
  }

  return { stripped, inTemplate, inBlockComment, inString, parens, braces, brackets };
}

// Cheap JSX balance check — counts `<Tag` opens vs `</Tag>` closes and
// `<Tag … />` self-closes. Only flags when delta != 0 and we have at least
// one JSX-looking token (so plain TS files don't trip it).
function jsxBalance(content: string): { delta: number; sawJsx: boolean; lastOpenLine: number } {
  const lines = content.split("\n");
  let opens = 0;
  let closes = 0;
  let selfClose = 0;
  let lastOpenLine = 0;

  for (let i = 0; i < lines.length; i++) {
    const ln = stripNoise(lines[i]);
    // self-closing: `<Tag ... />` — count then strip them out
    const sc = ln.match(/<[A-Z][\w.]*\b[^<>]*\/>/g);
    if (sc) selfClose += sc.length;
    // closing: `</Tag>`
    const cl = ln.match(/<\/[A-Z][\w.]*\s*>/g);
    if (cl) closes += cl.length;
    // opening: `<Tag` not followed by `/` before `>` on this line
    const op = ln.match(/<[A-Z][\w.]*\b/g);
    if (op) {
      // Subtract self-close hits that also matched the open pattern
      const realOpens = op.length - (sc?.length ?? 0);
      if (realOpens > 0) {
        opens += realOpens;
        lastOpenLine = i + 1;
      }
    }
  }

  const sawJsx = opens > 0 || closes > 0 || selfClose > 0;
  return { delta: opens - closes, sawJsx, lastOpenLine };
}

export function preflightStructural(path: string, content: string): StructuralReport {
  if (!/\.(tsx?|jsx?)$/.test(path) || !content.trim()) {
    return { issues: [], hint: "", isCascade: false };
  }

  const issues: StructuralIssue[] = [];
  const scan = scanFile(content);
  const lines = scan.stripped;

  // ── Bracket balance ──────────────────────────────────────────────────────
  if (scan.parens !== 0) {
    issues.push({
      kind: "unbalanced_paren",
      line: lines.length,
      detail: `Parentheses unbalanced (delta ${scan.parens}). ${scan.parens > 0 ? "Missing ')'" : "Extra ')'"}. `,
    });
  }
  if (scan.braces !== 0) {
    issues.push({
      kind: "unbalanced_brace",
      line: lines.length,
      detail: `Braces unbalanced (delta ${scan.braces}). ${scan.braces > 0 ? "Missing '}'" : "Extra '}'"}. `,
    });
  }
  if (scan.brackets !== 0) {
    issues.push({
      kind: "unbalanced_bracket",
      line: lines.length,
      detail: `Brackets unbalanced (delta ${scan.brackets}). ${scan.brackets > 0 ? "Missing ']'" : "Extra ']'"}. `,
    });
  }
  if (scan.inTemplate) {
    issues.push({
      kind: "unclosed_template",
      line: lines.length,
      detail: "Unterminated template literal — missing closing backtick.",
    });
  }
  if (scan.inBlockComment) {
    issues.push({
      kind: "unclosed_block_comment",
      line: lines.length,
      detail: "Unterminated block comment — missing '*/'.",
    });
  }

  // ── JSX balance (only for .tsx/.jsx) ─────────────────────────────────────
  if (/\.(tsx|jsx)$/.test(path)) {
    const j = jsxBalance(content);
    if (j.sawJsx && j.delta !== 0) {
      issues.push({
        kind: "unclosed_jsx",
        line: j.lastOpenLine || lines.length,
        detail: `JSX unbalanced (delta ${j.delta}). ${
          j.delta > 0 ? "Missing closing tag(s)" : "Extra closing tag(s)"
        }.`,
      });
    }
  }

  // ── Missing semicolons ───────────────────────────────────────────────────
  // Look at every line: if the trimmed code is a statement that doesn't end
  // safely AND the next non-blank line starts a NEW statement (not a chained
  // call, not an operator), flag it. We only collect the first 25 to keep the
  // hint short — Babel will catch any we miss.
  const semiHits: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const stripped = lines[i].trimEnd();
    if (!stripped) continue;
    const t = stripped.trim();
    if (!t) continue;
    if (CONTROL_HEAD.test(t)) continue;
    if (!STMT_START.test(t)) continue;
    if (SAFE_END.test(stripped)) continue;
    // Lines ending mid-expression (operator or open paren etc.) are caught
    // by SAFE_END. What's left is "looks like a complete statement w/o `;`".

    // Inspect next non-blank line — if it CONTINUES the expression
    // (starts with `.`, `,`, `?`, `:`, `)`, `]`, `}`, `&&`, `||`, `+`, `-`,
    // `*`, `/`), it's not a missing semicolon.
    let j = i + 1;
    while (j < lines.length && !lines[j].trim()) j++;
    if (j < lines.length) {
      const next = lines[j].trim();
      if (/^[.,?:)\]}]/.test(next)) continue;
      if (/^(&&|\|\||\+\+|--|<<|>>|\*\*)/.test(next)) continue;
      if (/^[+\-*/%&|^=<>]/.test(next) && !/^=>/.test(next)) continue;
    }

    semiHits.push(i + 1);
    if (semiHits.length >= 25) break;
  }
  for (const ln of semiHits) {
    issues.push({
      kind: "missing_semicolon",
      line: ln,
      detail: `Statement on line ${ln} is missing a terminating semicolon.`,
    });
  }

  // ── Cascade detection ────────────────────────────────────────────────────
  // If brackets/JSX are unbalanced OR we saw 6+ missing semicolons, the file
  // has structural rot — patches won't help, recommend full rewrite.
  const isCascade =
    scan.parens !== 0 ||
    scan.braces !== 0 ||
    scan.brackets !== 0 ||
    scan.inTemplate ||
    scan.inBlockComment ||
    semiHits.length >= 6;

  // ── Build a compact human/AI hint ────────────────────────────────────────
  let hint = "";
  if (issues.length > 0) {
    const grouped: Record<string, StructuralIssue[]> = {};
    for (const it of issues) {
      (grouped[it.kind] ||= []).push(it);
    }
    const parts: string[] = [];
    for (const [kind, list] of Object.entries(grouped)) {
      if (kind === "missing_semicolon") {
        const linesStr = list.slice(0, 10).map((i) => i.line).join(", ");
        const more = list.length > 10 ? ` (+${list.length - 10} more)` : "";
        parts.push(`- Missing semicolons on lines: ${linesStr}${more}`);
      } else {
        parts.push(`- ${list[0].detail}`);
      }
    }
    hint =
      `STRUCTURAL ISSUES DETECTED (pre-parse scan):\n${parts.join("\n")}\n` +
      `Fix ALL of them in one pass — do not produce a file with these problems again.`;
  }

  return { issues, hint, isCascade };
}
