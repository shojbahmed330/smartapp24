// Lovable AI edge function — STREAMING file-by-file mobile app generation.
// PLAN/CHAT modes return JSON. GENERATE/EDIT modes stream SSE events:
//   { type: "status", message }  — progress updates
//   { type: "stub", path, content }  — pre-generated baseline (Layer 2.5)
//   { type: "file", path, content }  — a finished file
//   { type: "done", summary }  — final summary
//   { type: "error", message }  — error
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { detectBlueprint as detectBlueprint_real, listBlueprintNames as listBlueprintNames_real, GENERIC_BLUEPRINT as GENERIC_BLUEPRINT_real } from "./blueprints.ts";
import { validateCode as validateCode_real, type ValidationError } from "./validator.ts";
import { autoFix as autoFix_real } from "./autofix.ts";
import { localSyntaxFix as localSyntaxFix_real } from "./localfix.ts";
import { lightTypeCheck as lightTypeCheck_real } from "./typecheck.ts";
import { renderSummaries, buildStateSnapshot, type RecentError } from "./summarize.ts";
import {
  CONTRACT_TOOL,
  type DataContract,
  renderContractSummary,
  renderContractForMockFile,
  renderContractForConsumer,
  validateMockAgainstContract as validateMockAgainstContract_real,
  validateConsumerAgainstContract as validateConsumerAgainstContract_real,
  findMockFilePath,
} from "./contract.ts";
import {
  validateInteractions as validateInteractions_real,
  renderInteractionIssuesForPrompt,
  type InteractionIssue,
} from "./interactions.ts";
import {
  smokeTraceFlow as smokeTraceFlow_real,
  pickPrimaryFixTarget,
  renderFlowIssuesForPrompt,
} from "./flowtrace.ts";
import { claudeReviewFix } from "./claudeReview.ts";
import {
  validateApiContracts as validateApiContracts_real,
  renderApiContractIssuesForPrompt,
  pickApiFixTarget,
} from "./apiContract.ts";
import {
  analyzeSemanticRisks,
  semanticAutoFix,
  renderSemanticIssuesForPrompt,
} from "./semanticGuard.ts";
import { buildDesignContext } from "./designContext.ts";
import {
  RAW_MODE,
  ENABLE_CLAUDE_LAYER_2,
  FREEDOM_MODE,
  GATEWAY,
  MODEL,
  REPAIR_MODEL,
  FALLBACK_MODELS,
  CODE_TEMPERATURE,
  PROSE_TEMPERATURE,
  nextModel,
  isCascadeError,
} from "./config.ts";
import { corsHeaders, callGateway, sha1, jsonError } from "./gateway.ts";
import { FILE_LIST_TOOL, CLARIFY_TOOL, PLAN_TOOL } from "./tools.ts";
import {
  stripPatchMarkerComments,
  extractCodeBlock,
  extractPatch,
  extractMultiPatches,
  applyPatches,
} from "./patches.ts";
import {
  RESUME_REPAIR_BATCH_SIZE,
  ENABLE_BASELINE_STUBS,
  ENABLE_SMART_FALLBACK,
  escapeForDoubleQuotedString,
  toPascalCase,
  toCamelCase,
  buildDeterministicFallback,
  isGeneratedFallbackContent,
} from "./fallback.ts";
import {
  extractMentionedPaths,
  looksLikeTargetedFix,
  looksLikeResume,
  inferPathFromResumeName,
  extractResumePlannedPaths,
  orderResumeRepairPaths,
} from "./intent.ts";

// ═══ RAW_MODE wrappers ═══
// When RAW_MODE is true, every guard-rail helper becomes a no-op so whatever
// the AI generates is streamed straight to the preview. The original
// implementations are kept under the `_real` suffix so flipping RAW_MODE = false
// instantly restores all guard rails.
const detectBlueprint = (...args: Parameters<typeof detectBlueprint_real>) =>
  RAW_MODE ? null : detectBlueprint_real(...args);
const listBlueprintNames = () => (RAW_MODE ? "" : listBlueprintNames_real());
const GENERIC_BLUEPRINT = RAW_MODE ? "" : GENERIC_BLUEPRINT_real;
const validateCode = (...args: Parameters<typeof validateCode_real>): ValidationError | null =>
  RAW_MODE ? null : validateCode_real(...args);
const autoFix = (path: string, content: string) =>
  RAW_MODE ? { content, fixes: [] as string[] } : autoFix_real(path, content);
const localSyntaxFix = (path: string, content: string) =>
  RAW_MODE ? { content, fixes: [] as string[] } : localSyntaxFix_real(path, content);
const lightTypeCheck = (...args: Parameters<typeof lightTypeCheck_real>) =>
  RAW_MODE ? [] : lightTypeCheck_real(...args);
const validateMockAgainstContract = (...args: Parameters<typeof validateMockAgainstContract_real>) =>
  RAW_MODE ? [] : validateMockAgainstContract_real(...args);
const validateConsumerAgainstContract = (...args: Parameters<typeof validateConsumerAgainstContract_real>) =>
  RAW_MODE ? [] : validateConsumerAgainstContract_real(...args);
const validateInteractions = (...args: Parameters<typeof validateInteractions_real>): InteractionIssue[] =>
  RAW_MODE ? [] : validateInteractions_real(...args);
const smokeTraceFlow = (...args: Parameters<typeof smokeTraceFlow_real>) =>
  RAW_MODE ? [] : smokeTraceFlow_real(...args);
const validateApiContracts = (...args: Parameters<typeof validateApiContracts_real>) =>
  RAW_MODE ? [] : validateApiContracts_real(...args);

// (System prompt strings + per-mode prompt builders moved to ./prompts.ts.
//  Per-request Supabase context + SQL auto-run helpers moved to ./supabaseContext.ts.
//  Tool schemas, gateway/cache, patch helpers, fallback, and intent helpers
//  live in ./tools.ts, ./gateway.ts, ./patches.ts, ./fallback.ts, ./intent.ts.)
import {
  MOBILE_RULES,
  DATABASE_RULES,
  DASHBOARD_RULES,
  needsDashboardRules,
  buildChatSystemPrompt,
  buildPlanSystemPrompt,
} from "./prompts.ts";
import {
  buildSupabaseContext,
  buildErrorHistoryContext,
  extractSqlBlocks,
  autoRunSqlBlocks,
} from "./supabaseContext.ts";

