// AI generation primitives used by the per-file streaming loop.
// Extracted from index.ts so the inner loop reads as orchestration over a
// small, documented surface area:
//
//   - buildReferenceBlockFactory  — closure that produces the AVAILABLE PROJECT
//                                   FILES block fed to writeFullFile so the AI
//                                   never invents new import paths.
//   - writeFullFile               — RAW-text full file write (single fenced
//                                   ```tsx``` block; we extract the body).
//   - fixWithPatch                — surgical START_LINE/END_LINE/REPLACEMENT
//                                   patch for a SINGLE Babel error.
//   - writeDiffPatch              — multi-`@@ PATCH @@` diff for an existing
//                                   file in EDIT mode.
//
// All three call OpenRouter via callGateway and throw "RATE_LIMIT" / "CREDITS"
// / "GATEWAY" so the streaming loop can surface the right error to the UI.
import { MODEL, REPAIR_MODEL } from "./config.ts";
import { callGateway, GatewayStallError } from "./gateway.ts";
import { extractCodeBlock, extractPatch, extractMultiPatches } from "./patches.ts";
import { renderSummaries } from "./summarize.ts";
import {
  renderContractForMockFile,
  renderContractForConsumer,
  type DataContract,
} from "./contract.ts";
import {
  MOBILE_RULES,
  DATABASE_CORE,
  DATABASE_DEEP,
  DASHBOARD_RULES,
  needsDashboardRules,
  needsDatabaseDeep,
} from "./prompts.ts";
import type { ValidationError } from "./validator.ts";
import type { PlannedFile } from "./planFiles.ts";

export interface GeneratorDeps {
  apiKey: string;
  userMessage: string;
  supabaseCtx: string;
  blueprintCtx: string;
  planCtx: string;
  filesCtx: string;
  fileList: PlannedFile[];
  /** Mutable list of files written this session (loop appends as it goes) */
  writtenFiles: { path: string; content: string }[];
  /** Existing project files (edit mode previous_version snapshot) */
  files: any[];
  /** Optional data contract — when set, mock + consumer files get the contract block */
  dataContract: DataContract | null;
}

/**
 * Build the "AVAILABLE PROJECT FILES" reference block for `currentPath`.
 * Combines:
 *   ✅ already written this session
 *   📁 existing project files (edit mode)
 *   🕐 planned files not yet written (forward refs are OK)
 */
export function buildReferenceBlockFactory(deps: GeneratorDeps) {
  return function buildReferenceBlock(currentPath: string): string {
    type Ref = { path: string; purpose: string; status: string };
    const refs: Ref[] = [];
    for (const w of deps.writtenFiles) {
      if (w.path === currentPath) continue;
      refs.push({ path: w.path, purpose: "(written this session)", status: "✅" });
    }
    for (const ef of deps.files || []) {
      if (ef.path === currentPath) continue;
      if (deps.writtenFiles.some((w) => w.path === ef.path)) continue;
      refs.push({ path: ef.path, purpose: "(existing project file)", status: "📁" });
    }
    for (const pf of deps.fileList) {
      if (pf.path === currentPath) continue;
      if (refs.some((r) => r.path === pf.path)) continue;
      refs.push({ path: pf.path, purpose: pf.purpose, status: "🕐" });
    }
    if (refs.length === 0) {
      return `═══ AVAILABLE PROJECT FILES ═══\n(none — this is the first file)\n═══ END AVAILABLE FILES ═══\n\n`;
    }
    const lines = refs.map((r) => `  ${r.status} ${r.path}  — ${r.purpose}`).join("\n");
    return `═══ AVAILABLE PROJECT FILES — IMPORT ONLY FROM THIS LIST ═══
Legend:  ✅ already written  📁 existing  🕐 will be written later (forward ref OK)

${lines}

STRICT IMPORT RULES:
1. If you need a component/util/screen/data, IMPORT it from one of the paths above. Do NOT inline a duplicate.
2. NEVER invent a file path that is not in this list. Any "./Foo" import that isn't here will fail validation.
3. Use relative imports based on the current file's directory: e.g. from /src/screens/Home.tsx, use "../components/Card" not "/src/components/Card".
4. Package imports allowed: react, react-dom, lucide-react, framer-motion. Nothing else.
═══ END AVAILABLE FILES ═══

`;
  };
}

/**
 * Ask the AI to write the FULL contents of one file. RAW text mode (no tool
 * calls). Returns the extracted code from the single ```tsx``` block.
 *
 * Throws "RATE_LIMIT" / "CREDITS" / "GATEWAY" so the loop can react.
 */
