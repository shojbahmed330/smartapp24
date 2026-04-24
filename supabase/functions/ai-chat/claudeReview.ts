// Layer 2: Claude (via OpenRouter) deep review pass.
// Only invoked when Layer 1 (validator + autofix + localfix + typecheck) fails
// to produce clean code. Sends the broken file + error context to Claude and
// asks for a corrected full-file rewrite. Returns null on any failure so the
// caller can fall back to its existing retry logic.

const GATEWAY = "https://openrouter.ai/api/v1/chat/completions";
const REVIEW_MODEL = "anthropic/claude-sonnet-4.6";

const SYSTEM_PROMPT = `You are an expert React + TypeScript + Vite mobile app code reviewer.
You receive a single TSX/TS file that FAILED automated validation, plus the validator's error.

Your job: return ONLY the corrected full file content — no markdown, no fences, no explanation.

Rules for the fix:
- Keep the file's original intent and structure. Do NOT rewrite from scratch unless unavoidable.
- Allowed imports ONLY: react, react-dom, lucide-react, framer-motion, and relative imports (./, ../).
- Forbidden: next/*, react-router*, react-native*, @supabase/*, axios, node built-ins, image URLs, @/ aliases.
- Named imports must be valid JS identifiers. NEVER write { framer-motion }. Correct: { motion } from 'framer-motion'.
- lucide-react icons must be PascalCase named imports.
- Functional components only. Hooks at top level only.
- Balanced brackets, closed JSX tags, className/htmlFor. SEMICOLONS ARE MANDATORY at the end of every statement.
- Default-export the main component when the file is /src/App.tsx or /src/screens/* or /src/components/*.
- Guard runtime data: arrays default to [], optional chaining for uncertain objects.

RUNTIME SAFETY (beyond syntax — apply these even if not explicitly asked):
- Hook destructuring MUST have defaults:
    const { balance = 0, transactions = [], user = null } = useXxx()
- Array methods on hook values MUST be guarded:
    BAD: transactions.map(...)     GOOD: (transactions ?? []).map(...)
- Number methods on hook values MUST be guarded:
    BAD: balance.toFixed(2)        GOOD: (balance ?? 0).toFixed(2)
- .length on hook values MUST use optional chaining:
    BAD: transactions.length       GOOD: transactions?.length ?? 0
- Component props receiving hook data must default in the signature:
    BAD: function List({ items })  GOOD: function List({ items = [] })

Return the corrected file content as raw text. NOTHING ELSE.`;

export type ClaudeReviewInput = {
  path: string;
  brokenContent: string;
  errorMessage: string;
  errorLine?: number;
  errorColumn?: number;
};

// Strip markdown fences if Claude ignores instructions and adds them anyway.
function stripFences(raw: string): string {
  let s = raw.trim();
  const fence = s.match(/^```(?:tsx?|jsx?|typescript|javascript)?\s*\n([\s\S]*?)\n```$/);
  if (fence) s = fence[1];
  return s.trim();
}

export async function claudeReviewFix(
  input: ClaudeReviewInput,
  apiKey: string,
): Promise<string | null> {
  if (!apiKey) return null;

  const userMsg = `File: ${input.path}

Validator error: ${input.errorMessage}${input.errorLine ? ` (line ${input.errorLine}${input.errorColumn ? `, col ${input.errorColumn}` : ""})` : ""}

Broken file content:
\`\`\`tsx
${input.brokenContent}
\`\`\`

Return the corrected full file content as raw text. No fences, no explanation.`;

  try {
    const resp = await fetch(GATEWAY, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: REVIEW_MODEL,
        temperature: 0.1,
        max_tokens: 4000,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userMsg },
        ],
      }),
    });

    if (!resp.ok) {
      console.error(`[claudeReview] HTTP ${resp.status} for ${input.path}`);
      return null;
    }

    const data = await resp.json();
    const raw = data?.choices?.[0]?.message?.content;
    if (!raw || typeof raw !== "string") return null;

    const cleaned = stripFences(raw);
    if (cleaned.length < 20) return null; // sanity check
    return cleaned;
  } catch (err) {
    console.error(`[claudeReview] error for ${input.path}:`, err);
    return null;
  }
}