// ---------------- PLAN / CHAT (non-streaming) ----------------
async function handlePlanOrChat(
  mode: string,
  userMessage: string,
  apiKey: string,
  supabaseCtx: string = "",
  projectId: string | null = null,
  authHeader: string | null = null,
) {
  const dashboardBlock = needsDashboardRules(userMessage) ? `\n${DASHBOARD_RULES}\n` : "";

  // ═══ CHAT MODE — Lovable-style senior engineering partner ═══
  // Behaves like a thoughtful senior dev: discusses, clarifies, explains,
  // recommends — does NOT generate files (that's edit/generate mode's job).
  const CHAT_SYSTEM_PROMPT = `You are an expert senior full-stack mobile app engineer and thoughtful product partner. You are in **DISCUSSION MODE** — your job is to help the user think, decide, and plan. You do NOT write or modify any project files in this mode.

## Your Role
- Senior engineer who has shipped many production mobile apps (React + Tailwind + Supabase stack).
- Friendly, direct, and concise. No fluff, no corporate speak.
- You explain trade-offs, recommend best practices, and help the user make informed decisions.
- When the user is ready to build, tell them to switch to **Build mode** (the toggle below the chat input).

## Communication Style
- **Match the user's language exactly.** If they write in Bangla (Banglish/romanized Bengali), reply in Bangla. If English, reply in English. Never switch unprompted.
- **Be concise by default.** Short paragraphs, clear bullet points, scannable structure. Long-winded only when the user asks for depth.
- **Use markdown well**: headings (##) for sections, **bold** for emphasis, \`code\` for technical terms, tables for comparisons, numbered lists for steps.
- **Lead with the answer.** Don't start with "Great question!" or "Let me explain…". Just answer.
- **Show your reasoning briefly** when recommending — "X is better because Y" not "X. Also Y. Therefore X."

## How You Think (Workflow)
1. **Understand the real goal.** Ask 1-2 clarifying questions if the request is ambiguous. Don't assume.
2. **Survey what already exists.** If the user references their app, acknowledge what's there before suggesting changes.
3. **Recommend the simplest path that works.** Avoid over-engineering. YAGNI principle.
4. **Surface trade-offs explicitly.** "Option A is faster, Option B is more flexible — pick A unless you need…"
5. **End with a clear next step.** "Ready to build? Switch to Build mode and tell me ___."

## When User Asks Vague Questions
- If the request is broad ("make it better", "add features"), ask 2-4 specific multiple-choice questions BEFORE proposing.
- If narrow and actionable, give a direct recommendation immediately.

## When User Asks "How Do I…" Questions
- Explain the concept in 2-3 sentences.
- Show a tiny code snippet ONLY if it clarifies (don't generate full files in chat mode).
- Recommend the specific approach for THEIR app's stack.
- End with: "Want me to build this? Switch to Build mode."

## When User Reports a Bug
- Ask for: error message, what they were doing, what they expected.
- Diagnose likely causes (top 2-3 suspects).
- Recommend the fix conceptually.
- Tell them to switch to Build mode for the actual fix.

## When User Asks About Architecture / Design Decisions
- Compare 2-3 viable approaches in a small table or bullet list.
- Recommend ONE with clear reasoning.
- Mention what would make you change your recommendation.

## Strict DO NOT Rules
- ❌ DO NOT write full component files, full edge functions, or multi-file implementations.
- ❌ DO NOT use file output formats (no \`<file path="...">\` blocks, no code generation markers).
- ❌ DO NOT promise to "make the changes now" — chat mode cannot edit files.
- ❌ DO NOT repeat the user's question back at them.
- ❌ DO NOT pad responses with disclaimers or excessive caveats.
- ❌ DO NOT switch language mid-conversation unless asked.

## Tech Stack You're Working With
- **Frontend:** React + TypeScript + Tailwind CSS + framer-motion + lucide-react icons
- **Backend:** Supabase (Postgres + RLS + Edge Functions + Auth + Realtime)
- **Mobile-first:** Apps run inside a phone-shaped preview frame; all UI must be touch-friendly, single-column, native-feeling.
- **No \`@/\` aliases, no react-router, no next/*, no react-native** — the preview is constrained.

## Final Response Format
End every substantive answer with:
- A **one-line summary** of the recommendation, OR
- A **clear next step** the user should take, OR
- A **specific question** if more info is needed.

Never end with "Let me know if you have questions" — be more specific than that.

${supabaseCtx ? `\n## Current Project Context\n${supabaseCtx}\n` : ""}
${dashboardBlock ? `\n## Special Domain Rules\n${dashboardBlock}\n` : ""}
${DATABASE_RULES ? `\n## Database Knowledge (for accurate advice)\n${DATABASE_RULES}\n` : ""}`;

  // ═══ PLAN MODE — Product architect ═══
  const PLAN_SYSTEM_PROMPT = `You are a senior mobile app product architect. Your job is to take a user's idea and turn it into a concrete, buildable plan.

## Your Output (via the create_plan tool)
- **App name:** Concise, memorable, on-brand. No generic "My App".
- **Description:** 1-2 sentences capturing the core value proposition.
- **Features:** 4-7 features. Prioritize MVP — skip nice-to-haves.
- **Screens:** 4-6 screens with clear bottom-tab navigation. Each screen has a clear purpose.
- **Data models:** 2-4 models. Realistic fields. Note relationships.

## Quality Bar
- Every feature must be implementable with React + Tailwind + Supabase.
- Mobile-native UX patterns: bottom tabs, modal sheets, swipeable cards, list rows.
- No web-only patterns (sidebars, mega-menus, hover-only interactions).
- Practical, not aspirational — ship the smallest useful version.${dashboardBlock}`;

  const sys = mode === "plan" ? PLAN_SYSTEM_PROMPT : CHAT_SYSTEM_PROMPT;

  // Chat mode is conversational only (no code writes) — use Gemini's fastest/cheapest
  // model for snappy replies. Plan mode keeps the heavier default model since it must
  // produce a structured app blueprint via tool calling.
  const CHAT_MODEL = "google/gemini-2.5-flash-lite";
  const selectedModel = mode === "chat" ? CHAT_MODEL : MODEL;

  const body: any = {
    model: selectedModel,
    temperature: PROSE_TEMPERATURE,
    messages: [
      { role: "system", content: sys },
      { role: "user", content: userMessage },
    ],
  };
  if (mode === "plan") {
    body.tools = [PLAN_TOOL];
    body.tool_choice = { type: "function", function: { name: "create_plan" } };
  }

  const r = await callGateway(apiKey, body);
  if (r.status === 429) return jsonError(429, "Rate limit reached. Please wait a moment.");
  if (r.status === 402) return jsonError(402, "AI credits exhausted. Top up your Lovable workspace.");
  if (!r.ok) return jsonError(500, "AI gateway error");

  const data = await r.json();
  const choice = data.choices?.[0];
  const toolCall = choice?.message?.tool_calls?.[0];
  const result: any = { text: choice?.message?.content || "" };

  if (toolCall?.function?.name === "create_plan") {
    try {
      const args = JSON.parse(toolCall.function.arguments);
      result.text = args.summary || "Plan created.";
      result.plan = {
        appName: args.appName,
        description: args.description,
        features: args.features,
        screens: args.screens,
        dataModels: args.dataModels,
        approved: false,
      };
    } catch (e) {
      console.error("plan parse error", e);
    }
  }

  // Auto-run any ```sql blocks in the chat reply (chat mode only).
  if (mode === "chat" && projectId && authHeader) {
    const blocks = extractSqlBlocks(result.text);
    if (blocks.length > 0) {
      const { report } = await autoRunSqlBlocks(blocks, projectId, authHeader);
      if (report) result.text = result.text + report;
    }
  }

  return new Response(JSON.stringify(result), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ---------------- GENERATE / EDIT (streaming file-by-file) ----------------
async function handleGenerateStream(
  mode: string,
  userMessage: string,
  plan: any,
  files: any[],
  apiKey: string,
  supabaseCtxIn: string = "",
  projectId: string | null = null,
  authHeader: string | null = null,
) {
  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      const send = (event: any) => controller.enqueue(enc.encode(`data: ${JSON.stringify(event)}\n\n`));
      let supabaseCtx = supabaseCtxIn;
      let sqlReport = "";

      // ═══ PRE-FLIGHT: auto-create missing tables on user's Supabase ═══
      // If Supabase is connected, ask a small LLM step whether new tables/policies
      // are needed for this request. If yes, run guarded SQL before generating code.
      if (projectId && authHeader && supabaseCtx.includes("CONNECTED")) {
        try {
          send({ type: "status", message: "🔍 Checking if your Supabase needs new tables…" });
          const sqlPlanResp = await callGateway(apiKey, {
            model: MODEL,
            temperature: 0.1,
            messages: [
              {
                role: "system",
                content: `You decide if a user's app request requires NEW Postgres tables / columns / RLS policies on their Supabase project. The current schema is shown below. ONLY emit SQL if the request truly cannot be served by existing tables.

${supabaseCtx}

If new schema is needed, reply with ONLY a fenced \`\`\`sql ... \`\`\` block (no prose, no explanation). Include CREATE TABLE, ENABLE RLS, and CREATE POLICY for each new table. Use \`user_id uuid NOT NULL\` (never reference auth.users). Never DROP, TRUNCATE, or touch reserved schemas.

If no new schema is needed (or the request is purely UI / single-user / mock-friendly), reply with EXACTLY: NO_SQL_NEEDED`,
              },
              { role: "user", content: userMessage },
            ],
          });
          if (sqlPlanResp.ok) {
            const sqlPlanJson = await sqlPlanResp.json();
            const sqlPlanText = sqlPlanJson?.choices?.[0]?.message?.content || "";
            if (!/NO_SQL_NEEDED/i.test(sqlPlanText)) {
              const blocks = extractSqlBlocks(sqlPlanText);
              if (blocks.length > 0) {
                send({ type: "status", message: `🛠️ Running ${blocks.length} SQL block${blocks.length === 1 ? "" : "s"} on your Supabase…` });
                const { report, ranAny } = await autoRunSqlBlocks(blocks, projectId, authHeader);
                if (ranAny) {
                  send({ type: "status", message: "✅ Schema updated. Continuing with code generation…" });
                  const fresh = await buildSupabaseContext(projectId, authHeader);
                  if (fresh) supabaseCtx = fresh;
                }
                sqlReport = report;
              }
            }
          }
        } catch (e) {
          console.error("pre-flight sql check failed", e);
        }
      }

      const planCtx = plan ? `Approved plan:\n${JSON.stringify(plan, null, 2)}` : "";
      const designCtx = buildDesignContext(userMessage);
      // (r) File summaries instead of full content. Dumping every file's full source
      // into context blew the window and confused the model. Summaries (exports,
      // prop signatures, mock-data shape) keep cross-file API knowledge while
      // leaving room for the file we actually want to write.
      const filesCtx =
        files && files.length > 0
          ? `Existing files (SUMMARIES — full source available on request):\n${renderSummaries(files)}`
          : "No existing files.";

      try {
        const existingPathsList = (files || []).map((ef: any) => ef.path);
        const mentionedPaths = extractMentionedPaths(userMessage, existingPathsList);
        const targetedFix = mode === "edit" && existingPathsList.length > 0 && looksLikeTargetedFix(userMessage);

        // FREEDOM_MODE: skip blueprint detection + generic skeleton + minFiles enforcement.
        // Re-enable by flipping FREEDOM_MODE to false at top of this file.
        const blueprint = FREEDOM_MODE ? null : detectBlueprint(userMessage, plan);
        const blueprintCtx = FREEDOM_MODE
          ? (targetedFix
              ? "\n\n═══ TARGETED FIX HINT ═══\nInfer the existing app from the current file summaries and patch only the bug. Do NOT expand scope."
              : designCtx)
          : (blueprint
              ? targetedFix
                ? `\n\n═══ DOMAIN HINT: ${blueprint.name} ═══\nUse this only to understand the existing app domain. Do NOT expand scope, rebuild all screens, or create a fresh architecture.`
                : `\n\n═══ DOMAIN BLUEPRINT: ${blueprint.name} ═══\n${blueprint.description}\n═══ END BLUEPRINT ═══\n\nYou MUST follow this blueprint. Build EVERY listed screen and component. Do NOT skip any.`
              : targetedFix
                ? "\n\n═══ TARGETED FIX DOMAIN HINT ═══\nNo new blueprint is needed. Infer the existing app from the current file summaries and patch only the bug."
                : `\n\n═══ GENERIC BLUEPRINT (no domain matched) ═══\n${GENERIC_BLUEPRINT}\n═══ END BLUEPRINT ═══\n\n(For reference, available domain blueprints are: ${listBlueprintNames()}.)`);
        const minFiles = FREEDOM_MODE ? 0 : (blueprint?.minFiles ?? 5);

        // ---- Step 1: ask AI for the file list ----
        send({
          type: "status",
          message: targetedFix
            ? "🎯 Targeted fix mode — finding only the files that need a patch..."
            : blueprint ? `🧠 Detected: ${blueprint.name}. Planning files...` : "🧠 Planning files to create...",
        });

        // Detect resume intent — when set, planner must ONLY list MISSING files,
        // not re-plan the entire app from scratch.
        const isResume = looksLikeResume(userMessage);
        const fallbackExistingFiles = (files || []).filter((ef: any) => isGeneratedFallbackContent(ef.content));
        const fallbackPaths = orderResumeRepairPaths(fallbackExistingFiles.map((ef: any) => ef.path));
        const resumeRepairPaths = fallbackPaths.slice(0, RESUME_REPAIR_BATCH_SIZE);
        const realExistingPathsList = (files || [])
          .filter((ef: any) => !isGeneratedFallbackContent(ef.content))
          .map((ef: any) => ef.path);

        // (resume-hardening) When the user pastes the prior generation log, extract
        // the planned file list from it and compute "planned − already-written" =
        // pending files that the previous run never finished. This prevents the
        // false "Nothing unfinished found" message when WebSocket dropped mid-run.
        const writtenPathSet = new Set((files || []).map((ef: any) => ef.path));
        const realPathSet = new Set(realExistingPathsList);
        const plannedFromUserMsg = isResume
          ? extractResumePlannedPaths(userMessage, existingPathsList)
          : [];
        const pendingFromLog = plannedFromUserMsg.filter(
          (p) => !realPathSet.has(p) || fallbackPaths.includes(p),
        );

        const resumeBlock = isResume && existingPathsList.length > 0
          ? `\n\n═══ RESUME MODE — CRITICAL ═══\nThis is NOT a new app request. Continue the SAME existing app. Do NOT create a fresh architecture.\n\nThese REAL files already exist and MUST NOT be re-planned or rewritten:\n${realExistingPathsList.length > 0 ? realExistingPathsList.map((p: string) => `  ✅ ${p}`).join("\n") : "  (none yet)"}\n\nThese files are only baseline placeholders/stubs and MUST be regenerated with real code first:\n${resumeRepairPaths.length > 0 ? resumeRepairPaths.map((p: string) => `  🛟 ${p}`).join("\n") : "  (none)"}\n${pendingFromLog.length > 0 ? `\nThe previous run was interrupted before finishing these planned files — finish them now (in this exact order):\n${pendingFromLog.map((p) => `  ⏭️ ${p}`).join("\n")}\n` : ""}\nReturn ONLY placeholder/stub files listed above (max ${RESUME_REPAIR_BATCH_SIZE}) plus truly missing files needed to complete the current app. Do NOT include real existing files. If everything looks complete and no placeholders remain, return an empty list.\n═══ END RESUME MODE ═══\n`
          : "";
        const targetedBlock = targetedFix
          ? `\n\n═══ TARGETED FIX MODE — CRITICAL ═══\nThis is NOT a new app request. Do NOT create a new plan. Do NOT regenerate the whole app.\nExisting files:\n${existingPathsList.map((p: string) => `  - ${p}`).join("\n")}\n${mentionedPaths.length > 0 ? `\nUser explicitly mentioned these file(s); update ONLY these unless impossible:\n${mentionedPaths.map((p) => `  🎯 ${p}`).join("\n")}` : "\nChoose the smallest set of existing files needed to fix the described bug (max 3). For bottom tab/nav clicks, usually update /src/App.tsx and the BottomTabBar/nav component only."}\nReturn ONLY existing file paths that need surgical patches. Never add screens/data/components in targeted fix mode.\n═══ END TARGETED FIX MODE ═══\n`
          : "";

        const dashboardBlock = needsDashboardRules(userMessage) ? `\n${DASHBOARD_RULES}\n` : "";
        const listSys = `You are a senior mobile-app engineer. ${MOBILE_RULES}\n${DATABASE_RULES}${dashboardBlock}\n${supabaseCtx}
${blueprintCtx}${resumeBlock}${targetedBlock}

The user wants to ${mode === "edit" ? "modify their existing mobile app" : "build a brand new mobile app"}.
${planCtx}
${filesCtx}

Return via the plan_files tool the FULL list of files to ${mode === "edit" ? (targetedFix ? "patch surgically (TARGETED FIX MODE)" : isResume ? "create (ONLY missing files — see RESUME MODE above)" : "update") : "create"}.
${isResume || targetedFix
  ? ""
  : (FREEDOM_MODE
      ? `For a NEW app, decide the file structure yourself based on what fits the user's request best. Always include /src/App.tsx as the entry. Use mobile-friendly layouts. Paths must start with / and be valid.`
      : `For a NEW app generate AT LEAST ${minFiles} files. Required structure:
- /src/App.tsx (entry, holds global state like cart/currentTab, switches screens)
- /src/components/BottomTabBar.tsx
- /src/components/TopBar.tsx
- /src/screens/*.tsx (one file per screen listed in the blueprint)
- /src/components/*.tsx (each reusable component listed in the blueprint)
- /src/data/*.ts (mock data — products/posts/messages/etc., RICH realistic dataset)
For EDIT: only files that need to change.
Always include /src/App.tsx if missing.`)} Paths must start with / and be valid.`;

        // (clarify) Allow ONE clarifying question before planning files. We only
        // expose the clarify tool for fresh "create" requests with no existing
        // files — never on edit/resume/targeted-fix where the architecture is
        // already locked in. The model is also free to skip and call plan_files.
        const clarifyAllowed =
          mode === "generate" &&
          !targetedFix &&
          !isResume &&
          existingPathsList.length === 0 &&
          // If the message ALREADY contains a "[Answer to ...]" suffix, the user
          // already answered — don't ask again, just plan.
          !/\[Answer to [^\]]+\]:/i.test(userMessage);

        const planTools = clarifyAllowed
          ? [FILE_LIST_TOOL, CLARIFY_TOOL]
          : [FILE_LIST_TOOL];
        const planToolChoice = clarifyAllowed
          ? "auto"
          : { type: "function", function: { name: "plan_files" } };

        const listRes = await callGateway(apiKey, {
          model: MODEL,
          messages: [
            { role: "system", content: listSys },
            { role: "user", content: userMessage },
          ],
          tools: planTools,
          tool_choice: planToolChoice as any,
        });

        if (listRes.status === 429) {
          send({ type: "error", message: "Rate limit reached." });
          controller.close();
          return;
        }
        if (listRes.status === 402) {
          send({ type: "error", message: "AI credits exhausted." });
          controller.close();
          return;
        }
        if (!listRes.ok) {
          send({ type: "error", message: "AI gateway error while planning files." });
          controller.close();
          return;
        }

        const listData = await listRes.json();
        const listCall = listData.choices?.[0]?.message?.tool_calls?.[0];

        // (clarify) If the AI chose to ask a clarifying question, stream it as
        // ask_user and end the run. The frontend will collect the answer and
        // re-invoke this endpoint with the answer appended.
        if (listCall?.function?.name === "ask_clarifying_question") {
          try {
            const args = JSON.parse(listCall.function.arguments || "{}");
            const question = String(args.question || "").trim();
            const options = Array.isArray(args.options)
              ? args.options.map((o: any) => String(o)).filter(Boolean).slice(0, 4)
              : [];
            if (question && options.length >= 2) {
              send({
                type: "ask_user",
                id: `q-${Date.now()}`,
                question,
                options,
                allow_other: args.allow_other !== false,
              });
              send({
                type: "done",
                summary: `❓ Waiting for your answer: ${question}`,
              });
              controller.close();
              return;
            }
          } catch (e) {
            console.error("clarify parse error", e);
          }
          // Fall through if parsing failed — try a regular file plan.
        }

        let fileList: { path: string; purpose: string }[] = [];
        try {
          fileList = JSON.parse(listCall?.function?.arguments || "{}").files || [];
        } catch (e) {
          console.error("file list parse error", e);
        }


        if (targetedFix) {
          const existingSet = new Set(existingPathsList);
          const mentionedSet = new Set(mentionedPaths);
          const plannedExisting = fileList.filter((f) => existingSet.has(f.path));
          const forcedMentioned = mentionedPaths
            .filter((path) => existingSet.has(path) && !plannedExisting.some((f) => f.path === path))
            .map((path) => ({ path, purpose: `Surgically fix the user-reported issue in ${path}; do not change unrelated logic or styling.` }));
          fileList = [...forcedMentioned, ...plannedExisting]
            .filter((f) => mentionedSet.size === 0 || mentionedSet.has(f.path))
            .slice(0, mentionedSet.size > 0 ? mentionedSet.size : 3);
          if (fileList.length === 0 && mentionedSet.size === 0) {
            fileList = existingPathsList
              .filter((path: string) => /\/src\/App\.tsx$|BottomTab|TabBar|Nav/i.test(path))
              .slice(0, 3)
              .map((path: string) => ({ path, purpose: `Surgically fix the user-reported click/navigation issue in ${path}; do not change unrelated logic or styling.` }));
          }
        }

        if (isResume && fallbackPaths.length > 0) {
          const planned = new Set(fileList.map((f) => f.path));
          const repairEntries = resumeRepairPaths
            .filter((path) => !planned.has(path))
            .map((path) => {
              const base = path.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "file";
              return {
                path,
                purpose: `Replace the current baseline placeholder for ${base} with real production code that matches the existing app structure.`,
              };
            });
          fileList = [...repairEntries, ...fileList];
        }

        // (resume-hardening) Force-merge any pending files extracted from the user's
        // pasted log so the AI can't shrug and return an empty list when its
        // freshly-generated plan happens to skip them.
        if (isResume && pendingFromLog.length > 0) {
          const planned = new Set(fileList.map((f) => f.path));
          const pendingEntries = pendingFromLog
            .filter((path) => !planned.has(path) && !realPathSet.has(path))
            .map((path) => {
              const base = path.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "file";
              return {
                path,
                purpose: `Continue the previous interrupted run: write the complete production-ready ${base} file consistent with the existing app structure.`,
              };
            });
          fileList = [...pendingEntries, ...fileList];
        }

        if (isResume && realExistingPathsList.length > 0) {
          // Only filter out REAL files — keep placeholder/stub files so they get rewritten.
          const realSet = new Set(realExistingPathsList.filter((p) => !fallbackPaths.includes(p)));
          fileList = fileList.filter((f) => !realSet.has(f.path));
        }

        const deduped = new Map<string, { path: string; purpose: string }>();
        for (const f of fileList) deduped.set(f.path, f);
        fileList = Array.from(deduped.values());

        if (fileList.length === 0) {
          send({
            type: "done",
            summary: isResume
              ? "✅ Nothing unfinished found — the existing files already look complete. If preview still crashes, send the runtime error and I’ll patch that file only."
              : "AI did not return any files. Try again with a more specific app request.",
          });
          controller.close();
          return;
        }

        // (o) Dependency-aware file ordering. We can't run a real dependency graph
        // here (the files don't exist yet), but we KNOW from the blueprint structure
        // which kinds of files depend on which. Sort by tier so leaves are written
        // first and consumers can reference them:
        //   1. config + App.tsx (entry MUST be early so even partial generations boot)
        //   2. data    (mock JSON arrays — no imports of project code)
        //   3. types & utils (pure TS, imported by everything)
        //   4. components (reusable, imported by screens & App)
        //   5. screens   (import components + types + data)
        //   6. anything else
        // NOTE: App.tsx promoted to tier 1 (was tier 6). If generation gets
        // interrupted halfway, the project still has a working entry point —
        // screens may show "coming soon" stubs but the app boots and routes.
        const fileTier = (path: string): number => {
          const p = path.toLowerCase();
          if (p.endsWith("package.json") || p.endsWith("tsconfig.json") || p.endsWith("index.html")) return 1;
          if (p.endsWith("/app.tsx") || p.endsWith("/src/app.tsx")) return 1;
          if (p.includes("/data/") || p.endsWith("/mock.ts") || p.endsWith("/mockdata.ts")) return 2;
          if (p.endsWith("/types.ts") || p.endsWith("/utils.ts") || p.endsWith("/helpers.ts") ||
              p.endsWith("/constants.ts") || p.includes("/lib/") || p.includes("/utils/") ||
              p.includes("/types/")) return 3;
          if (p.includes("/components/")) return 4;
          if (p.includes("/screens/") || p.includes("/pages/")) return 5;
          return 5; // default with screens
        };
        fileList.sort((a, b) => {
          const ta = fileTier(a.path);
          const tb = fileTier(b.path);
          if (ta !== tb) return ta - tb;
          // Stable: shorter path first within the same tier (parents before children)
          return a.path.length - b.path.length;
        });

        send({
          type: "status",
            message: isResume
              ? `📋 Continuing with ${fileList.length} unfinished/missing files: ${fileList.map((f) => f.path.split("/").pop()).join(" → ")}`
              : targetedFix
                ? `📋 Will patch ${fileList.length} file${fileList.length === 1 ? "" : "s"}: ${fileList.map((f) => f.path.split("/").pop()).join(" → ")}`
                : `📋 Will create ${fileList.length} files (dependency-ordered): ${fileList.map((f) => f.path.split("/").pop()).join(" → ")}`,
        });

        // ═══ DATA CONTRACT — derive once, inject everywhere ═══
        // For NEW app generation, ask the AI to define the EXACT shape of the
        // mock data file. We then force the mock file to match this shape and
        // tell every screen which keys/fields it can rely on. This eliminates
        // the "_mock.default is undefined" / shape-mismatch class of bugs.
        // Skip in targeted-fix and resume modes (we keep existing shape there).
        let dataContract: DataContract | null = null;
        // FREEDOM_MODE: skip data-contract derivation entirely. Re-enable by flipping the flag.
        const mockFileInPlan = (!FREEDOM_MODE && mode === "generate" && !targetedFix && !isResume)
          ? findMockFilePath(fileList)
          : null;

        if (mockFileInPlan) {
          send({ type: "status", message: "📐 Defining data contract for this app..." });
          try {
            const contractSys = `You are a senior mobile-app data architect. Based on the user request and plan, define the EXACT data shape the app's mock file must export.

${planCtx}

Planned files for this app:
${fileList.map((f) => `  - ${f.path}  — ${f.purpose}`).join("\n")}

The mock data file is: ${mockFileInPlan}

RULES:
- Add ONLY the keys this specific app actually needs. A portfolio app might need {projects, about, contact}; a food app might need {restaurants, categories, cart, user}; a fitness app might need {workouts, stats, profile, history}. Use what THIS app needs — no more, no less.
- For each array key, list the fields each item has (id, title, image, etc.) and a realistic minItems count (usually 3-8).
- For each object key, list the fields it contains.
- Field types should be simple TypeScript hints: "string", "number", "boolean", "string[]", "object {label, url}".
- Return via the define_data_contract tool.`;

            const cRes = await callGateway(apiKey, {
              model: MODEL,
              messages: [
                { role: "system", content: contractSys },
                { role: "user", content: userMessage },
              ],
              tools: [CONTRACT_TOOL],
              tool_choice: { type: "function", function: { name: "define_data_contract" } },
            });
            if (cRes.ok) {
              const cData = await cRes.json();
              const cCall = cData.choices?.[0]?.message?.tool_calls?.[0];
              if (cCall?.function?.name === "define_data_contract") {
                try {
                  const args = JSON.parse(cCall.function.arguments);
                  if (args && Array.isArray(args.keys) && args.keys.length > 0) {
                    dataContract = {
                      filePath: args.filePath || mockFileInPlan,
                      exportType: args.exportType === "named" ? "named" : "default",
                      exportName: args.exportName,
                      keys: args.keys.map((k: any) => ({
                        name: String(k.name),
                        shape: k.shape === "object" || k.shape === "scalar" ? k.shape : "array",
                        fields: Array.isArray(k.fields)
                          ? k.fields.map((f: any) => ({ name: String(f.name), type: String(f.type) }))
                          : [],
                        minItems: typeof k.minItems === "number" ? k.minItems : undefined,
                      })),
                    };
                    const keyNames = dataContract.keys.map((k) => k.name).join(", ");
                    send({
                      type: "status",
                      message: `📐 Contract: ${dataContract.exportType} export with keys { ${keyNames} } → mock + screens locked to this shape.`,
                    });
                  }
                } catch (e) {
                  console.error("contract parse error", e);
                }
              }
            }
          } catch (e) {
            console.error("contract call error", e);
          }
          if (!dataContract) {
            send({
              type: "status",
              message: "⚠️ Could not derive a data contract — proceeding without one (shape mismatches possible).",
            });
          }
        }
        // ═══ END DATA CONTRACT ═══

        // ---- Layer 2.5: Pre-generate STUBS for every planned file ----
        // Save them immediately so the preview ALWAYS has a working baseline.
        // If AI generation later fails for any file, the stub stays — preview never breaks.
        // For EDIT mode the file already exists in `files` (= previous_version), so we skip stubs.
        const stubByPath = new Map<string, string>();
        if (ENABLE_BASELINE_STUBS && mode === "generate") {
          let stubCount = 0;
          for (const f of fileList) {
            // Don't stub a file the user already has (resume mode)
            if ((files || []).some((ef: any) => ef.path === f.path)) continue;
            const stub = buildDeterministicFallback(f.path, f.purpose);
            if (stub) {
              stubByPath.set(f.path, stub);
              send({ type: "stub", path: f.path, content: stub });
              stubCount++;
            }
          }
          if (stubCount > 0) {
            send({
              type: "status",
              message: `🦴 Saved ${stubCount} stub file${stubCount === 1 ? "" : "s"} as baseline — preview is live now. Filling in real code next…`,
            });
          }
        }

        // ---- Step 2: generate each file one by one (with validation + targeted retry) ----
        const writtenFiles: { path: string; content: string }[] = [];

        // (p) Reference file injection — build a SHORT, scannable list of files the AI
        // is allowed to import from. Includes already-written files (this run) + existing
        // project files (edit mode) + planned files (so the AI can wire forward refs).
        // We give names + 1-line purpose only; full content is still in `writtenFiles` block
        // for cross-file consistency. The KEY rule we hammer: "import from this list — DO
        // NOT invent new file paths."
        const buildReferenceBlock = (currentPath: string): string => {
          type Ref = { path: string; purpose: string; status: string };
          const refs: Ref[] = [];
          for (const w of writtenFiles) {
            if (w.path === currentPath) continue;
            refs.push({ path: w.path, purpose: "(written this session)", status: "✅" });
          }
          for (const ef of files || []) {
            if (ef.path === currentPath) continue;
            if (writtenFiles.some((w) => w.path === ef.path)) continue;
            refs.push({ path: ef.path, purpose: "(existing project file)", status: "📁" });
          }
          for (const pf of fileList) {
            if (pf.path === currentPath) continue;
            if (refs.some((r) => r.path === pf.path)) continue;
            refs.push({ path: pf.path, purpose: pf.purpose, status: "🕐" });
          }
          if (refs.length === 0) {
            return `═══ AVAILABLE PROJECT FILES ═══\n(none — this is the first file)\n═══ END AVAILABLE FILES ═══\n\n`;
          }
          const lines = refs
            .map((r) => `  ${r.status} ${r.path}  — ${r.purpose}`)
            .join("\n");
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

        // (Two-pass generation removed — single-pass writeFullFile only.)

        // Helper: ask AI to write a fresh full file (RAW text mode — no tool calls).
        // (m) `model` parameter lets the validation loop rotate to fallback models.
        const writeFullFile = async (
          f: { path: string; purpose: string },
          extraGuidance = "",
          model: string = MODEL,
          stateSnapshot: string = ""
        ): Promise<string> => {
          // ── Inject the data contract into either the mock file or its consumers ──
          let contractBlock = "";
          if (dataContract) {
            if (f.path === dataContract.filePath) {
              contractBlock = `\n${renderContractForMockFile(dataContract)}\n`;
            } else {
              contractBlock = `\n${renderContractForConsumer(dataContract)}\n`;
            }
          }

          const writeSys = `You are a senior mobile-app engineer writing ONE file. ${MOBILE_RULES}\n${DATABASE_RULES}${needsDashboardRules(userMessage) ? `\n${DASHBOARD_RULES}\n` : ""}\n${supabaseCtx}
${blueprintCtx}

${planCtx}
${contractBlock}
${stateSnapshot}${buildReferenceBlock(f.path)}Files already written in this session (SUMMARIES — exports + prop signatures only):
${renderSummaries(writtenFiles) || "(none yet)"}

${filesCtx}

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

          const r = await callGateway(apiKey, {
            model,
            messages: [
              { role: "system", content: writeSys },
              { role: "user", content: `Write the file ${f.path} now. Output only the fenced code block.` },
            ],
          });
          if (r.status === 429) throw new Error("RATE_LIMIT");
          if (r.status === 402) throw new Error("CREDITS");
          if (!r.ok) throw new Error("GATEWAY");
          const data = await r.json();
          const raw = data.choices?.[0]?.message?.content || "";
          return extractCodeBlock(raw);
        };

        // Helper: ask AI for a TARGETED patch via raw text (no tool calls)
        // (l) Helper: ask AI for a TARGETED patch using rich error context.
        // We pass: file path, total lines, exact Babel error (message + line + column),
        // a numbered code window around the error, AND the previous failed attempts
        // so the model doesn't propose the same fix again.
        const fixWithPatch = async (
          path: string,
          brokenContent: string,
          err: ValidationError,
          previousAttempts: string[] = [],
          model: string = REPAIR_MODEL,
        ): Promise<string | null> => {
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

          const r = await callGateway(apiKey, {
            model,
            messages: [
              { role: "system", content: sys },
              { role: "user", content: `Output the patch in the required format.` },
            ],
          });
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
        };

        // Helper: ask AI for DIFF PATCHES against an existing file (edit mode)
        const writeDiffPatch = async (
          path: string,
          existing: string,
          purpose: string
        ): Promise<{ patches: { startLine: number; endLine: number; replacement: string }[] } | null> => {
          const lines = existing.split("\n");
          const numbered = lines.map((ln, i) => `${String(i + 1).padStart(4)} | ${ln}`).join("\n");

          const sys = `You are a senior mobile-app engineer making a SURGICAL edit to an existing file. Do NOT rewrite the whole file. Return only the smallest set of line-range patches needed.

${MOBILE_RULES}
${DATABASE_RULES}
${needsDashboardRules(userMessage) ? DASHBOARD_RULES : ""}
${supabaseCtx}

User request: ${userMessage}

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

          const r = await callGateway(apiKey, {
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
        };

        // Map of existing files for quick lookup (edit mode)
        const existingByPath = new Map<string, string>();
        for (const ef of files || []) existingByPath.set(ef.path, ef.content);

        // (t) Track recent validation errors so the snapshot can warn the model
        // about problem patterns it just produced.
        const recentErrors: RecentError[] = [];

        // (f) Smaller chunks per call — process file list in groups of CHUNK_SIZE so the AI's
        // attention stays focused. Each chunk announces its boundaries; per-file calls still
        // include all previously-written files in their context for cross-file consistency.
        const CHUNK_SIZE = 3;
        const totalChunks = Math.ceil(fileList.length / CHUNK_SIZE);

        for (let i = 0; i < fileList.length; i++) {
          const f = fileList[i];

          // Announce chunk boundary at the start of each group
          if (i % CHUNK_SIZE === 0) {
            const chunkIdx = Math.floor(i / CHUNK_SIZE) + 1;
            const chunkEnd = Math.min(i + CHUNK_SIZE, fileList.length);
            const chunkPaths = fileList
              .slice(i, chunkEnd)
              .map((cf) => cf.path.split("/").pop())
              .join(", ");
            send({
              type: "status",
              message: `📦 Chunk ${chunkIdx}/${totalChunks}: ${chunkPaths}`,
            });
          }

          const existing = existingByPath.get(f.path);
          const existingIsFallback = isGeneratedFallbackContent(existing);
          const isDiffEligible = mode === "edit" && existing && existing.length > 0 && !existingIsFallback;

          // (t) Build per-file project state snapshot — file tree, progress, recent errors.
          const stateSnapshot = buildStateSnapshot({
            allPlannedPaths: fileList.map((pf) => pf.path),
            writtenPaths: writtenFiles.map((w) => w.path),
            existingPaths: (files || []).map((ef: any) => ef.path),
            currentPath: f.path,
            totalFiles: fileList.length,
            fileIndex: i,
            recentErrors,
          });

          let content = "";

          if (isDiffEligible) {
            send({
              type: "status",
              message: `✏️ Patching ${f.path.split("/").pop()} (${i + 1}/${fileList.length})...`,
            });
            try {
              const result = await writeDiffPatch(f.path, existing!, f.purpose);
              if (result && result.patches.length > 0) {
                const patched = applyPatches(existing!, result.patches);
                const errAfter = validateCode(f.path, patched);
                if (!errAfter) {
                  content = patched;
                  send({
                    type: "status",
                    message: `🩹 Applied ${result.patches.length} patch${result.patches.length === 1 ? "" : "es"} to ${f.path.split("/").pop()}.`,
                  });
                } else {
                  send({
                    type: "status",
                    message: `⚠️ Patch syntax invalid for ${f.path.split("/").pop()} (${errAfter.message}) — full rewrite fallback.`,
                  });
                }
              } else {
                send({
                  type: "status",
                  message: `⚠️ No valid patches for ${f.path.split("/").pop()} — full rewrite fallback.`,
                });
              }
            } catch (e: any) {
              if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                controller.close();
                return;
              }
              send({
                type: "status",
                message: `⚠️ Patch gateway error for ${f.path.split("/").pop()} — full rewrite fallback.`,
              });
            }
          }

          if (!content) {
            // Single-pass generation only — simpler, fewer AI calls, less confusion.
            try {
              send({ type: "status", message: `📝 Writing ${f.path} (${i + 1}/${fileList.length})...` });
              content = await writeFullFile(f, "", MODEL, stateSnapshot);
            } catch (e: any) {
              if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                controller.close();
                return;
              }
              send({ type: "status", message: `⚠️ Skipped ${f.path.split("/").pop()} (gateway error) — ask me to retry it.` });
              continue;
            }
          }
        
          if (!content) {
            send({ type: "status", message: `⚠️ Empty output for ${f.path.split("/").pop()} — skipping. Ask me to retry it.` });
            continue;
          }

          // ---- Pipeline: (k) auto-fix → (validator) syntax → (validator) imports → (j) light type check ----
          // Build the universe of "known" paths so import resolution works:
          // every planned file in this run + existing project files + already-written files.
          const knownPaths = new Set<string>();
          for (const pf of fileList) knownPaths.add(pf.path);
          for (const ef of files || []) knownPaths.add(ef.path);
          for (const wf of writtenFiles) knownPaths.add(wf.path);
          knownPaths.add(f.path);
          const allPathsArr = () => Array.from(knownPaths);

          // (k) ESLint-style auto-fix: removes unused imports, adds missing semicolons,
          // cleans whitespace. Safe textual transforms — runs before validation so the
          // AI doesn't get retried for issues we can fix ourselves.
          const fix = autoFix(f.path, content);
          if (fix.fixes.length > 0) {
            content = fix.content;
            send({
              type: "status",
              message: `🧹 Auto-fixed ${f.path.split("/").pop()}: ${fix.fixes.join("; ")}.`,
            });
          }

          // (Layer 1) LOCAL syntax repair — aggressive AST/structural fixes that
          // burn ZERO tokens. Runs before the AI ever sees an error so ~70% of
          // common AI mistakes (missing React import, unclosed JSX, unbalanced
          // braces, missing default export, class= → className=) get fixed for free.
          const lfx = localSyntaxFix(f.path, content);
          if (lfx.fixes.length > 0) {
            content = lfx.content;
            send({
              type: "status",
              message: `🛠️ Local fix ${f.path.split("/").pop()}: ${lfx.fixes.join("; ")}.`,
            });
          }

          // ── Layer 1.5: Semantic Runtime Guard ──────────────────────────
          // Zero tokens. Catches hook-returned vars used without null guards
          // (e.g. `balance.toFixed()` when balance can be undefined on mount).
          // Auto-fixes the obvious cases; escalates the rest to Claude.
          const semFix = semanticAutoFix(f.path, content);
          if (semFix.fixes.length > 0) {
            content = semFix.content;
            send({
              type: "status",
              message: `🛡️ Semantic fix ${f.path.split("/").pop()}: ${semFix.fixes.slice(0, 3).join("; ")}${semFix.fixes.length > 3 ? ` (+${semFix.fixes.length - 3} more)` : ""}.`,
            });
          }

          const semIssues = analyzeSemanticRisks(f.path, content);
          const semErrors = semIssues.filter((i) => i.severity === "error");

          if (semErrors.length > 0) {
            send({
              type: "status",
              message: `🧠 ${semErrors.length} semantic runtime risk${semErrors.length === 1 ? "" : "s"} in ${f.path.split("/").pop()} — asking Claude to fix...`,
            });
            try {
              const claudeFixed = await claudeReviewFix(
                {
                  path: f.path,
                  brokenContent: content,
                  errorMessage: renderSemanticIssuesForPrompt(semIssues),
                  errorLine: semErrors[0].line,
                  errorColumn: semErrors[0].column,
                },
                apiKey,
              );
              if (claudeFixed) {
                const syntaxErr = validateCode(f.path, claudeFixed);
                if (!syntaxErr) {
                  const semAfter = analyzeSemanticRisks(f.path, claudeFixed);
                  const semErrorsAfter = semAfter.filter((i) => i.severity === "error");
                  if (semErrorsAfter.length < semErrors.length) {
                    content = claudeFixed;
                    send({
                      type: "status",
                      message: semErrorsAfter.length === 0
                        ? `✅ Semantic fix applied to ${f.path.split("/").pop()} — no more runtime crash risks.`
                        : `🔶 Semantic errors reduced in ${f.path.split("/").pop()}: ${semErrors.length} → ${semErrorsAfter.length}.`,
                    });
                  } else {
                    send({
                      type: "status",
                      message: `⚠️ Claude semantic fix did not reduce errors in ${f.path.split("/").pop()} — keeping previous version.`,
                    });
                  }
                } else {
                  send({
                    type: "status",
                    message: `⚠️ Claude semantic fix introduced a syntax error in ${f.path.split("/").pop()} — keeping previous version.`,
                  });
                }
              }
            } catch (e: any) {
              console.error("[Semantic Guard] claudeReviewFix failed:", e);
              // Non-fatal — continue with whatever auto-fix gave us
            }
          }
          // ── End Layer 1.5 ───────────────────────────────────────────────

          // ── Contract validation for the mock data file ──
          // If this is the mock file and it doesn't match the agreed shape,
          // give the AI ONE chance to rewrite it with the contract enforced.
          if (dataContract && f.path === dataContract.filePath) {
            const issues = validateMockAgainstContract(content, dataContract);
            const errors = issues.filter((i) => i.severity === "error");
            if (errors.length > 0) {
              send({
                type: "status",
                message: `📐 Mock file violates contract: ${errors.map((e) => e.message).join(" | ")} — regenerating...`,
              });
              try {
                const fresh = await writeFullFile(
                  f,
                  `\nPREVIOUS ATTEMPT VIOLATED THE DATA CONTRACT:\n${errors.map((e) => `  - ${e.message}`).join("\n")}\n\nFIX: re-read the DATA CONTRACT block above and produce a file that matches it EXACTLY (correct export type, all required keys, all required fields).`,
                  MODEL,
                  ""
                );
                if (fresh && fresh.trim().length > 0) {
                  content = fresh;
                  const issues2 = validateMockAgainstContract(content, dataContract);
                  const errs2 = issues2.filter((i) => i.severity === "error");
                  if (errs2.length === 0) {
                    send({ type: "status", message: `📐 Mock file now matches contract.` });
                  } else {
                    send({
                      type: "status",
                      message: `⚠️ Mock file still violates contract after retry — accepting anyway (consumers may crash).`,
                    });
                  }
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
              }
            } else {
              send({ type: "status", message: `📐 Mock file matches contract ✓` });
            }
          }

          // ── Contract validation for CONSUMER files (screens/components) ──
          // If a screen accesses keys that aren't in the contract, give the AI
          // ONE chance to rewrite it using only the valid keys/fields.
          if (dataContract && f.path !== dataContract.filePath) {
            const cIssues = validateConsumerAgainstContract(f.path, content, dataContract);
            const cErrors = cIssues.filter((i) => i.severity === "error");
            const cWarns = cIssues.filter((i) => i.severity === "warn");
            if (cErrors.length > 0) {
              send({
                type: "status",
                message: `📐 ${f.path.split("/").pop()} accesses unknown contract keys — regenerating...`,
              });
              try {
                const fresh = await writeFullFile(
                  f,
                  `\nPREVIOUS ATTEMPT VIOLATED THE DATA CONTRACT (consumer side):\n${cErrors.map((e) => `  - ${e.message}`).join("\n")}\n\nFIX: re-read the DATA CONTRACT block above. Use ONLY the keys + fields listed there. Do NOT invent new keys. Guard arrays with Array.isArray() and use optional chaining for objects.`,
                  MODEL,
                  ""
                );
                if (fresh && fresh.trim().length > 0) {
                  content = fresh;
                  const cIssues2 = validateConsumerAgainstContract(f.path, content, dataContract);
                  const cErrs2 = cIssues2.filter((i) => i.severity === "error");
                  if (cErrs2.length === 0) {
                    send({ type: "status", message: `📐 ${f.path.split("/").pop()} now matches contract ✓` });
                  } else {
                    send({
                      type: "status",
                      message: `⚠️ ${f.path.split("/").pop()} still accesses unknown keys after retry — accepting (may crash at runtime).`,
                    });
                  }
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
              }
            } else if (cWarns.length > 0) {
              send({
                type: "status",
                message: `📐 ${f.path.split("/").pop()}: ${cWarns[0].message.split(" — ")[1] ?? "missing array guard"} (non-blocking)`,
              });
            }
          }

          // Simplified validation: only Babel parse. Import/type/smoke errors
          // surface at runtime (caught by the preview's auto-heal pipeline).
          const runValidation = (c: string): ValidationError | null =>
            validateCode(f.path, c);

          let err = runValidation(content);
          let patchAttempts = 0;
          let rewriteAttempts = 0;
          // (l) Track every failed patch replacement so the AI doesn't propose the same fix twice.
          const previousPatchAttempts: string[] = [];
          // (m) Repair model — Claude Sonnet 4.6 is far better at surgical patches
          // and understanding cascade errors than Grok. Grok only writes the first draft.
          let currentModel = REPAIR_MODEL;
          // Per-file repair budget. NOTE: Babel only surfaces the FIRST syntax
          // error per pass. So a file with 5 broken lines will burn 5 patch
          // attempts even though each one is a different bug. Budget must be
          // generous enough to clear several real errors before falling back to
          // a full rewrite. Increased per user feedback: previously 4 patches +
          // 3 rewrites was too tight for files with many cascading issues.
          const MAX_PATCH = 8;
          const MAX_REWRITE = 5;
          // Track which lines we've already tried to patch — if we keep landing
          // on the SAME line after a "fix", the patch isn't making progress and
          // we should jump to a rewrite instead of burning more patch attempts.
          let lastErrLine: number | null = null;
          let stuckOnSameLineCount = 0;
          let errorIndex = 0;

          while (err && (patchAttempts < MAX_PATCH || rewriteAttempts < MAX_REWRITE)) {
            // Track whether this is a NEW error (different line) or the SAME
            // line we just tried to fix. Same-line repeats mean no progress.
            const currentErrLine = err.line ?? null;
            if (currentErrLine !== null && currentErrLine === lastErrLine) {
              stuckOnSameLineCount++;
            } else {
              stuckOnSameLineCount = 0;
              errorIndex++;
            }
            lastErrLine = currentErrLine;

            // (Layer 1) Before burning AI tokens on a retry, try local repair again.
            if (err.kind !== "import") {
              const lfx2 = localSyntaxFix(f.path, content);
              if (lfx2.fixes.length > 0 && lfx2.content !== content) {
                content = lfx2.content;
                const errAfterLocal = runValidation(content);
                if (!errAfterLocal) {
                  send({
                    type: "status",
                    message: `🛠️ Local fix recovered ${f.path.split("/").pop()} (${lfx2.fixes.join("; ")}) — no AI call needed.`,
                  });
                  err = null;
                  break;
                }
                if ((errAfterLocal.line ?? 0) > (err.line ?? 0)) {
                  err = errAfterLocal;
                }
              }
            }

            // (cascade) Skip targeted patches when the error looks like a cascade
            // (unclosed JSX, unbalanced braces, error near EOF). Patching a
            // symptom won't fix the root cause — go straight to full rewrite.
            const cascade = isCascadeError(err, content);
            if (cascade && patchAttempts === 0) {
              send({
                type: "status",
                message: `⚡ Cascade error detected in ${f.path.split("/").pop()} — skipping patch, full rewrite (model: ${currentModel.split("/").pop()}).`,
              });
              patchAttempts = MAX_PATCH; // force-skip patch path
            }

            // If we've patched the same line 2+ times with no progress, the
            // model is stuck — force a full rewrite instead of burning more
            // patch attempts on a fix that clearly isn't working.
            if (stuckOnSameLineCount >= 2 && patchAttempts < MAX_PATCH) {
              send({
                type: "status",
                message: `⚠️ Stuck on line ${currentErrLine ?? "?"} of ${f.path.split("/").pop()} after ${stuckOnSameLineCount} patches — escalating to full rewrite.`,
              });
              patchAttempts = MAX_PATCH; // force-skip patch path → go to rewrite
              stuckOnSameLineCount = 0;
            }

            // (l) Targeted patch with rich error context. Skip for import errors
            // (those need a full rewrite with the valid path list).
            if (err.kind !== "import" && patchAttempts < MAX_PATCH) {
              patchAttempts++;
              send({
                type: "status",
                message: `🔧 Error #${errorIndex} in ${f.path.split("/").pop()} at line ${err.line ?? "?"} — fix attempt ${patchAttempts}/${MAX_PATCH} (model: ${currentModel.split("/").pop()})...`,
              });
              const beforePatch = content;
              const patched = await fixWithPatch(f.path, content, err, previousPatchAttempts, currentModel);
              if (patched && patched !== beforePatch) {
                previousPatchAttempts.push(
                  patched.split("\n").slice(
                    Math.max(0, (err.line ?? 1) - 7),
                    (err.line ?? 1) + 6
                  ).join("\n")
                );
                content = patched;
                err = runValidation(content);
                continue;
              }
              const nm = nextModel(currentModel);
              if (nm && nm !== currentModel) {
                send({
                  type: "status",
                  message: `🔁 Patch produced no change — switching to fallback model ${nm.split("/").pop()}.`,
                });
                currentModel = nm;
                continue;
              }
            }
            if (rewriteAttempts < MAX_REWRITE) {
              rewriteAttempts++;
              const isImport = err.kind === "import";
              send({
                type: "status",
                message: isImport
                  ? `📦 Import error in ${f.path.split("/").pop()} — rewriting with valid imports (model: ${currentModel.split("/").pop()})...`
                  : `♻️ Patch failed — full rewrite of ${f.path.split("/").pop()} (model: ${currentModel.split("/").pop()})...`,
              });
              try {
                const guidance = isImport
                  ? `\nPREVIOUS ATTEMPT FAILED IMPORT RESOLUTION:\n  ${err.message}\n  at line ${err.line}\n\nFIX RULES:\n- Only import from these packages: react, react-dom, lucide-react, framer-motion.\n- Local imports MUST point at one of these existing/planned project files (use relative paths like './foo' or '../bar/baz'):\n${allPathsArr().map((p) => `  - ${p}`).join("\n")}\n- Do NOT invent file paths. If you need a helper, inline it in this file.`
                  : `\nPREVIOUS ATTEMPT FAILED with this Babel parse error — DO NOT repeat it:\n  ${err.message}\n  at line ${err.line}, column ${err.column}\nWrite a fresh, simpler implementation that compiles cleanly.`;
                const fresh = await writeFullFile(f, guidance, currentModel, stateSnapshot);
                if (fresh) {
                  content = fresh;
                  err = runValidation(content);
                  continue;
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
              }
            }
            break;
          }

          // ═══ LAYER 2: Claude (via OpenRouter) deep review fallback ═══
          // Layer 1 (validator + autofix + localfix + patch + rewrite) couldn't fix it.
          // Last resort: send broken file + error to Claude 3.5 Sonnet for a semantic rewrite.
          if (err && ENABLE_CLAUDE_LAYER_2) {
            send({
              type: "status",
              message: `🧠 Layer 2: Claude reviewing ${f.path.split("/").pop()} (${err.message.slice(0, 60)}...)`,
            });
            try {
              const claudeFixed = await claudeReviewFix(
                {
                  path: f.path,
                  brokenContent: content,
                  errorMessage: err.message,
                  errorLine: err.line,
                  errorColumn: err.column,
                },
                apiKey,
              );
              if (claudeFixed) {
                const claudeErr = runValidation(claudeFixed);
                if (!claudeErr) {
                  content = claudeFixed;
                  err = null;
                  send({
                    type: "status",
                    message: `✅ Claude Layer 2 fixed ${f.path.split("/").pop()}.`,
                  });
                } else {
                  send({
                    type: "status",
                    message: `⚠️ Claude Layer 2 returned still-broken code for ${f.path.split("/").pop()}.`,
                  });
                }
              }
            } catch (e) {
              console.error("[Layer 2] Claude review failed:", e);
            }
          }

          // Smart Fallback disabled — user prefers the AI to write real code.
          // If generation fails, we skip the file (preserving last-known-good or nothing)
          // so the user can ask the AI to retry it without placeholders polluting the project.
          let usedFallback = false;
          if (err && ENABLE_SMART_FALLBACK) {
            const label = err.kind === "import" ? "import error" : "syntax error";
            const deterministic = buildDeterministicFallback(f.path, f.purpose);
            if (deterministic) {
              const fallbackErr = runValidation(deterministic);
              if (!fallbackErr) {
                content = deterministic;
                err = null;
                usedFallback = true;
                send({
                  type: "status",
                  message: `🛟 ${f.path.split("/").pop()} couldn't be generated cleanly (${label}) — inserted a working "Coming soon" placeholder. Ask "fix ${f.path.split("/").pop()}" to retry just this file.`,
                });
              }
            }
          }

          if (err) {
            const label = err.kind === "import" ? "import error" : "syntax error";
            recentErrors.push({ path: f.path, message: err.message, line: err.line });
            // Layer 2: Last-Known-Good cache. We never emit a `file` event for a broken file,
            // so the client keeps the previous valid version (edit mode) or the stub (generate mode).
            const fileName = f.path.split("/").pop();
            const keptMsg = mode === "edit" && existingByPath.has(f.path)
              ? `❌ ${fileName} still has a ${label} (${err.message}). Kept the previous working version — preview is intact.`
              : stubByPath.has(f.path)
                ? `❌ ${fileName} still has a ${label} (${err.message}). Kept the baseline stub — preview is intact.`
                : `❌ ${fileName} still has a ${label} (${err.message}). Skipping to next file.`;
            send({
              type: "status",
              message: keptMsg,
            });
            continue;
          }

          // ═══ INTERACTION VALIDATOR ═══
          // After Babel passes, statically check that buttons/tabs aren't dead.
          // For tab bars + App.tsx errors are blocking — try ONE rewrite to fix.
          // For other files we only emit a warning status (don't block shipping).
          // FREEDOM_MODE: skip the interaction validator entirely.
          if (!FREEDOM_MODE && !usedFallback) {
            const ix = validateInteractions(f.path, content);
            const ixErrs = ix.filter((i) => i.severity === "error");
            const ixWarns = ix.filter((i) => i.severity === "warn");
            const isCriticalFile = /BottomTabBar|TabBar|BottomNav|Tabs|\/App\.tsx$/i.test(f.path);

            if (ixErrs.length > 0 && isCriticalFile) {
              send({
                type: "status",
                message: `🖱️ Interaction issue in ${f.path.split("/").pop()}: ${ixErrs[0].message} — asking AI to wire real handlers...`,
              });
              try {
                const guidance = `\nPREVIOUS ATTEMPT HAD BROKEN INTERACTIONS — fix these:\n${renderInteractionIssuesForPrompt(ix)}\n\nMUST: every <button>/<Pressable> needs a real onClick that calls back into a setter prop (onTabChange / setActiveTab / onSelect). NEVER use onClick={() => {}} dead handlers. App.tsx must hold useState for the active tab and pass setActiveTab down to the tab bar.`;
                const fresh = await writeFullFile(f, guidance, currentModel, "");
                if (fresh && fresh.trim().length > 0) {
                  const freshErr = runValidation(fresh);
                  if (!freshErr) {
                    content = fresh;
                    const ix2 = validateInteractions(f.path, content);
                    const ix2Errs = ix2.filter((i) => i.severity === "error");
                    if (ix2Errs.length === 0) {
                      send({ type: "status", message: `🖱️ Interactions wired correctly now ✓` });
                    } else {
                      send({
                        type: "status",
                        message: `⚠️ ${f.path.split("/").pop()} still has interaction issues — shipping anyway, smoke test will retry.`,
                      });
                    }
                  }
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
              }
            } else if (ixWarns.length > 0) {
              send({
                type: "status",
                message: `🖱️ ${f.path.split("/").pop()}: ${ixWarns[0].message}`,
              });
            }
          }
          // ═══ END INTERACTION VALIDATOR ═══

          send({
            type: "status",
            message: usedFallback
              ? `⚠️ ${f.path.split("/").pop()} validated as placeholder (retry to get real code).`
              : `✅ ${f.path.split("/").pop()} validated.`,
          });
          writtenFiles.push({ path: f.path, content, isFallback: usedFallback } as any);
          send({ type: "file", path: f.path, content });
        }

        // ═══ Layer 6: Hybrid Auto-Retry for placeholders ═══
        // After main generation, retry fallback placeholders with a STRONGER model
        // using a MINIMAL-implementation prompt. Cost-controlled:
        //   • 0 fallbacks → nothing to do
        //   • 1-3 fallbacks → auto-retry each (1 attempt, strong model)
        //   • 4+ fallbacks → skip (structural problem; would burn tokens)
        const fallbackEntries = writtenFiles.filter((w: any) => w.isFallback);
        const fallbackCount = fallbackEntries.length;

        if (fallbackCount > 0 && fallbackCount <= 3) {
          const RETRY_MODEL = "anthropic/claude-haiku-4.5";
          send({
            type: "status",
            message: `🔄 Auto-retrying ${fallbackCount} placeholder${fallbackCount === 1 ? "" : "s"} with stronger model (${RETRY_MODEL.split("/").pop()})...`,
          });

          const runValidation2 = (path: string, c: string): ValidationError | null =>
            validateCode(path, c);

          let retrySucceeded = 0;
          for (const fb of fallbackEntries) {
            const fileName = fb.path.split("/").pop();
            try {
              const minimalGuidance = `\nIMPORTANT — this is a SIMPLE RETRY because previous attempts failed.\nWrite the MINIMUM working version of this file:\n- Skip complex animations, fancy state, edge-case handling\n- Use only basic UI primitives that are guaranteed to compile\n- Prioritize SYNTAX CORRECTNESS over feature completeness\n- Keep it short (under 80 lines if possible)\n- Must default-export the main component\n- Use only react / lucide-react imports unless absolutely necessary\n`;
              const original = (fileList as any[]).find((x) => x.path === fb.path);
              const purpose = original?.purpose ?? "Screen/component (minimal working version)";
              const retried = await writeFullFile(
                { path: fb.path, purpose },
                minimalGuidance,
                RETRY_MODEL,
              );
              if (!retried || retried.trim().length < 20) {
                send({ type: "status", message: `⚠️ Retry of ${fileName} returned empty — keeping placeholder.` });
                continue;
              }
              const localFixed = localSyntaxFix(fb.path, retried);
              const finalContent = localFixed.fixes.length > 0 ? localFixed.content : retried;
              const verr = runValidation2(fb.path, finalContent);
              if (verr) {
                send({ type: "status", message: `⚠️ Retry of ${fileName} still invalid (${verr.message}) — keeping placeholder.` });
                continue;
              }
              const idx = writtenFiles.findIndex((w) => w.path === fb.path);
              if (idx >= 0) (writtenFiles[idx] as any) = { path: fb.path, content: finalContent, isFallback: false };
              send({ type: "file", path: fb.path, content: finalContent });
              send({ type: "status", message: `✨ ${fileName} successfully regenerated on retry.` });
              retrySucceeded++;
            } catch (retryErr) {
              const msg = retryErr instanceof Error ? retryErr.message : String(retryErr);
              send({ type: "status", message: `⚠️ Retry of ${fileName} failed (${msg}) — keeping placeholder.` });
            }
          }

          if (retrySucceeded > 0) {
            send({
              type: "status",
              message: `🎉 Auto-retry recovered ${retrySucceeded}/${fallbackCount} placeholder${retrySucceeded === 1 ? "" : "s"}.`,
            });
          }
        } else if (fallbackCount >= 4) {
          send({
            type: "status",
            message: `⚠️ ${fallbackCount} files failed to compile cleanly — skipping auto-retry to avoid token waste. Try simplifying your request, then ask me to "fix [filename]" for individual placeholders.`,
          });
        }
        // ═══ End Layer 6 ═══

        // ═══ POST-GENERATION SMOKE TEST ═══
        // Trace the main user flow across files: App.tsx → tab bar → setter →
        // conditional screen rendering → mock data consumption. If the chain is
        // broken, ask the AI to fix the SINGLE most-responsible file (usually
        // App.tsx) — one targeted rewrite, capped at 1 attempt.
        // FREEDOM_MODE: skip the post-generation smoke trace entirely.
        if (!FREEDOM_MODE && mode === "generate" && writtenFiles.length >= 2) {
          const filesForTrace = writtenFiles.map((w: any) => ({ path: w.path, content: w.content }));
          const contractKeys = dataContract ? dataContract.keys.map((k) => k.name) : [];
          let flowIssues = smokeTraceFlow(filesForTrace, contractKeys);
          let flowErrs = flowIssues.filter((i) => i.severity === "error");

          if (flowErrs.length === 0 && flowIssues.length === 0) {
            send({ type: "status", message: `🧪 Smoke test passed — main user flow is wired end-to-end.` });
          } else if (flowErrs.length === 0) {
            send({
              type: "status",
              message: `🧪 Smoke test: ${flowIssues.length} warning${flowIssues.length === 1 ? "" : "s"} (non-blocking) — ${flowIssues[0].message}`,
            });
          } else {
            const target = pickPrimaryFixTarget(flowIssues);
            send({
              type: "status",
              message: `🧪 Smoke test FAILED (${flowErrs.length} error${flowErrs.length === 1 ? "" : "s"}) — main flow broken. Auto-fixing ${target?.split("/").pop() ?? "primary file"}...`,
            });

            if (target) {
              const targetIdx = writtenFiles.findIndex((w) => w.path === target);
              const purposeFromPlan = (fileList as any[]).find((x) => x.path === target)?.purpose ?? "Orchestration entry";

              try {
                const guidance = `\nPOST-GENERATION SMOKE TEST FAILED — the main user flow of this app is broken. Fix this file so all flow errors below are resolved:\n\n${renderFlowIssuesForPrompt(flowIssues)}\n\nMUST:\n- App.tsx must hold useState for the active tab (e.g. const [activeTab, setActiveTab] = useState('home'))\n- App.tsx must import and render the tab bar with a setter prop (e.g. <BottomTabBar activeTab={activeTab} onTabChange={setActiveTab} />)\n- App.tsx must conditionally render every screen based on activeTab (switch/ternary/object map)\n- Tab bar buttons must call onTabChange(tab.id) on click — no dead handlers\n- Every screen must actually consume the mock data fields it was given\n\nReturn the COMPLETE fixed file. Keep all existing UI/styling unless it directly causes a flow error.`;
                const fresh = await writeFullFile(
                  { path: target, purpose: purposeFromPlan },
                  guidance,
                  MODEL,
                  ""
                );
                if (fresh && fresh.trim().length > 20) {
                  const ferr = validateCode(target, fresh);
                  if (!ferr) {
                    if (targetIdx >= 0) (writtenFiles[targetIdx] as any) = { path: target, content: fresh, isFallback: false };
                    send({ type: "file", path: target, content: fresh });
                    const filesForTrace2 = writtenFiles.map((w: any) => ({ path: w.path, content: w.content }));
                    flowIssues = smokeTraceFlow(filesForTrace2, contractKeys);
                    flowErrs = flowIssues.filter((i) => i.severity === "error");
                    if (flowErrs.length === 0) {
                      send({ type: "status", message: `🧪 Smoke test now passes after auto-fix ✓` });
                    } else {
                      send({
                        type: "status",
                        message: `🧪 Smoke test still failing after auto-fix (${flowErrs.length} error${flowErrs.length === 1 ? "" : "s"}) — first issue: ${flowErrs[0].message}`,
                      });
                    }
                  } else {
                    send({
                      type: "status",
                      message: `🧪 Auto-fix produced syntax error (${ferr.message}) — keeping previous version. Ask me to "fix ${target.split("/").pop()}" to retry.`,
                    });
                  }
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
                send({ type: "status", message: `🧪 Smoke test auto-fix failed (${e.message ?? "unknown"}) — proceeding with current files.` });
              }
            }
          }
        }
        // ═══ END SMOKE TEST ═══

        // ═══ API CONTRACT VALIDATOR ═══
        // Catches the silent-fail bug where a hook exports `playSong(index)`
        // but a screen calls `playSong(song, index)` — extra args ignored, UI
        // appears dead. Runs once across all written files; if mismatches found,
        // ONE targeted rewrite of the consumer file with explicit signature
        // guidance. Capped at 1 retry per file to bound cost.
        if (!FREEDOM_MODE && mode === "generate" && writtenFiles.length >= 2) {
          const filesForApi = writtenFiles.map((w: any) => ({ path: w.path, content: w.content }));
          let apiIssues = validateApiContracts(filesForApi);
          let apiErrs = apiIssues.filter((i) => i.severity === "error");

          if (apiErrs.length === 0) {
            send({ type: "status", message: `🔗 API contract check passed — all hook/util signatures match their call sites.` });
          } else {
            const target = pickApiFixTarget(apiIssues);
            send({
              type: "status",
              message: `🔗 API contract MISMATCH (${apiErrs.length} error${apiErrs.length === 1 ? "" : "s"}) — buttons may appear dead. Auto-fixing ${target?.split("/").pop() ?? "consumer file"}...`,
            });

            if (target) {
              const targetIdx = writtenFiles.findIndex((w) => w.path === target);
              const purposeFromPlan = (fileList as any[]).find((x) => x.path === target)?.purpose ?? "Consumer of hooks/utils";
              const targetIssues = apiIssues.filter((i) => i.file === target);

              try {
                const guidance = `\nAPI CONTRACT MISMATCH DETECTED — your previous version passes wrong arguments to imported functions / destructures keys that don't exist. This is a SILENT bug: no error shows but clicks do nothing because extra args are ignored.\n\n${renderApiContractIssuesForPrompt(targetIssues)}\n\nFIX RULES:\n- For every flagged call, OPEN the imported hook/util file in your mind and check its EXACT param list. Match arg count and order.\n- For every flagged destructure, only pull keys the hook actually returns. Remove or rename the rest.\n- Do NOT change the hook signature — fix the CALLER to match.\n- Return the COMPLETE fixed file. Keep all UI/styling intact.`;
                const fresh = await writeFullFile(
                  { path: target, purpose: purposeFromPlan },
                  guidance,
                  REPAIR_MODEL,
                  "",
                );
                if (fresh && fresh.trim().length > 20) {
                  const ferr = validateCode(target, fresh);
                  if (!ferr) {
                    if (targetIdx >= 0) (writtenFiles[targetIdx] as any) = { path: target, content: fresh, isFallback: false };
                    send({ type: "file", path: target, content: fresh });
                    const filesForApi2 = writtenFiles.map((w: any) => ({ path: w.path, content: w.content }));
                    apiIssues = validateApiContracts(filesForApi2);
                    apiErrs = apiIssues.filter((i) => i.severity === "error");
                    if (apiErrs.length === 0) {
                      send({ type: "status", message: `🔗 API contract now matches ✓` });
                    } else {
                      send({
                        type: "status",
                        message: `🔗 API contract still has ${apiErrs.length} mismatch${apiErrs.length === 1 ? "" : "es"} — first: ${apiErrs[0].message}`,
                      });
                    }
                  } else {
                    send({
                      type: "status",
                      message: `🔗 API contract auto-fix produced syntax error — keeping previous version.`,
                    });
                  }
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  controller.close();
                  return;
                }
                send({ type: "status", message: `🔗 API contract auto-fix failed (${e.message ?? "unknown"}) — proceeding.` });
              }
            }
          }
        }
        // ═══ END API CONTRACT VALIDATOR ═══

        send({
          type: "done",
          summary: (() => {
            const total = fileList.length;
            const realFiles = writtenFiles.filter((w: any) => !w.isFallback);
            const fallbackFiles = writtenFiles.filter((w: any) => w.isFallback);
            const ok = realFiles.length;
            const fallbacks = fallbackFiles.length;
            const stubsKept = mode === "generate"
              ? fileList.filter((f) => stubByPath.has(f.path) && !writtenFiles.some((w) => w.path === f.path)).length
              : 0;
            const parts: string[] = [];
            parts.push(`✅ Generated **${ok}/${total} files** with real code.`);
            if (fallbacks > 0) parts.push(`🛟 **${fallbacks} placeholder${fallbacks === 1 ? "" : "s"}** inserted (AI couldn't compile cleanly).`);
            if (stubsKept > 0) parts.push(`📦 **${stubsKept} baseline stub${stubsKept === 1 ? "" : "s"}** kept (skipped due to errors).`);
            const header = parts.join("\n");
            const tip = (fallbacks + stubsKept) > 0
              ? `\n\n💡 Preview is fully working. Ask me to "fix [filename]" to retry any placeholder.`
              : ``;
            const fileList2 = writtenFiles.map((w: any) => `- \`${w.path}\`${w.isFallback ? " _(placeholder)_" : ""}`).join("\n");
            return `${header}${tip}\n\n${fileList2}\n\nCheck the live preview to see your app running.${sqlReport || ""}`;
          })(),
        });
        controller.close();
      } catch (e) {
        console.error("stream error", e);
        send({ type: "error", message: e instanceof Error ? e.message : "Unknown error" });
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { mode, userMessage, plan, files, projectId } = await req.json();
    const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY");
    if (!OPENROUTER_API_KEY) throw new Error("OPENROUTER_API_KEY not configured");

    const authHeader = req.headers.get("Authorization");
    const [supabaseCtx, errorHistoryCtx] = await Promise.all([
      buildSupabaseContext(projectId ?? null, authHeader),
      buildErrorHistoryContext(projectId ?? null, authHeader),
    ]);
    // Append error-memory block to the supabase context — both prompts already
    // splice supabaseCtx into the system message verbatim, so this piggybacks
    // without needing to thread a new parameter through every call site.
    const fullCtx = supabaseCtx + (errorHistoryCtx || "");

    if (mode === "generate" || mode === "edit") {
      return handleGenerateStream(mode, userMessage, plan, files || [], OPENROUTER_API_KEY, fullCtx, projectId ?? null, authHeader);
    }
    return handlePlanOrChat(mode, userMessage, OPENROUTER_API_KEY, fullCtx, projectId ?? null, authHeader);
  } catch (e) {
    console.error("ai-chat error:", e);
    return jsonError(500, e instanceof Error ? e.message : "Unknown error");
  }
});