export async function writeFullFile(
  deps: GeneratorDeps,
  buildReferenceBlock: (currentPath: string) => string,
  f: PlannedFile,
  extraGuidance = "",
  model: string = MODEL,
  stateSnapshot: string = "",
): Promise<string> {
  // Inject the data contract into either the mock file or its consumers.
  let contractBlock = "";
  if (deps.dataContract) {
    if (f.path === deps.dataContract.filePath) {
      contractBlock = `\n${renderContractForMockFile(deps.dataContract)}\n`;
    } else {
      contractBlock = `\n${renderContractForConsumer(deps.dataContract)}\n`;
    }
  }

  const dbDeep = needsDatabaseDeep({ userMessage: deps.userMessage, supabaseCtx: deps.supabaseCtx, filePath: f.path }) ? `\n${DATABASE_DEEP}` : "";
  const writeSys = `You are a senior mobile-app engineer writing ONE file. ${MOBILE_RULES}\n${DATABASE_CORE}${dbDeep}${
    needsDashboardRules(deps.userMessage) ? `\n${DASHBOARD_RULES}\n` : ""
  }\n${deps.supabaseCtx}
${deps.blueprintCtx}

${deps.planCtx}
${contractBlock}
${stateSnapshot}${buildReferenceBlock(f.path)}Files already written in this session (SUMMARIES — exports + prop signatures only):
${renderSummaries(deps.writtenFiles) || "(none yet)"}

${deps.filesCtx}

Now write the COMPLETE content of: ${f.path}
Purpose: ${f.purpose}

SYNTAX RULES (strict — file will be parsed by Babel; broken syntax is rejected):
- Every statement ends with a semicolon
- Every JSX tag is closed; adjacent elements wrapped in <>...</> fragment
- No TypeScript namespaces, enums, decorators, 'satisfies', or 'as const' on JSX
- All template literals (backticks) are properly closed
- All brackets, braces, and parentheses are balanced
- Default-export the main component
- Use only: react, react-dom, lucide-react, framer-motion (relative imports allowed)
- Sandpack template is react-ts. Tailwind CDN is preloaded — use Tailwind classes.
- Output the full file (no diffs, no "// rest of code" placeholders)
${extraGuidance}

OUTPUT FORMAT — STRICT:
Reply with ONLY a single fenced code block, nothing else (no prose, no headings, no explanations before or after):

\`\`\`tsx
// ...the complete file content here...
\`\`\`

Do NOT escape characters. Do NOT wrap in JSON. Do NOT include the file path inside the block. Just write the raw code as it should be saved to disk.`;

  let r: Response;
  try {
    r = await callGateway(deps.apiKey, {
      model,
      messages: [
        { role: "system", content: writeSys },
        { role: "user", content: `Write the file ${f.path} now. Output only the fenced code block.` },
      ],
      // Full rewrites get a more generous stall budget than tiny patches.
      __stallTimeoutMs: 60_000,
    });
  } catch (e) {
    if (e instanceof GatewayStallError) throw new Error("STALL");
    throw e;
  }
  if (r.status === 429) throw new Error("RATE_LIMIT");
  if (r.status === 402) throw new Error("CREDITS");
  if (!r.ok) throw new Error("GATEWAY");
  const data = await r.json();
  const raw = data.choices?.[0]?.message?.content || "";
  return extractCodeBlock(raw);
}

/**
 * Targeted single-error patch using rich error context: file path, total lines,
 * exact Babel error (message + line + column), a numbered code window around the
 * error, AND previous failed attempts so the model doesn't propose the same fix.
 *
 * Returns the patched full-file content, or `null` when no usable patch came back.
 */
export async function fixWithPatch(
  deps: GeneratorDeps,
  path: string,
  brokenContent: string,
  err: ValidationError,
  previousAttempts: string[] = [],
  model: string = REPAIR_MODEL,
  extraGuidance: string = "",
): Promise<string | null> {
  const lines = brokenContent.split("\n");
  const errLine = err.line ?? 1;
  const ctxStart = Math.max(1, errLine - 6);
  const ctxEnd = Math.min(lines.length, errLine + 6);
  const numbered = lines
    .slice(ctxStart - 1, ctxEnd)
    .map((ln, i) => {
      const n = ctxStart + i;
      const marker = n === errLine ? ">>" : "  ";
      return `${marker} ${String(n).padStart(4)} | ${ln}`;
    })
    .join("\n");

  const previousBlock =
    previousAttempts.length > 0
      ? `\n\nPREVIOUS PATCH ATTEMPTS THAT DID NOT FIX THE PROBLEM (do NOT repeat these):\n${previousAttempts
          .map((p, i) => `--- attempt ${i + 1} ---\n${p}`)
          .join("\n")}`
      : "";

  const errorKindHint =
    err.kind === "import"
      ? "This is an IMPORT RESOLUTION error, not a parse error. The named import / file path does not exist. Fix the import statement to match a real file or remove it and inline a substitute."
      : "This is a SYNTAX error from Babel. The exact line marked with >> below contains (or is adjacent to) the bug.";

  const sys = `You are fixing ONE specific error in ONE file. Return ONLY a minimal patch — do NOT rewrite the file.

File: ${path}
Total lines: ${lines.length}

═══ THE ERROR ═══
${err.message}
  at line ${err.line ?? "?"}, column ${err.column ?? "?"}

${errorKindHint}

═══ CODE CONTEXT (with line numbers, >> marks the error line) ═══
${numbered}
${previousBlock}
${extraGuidance ? `\n═══ ADDITIONAL STRUCTURAL CONTEXT (from pre-parse scan) ═══\n${extraGuidance}\n` : ""}

═══ INSTRUCTIONS ═══
1. Identify the SMALLEST contiguous line range (within ${ctxStart}..${ctxEnd}) that contains the bug.
2. Write a replacement for ONLY those lines that fixes the specific error above.
3. Keep style consistent with surrounding code (indentation, quotes, semicolons).
4. Do NOT add comments explaining the fix. Do NOT change unrelated lines.

OUTPUT FORMAT — STRICT, exactly this structure, nothing else:

START_LINE: <number>
END_LINE: <number>
REPLACEMENT:
\`\`\`tsx
...corrected code (without line numbers)...
\`\`\`

Do NOT add any explanation before or after.`;

  let r: Response;
  try {
    r = await callGateway(deps.apiKey, {
      model,
      messages: [
        { role: "system", content: sys },
        { role: "user", content: `Output the patch in the required format.` },
      ],
      // Patches are small — fail fast if the model hangs.
      __stallTimeoutMs: 30_000,
    });
  } catch (e) {
    if (e instanceof GatewayStallError) return null;
    throw e;
  }
  if (!r.ok) return null;
  const data = await r.json();
  const raw = data.choices?.[0]?.message?.content || "";
  const patch = extractPatch(raw);
  if (!patch) return null;
  const s = Math.max(1, Math.min(lines.length, patch.startLine));
  const e = Math.max(s, Math.min(lines.length, patch.endLine));
  const before = lines.slice(0, s - 1);
  const after = lines.slice(e);
  return [...before, ...patch.replacement.split("\n"), ...after].join("\n");
}

/**
 * Multi-patch diff for EDIT mode against an existing file. Returns parsed
 * patches; the caller applies them via applyPatches().
 *
 * Throws "RATE_LIMIT" / "CREDITS" so the loop can react.
 */
export async function writeDiffPatch(
  deps: GeneratorDeps,
  path: string,
  existing: string,
  purpose: string,
): Promise<{ patches: { startLine: number; endLine: number; replacement: string }[] } | null> {
  const lines = existing.split("\n");
  const numbered = lines.map((ln, i) => `${String(i + 1).padStart(4)} | ${ln}`).join("\n");

  const dbDeepBlock = needsDatabaseDeep({ userMessage: deps.userMessage, supabaseCtx: deps.supabaseCtx, filePath: path }) ? `\n${DATABASE_DEEP}` : "";
  const sys = `You are a senior mobile-app engineer making a SURGICAL edit to an existing file. Do NOT rewrite the whole file. Return only the smallest set of line-range patches needed.

${MOBILE_RULES}
${DATABASE_CORE}${dbDeepBlock}
${needsDashboardRules(deps.userMessage) ? DASHBOARD_RULES : ""}
${deps.supabaseCtx}

User request: ${deps.userMessage}

File: ${path}
Purpose of this edit: ${purpose}
Total lines: ${lines.length}

CURRENT FILE CONTENT (with line numbers):
${numbered}

OUTPUT FORMAT — STRICT. Return ONE OR MORE patches. Each patch starts with a "@@ PATCH @@" marker on its own line, then START_LINE / END_LINE / REPLACEMENT, exactly like this:

@@ PATCH @@
START_LINE: 12
END_LINE: 18
REPLACEMENT:
\`\`\`tsx
// new code that REPLACES lines 12-18 (inclusive) of the original file
\`\`\`

@@ PATCH @@
START_LINE: 45
END_LINE: 45
REPLACEMENT:
\`\`\`tsx
// new single-line replacement for line 45
\`\`\`

RULES:
- START_LINE and END_LINE refer to the ORIGINAL file's line numbers shown above.
- To INSERT new lines after line N without deleting anything, use START_LINE: N+1, END_LINE: N, and REPLACEMENT contains the new lines.
- To DELETE lines without replacing, REPLACEMENT can be an empty code block.
- Patches must NOT overlap each other.
- Replacement code must be syntactically complete (matching brackets, closed JSX, semicolons).
- Do NOT include line numbers inside the REPLACEMENT block — just raw code.
- If the change touches more than ~60% of the file, reply with a single patch covering the whole file.
- Output ONLY patches. No prose before or after.`;

  const r = await callGateway(deps.apiKey, {
    model: REPAIR_MODEL,
    messages: [
      { role: "system", content: sys },
      { role: "user", content: `Produce the patch(es) for ${path} now.` },
    ],
  });
  if (r.status === 429) throw new Error("RATE_LIMIT");
  if (r.status === 402) throw new Error("CREDITS");
  if (!r.ok) return null;
  const data = await r.json();
  const raw = data.choices?.[0]?.message?.content || "";
  const patches = extractMultiPatches(raw);
  if (patches.length === 0) return null;
  return { patches };
}
