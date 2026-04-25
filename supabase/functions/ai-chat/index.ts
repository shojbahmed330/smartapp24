// Lovable AI edge function — STREAMING file-by-file mobile app generation.
// PLAN/CHAT modes return JSON. GENERATE/EDIT modes stream SSE events:
//   { type: "status", message }  — user-facing progress (always visible)
//   { type: "debug", message, path? }  — internal noise (auto-fix details, hidden by default)
//   { type: "stub", path, content }  — pre-generated baseline (Layer 2.5)
//   { type: "file", path, content }  — a finished file
//   { type: "done", summary }  — final summary
//   { type: "error", message }  — error
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { detectBlueprint as detectBlueprint_real, listBlueprintNames as listBlueprintNames_real, GENERIC_BLUEPRINT as GENERIC_BLUEPRINT_real } from "./blueprints.ts";
import { validateCode as validateCode_real, validateImports as validateImports_real, type ValidationError } from "./validator.ts";
import { autoFix as autoFix_real } from "./autofix.ts";
import { preflightStructural } from "./structural.ts";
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
  validatePropContracts as validatePropContracts_real,
  renderPropContractIssuesForPrompt,
  pickPropFixTarget,
} from "./propContract.ts";
import {
  analyzeSemanticRisks,
  semanticAutoFix,
  renderSemanticIssuesForPrompt,
} from "./semanticGuard.ts";
import { buildDesignContext } from "./designContext.ts";
import { detectDomainHybrid } from "./domainClassifier.ts";
import { extractDesignTokensCached, renderDesignTokensForPrompt } from "./designTokens.ts";
import {
  RAW_MODE,
  ENABLE_CLAUDE_LAYER_2,
  FREEDOM_MODE,
  GATEWAY,
  MODEL,
  CHAT_MODEL,
  REPAIR_MODEL,
  FALLBACK_MODELS,
  CODE_TEMPERATURE,
  PROSE_TEMPERATURE,
  nextModel,
  isCascadeError,
} from "./config.ts";
import { corsHeaders, callGateway, sha1, jsonError } from "./gateway.ts";
import { FILE_LIST_TOOL, FILE_LIST_AND_CONTRACT_TOOL, CLARIFY_TOOL, PLAN_TOOL } from "./tools.ts";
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
  looksLikeTrivialEdit,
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
const validateImports = (...args: Parameters<typeof validateImports_real>): ValidationError | null =>
  RAW_MODE ? null : validateImports_real(...args);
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
const validatePropContracts = (...args: Parameters<typeof validatePropContracts_real>) =>
  RAW_MODE ? [] : validatePropContracts_real(...args);

// (System prompt strings + per-mode prompt builders moved to ./prompts.ts.
//  Per-request Supabase context + SQL auto-run helpers moved to ./supabaseContext.ts.
//  Pre-flight schema check moved to ./preflightSql.ts.
//  File-list planner (Step 1) moved to ./planFiles.ts.
//  AI generation primitives (writeFullFile/fixWithPatch/writeDiffPatch) moved to ./generators.ts.
//  Tool schemas, gateway/cache, patch helpers, fallback, and intent helpers
//  live in ./tools.ts, ./gateway.ts, ./patches.ts, ./fallback.ts, ./intent.ts.)
import {
  MOBILE_RULES,
  DATABASE_RULES,
  DATABASE_CORE,
  DATABASE_DEEP,
  DASHBOARD_RULES,
  needsDashboardRules,
  needsDatabaseDeep,
  buildChatSystemPrompt,
  buildPlanSystemPrompt,
} from "./prompts.ts";
import {
  buildSupabaseContext,
  buildErrorHistoryContext,
  extractSqlBlocks,
  autoRunSqlBlocks,
} from "./supabaseContext.ts";
import { runPreflightSql } from "./preflightSql.ts";
import {
  loadProjectMemory,
  renderMemoryForPrompt,
  extractAndSaveLessons,
} from "./projectMemory.ts";
import { planFileList } from "./planFiles.ts";
import { runDiscovery, shouldRunDiscovery } from "./discovery.ts";
import {
  buildReferenceBlockFactory,
  writeFullFile as writeFullFile_real,
  fixWithPatch as fixWithPatch_real,
  writeDiffPatch as writeDiffPatch_real,
  type GeneratorDeps,
} from "./generators.ts";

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

  const sys = mode === "plan"
    ? buildPlanSystemPrompt({ dashboardBlock })
    : buildChatSystemPrompt({ supabaseCtx, dashboardBlock });

  // Chat mode → cheap Gemini Flash via OpenRouter. Plan mode → main MODEL (Claude).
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
      // Each event gets a monotonically increasing `seq` so the client can
      // detect drops or out-of-order delivery and reorder its buffer.
      let __seq = 0;
      // (stability) Track whether the controller has been closed so we never
      // double-close (which throws "Controller is already closed") and never
      // enqueue into a dead stream after the client disconnects. This prevents
      // the cascading "stream controller error" reports in the logs.
      let __closed = false;
      const send = (event: any) => {
        if (__closed) return;
        try {
          controller.enqueue(enc.encode(`data: ${JSON.stringify({ ...event, seq: __seq++ })}\n\n`));
        } catch (_e) {
          // Client likely went away — mark closed so we stop trying.
          __closed = true;
        }
      };
      const safeClose = () => {
        if (__closed) return;
        __closed = true;
        try { controller.close(); } catch (_e) { /* already closed */ }
      };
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
      // Hybrid domain detect: regex first, LLM fallback for ambiguous queries
      // ("food delivery for doctors" → LLM picks food_delivery as primary UX).
      const domainPick = await detectDomainHybrid(userMessage, apiKey, projectId);
      const designCtx = buildDesignContext(userMessage);
      // Pull project's existing CSS tokens (index.css :root vars) so AI uses
      // semantic classes (bg-primary) instead of hardcoded colors.
      const tokenSet = await extractDesignTokensCached(files || [], projectId);
      const tokensCtx = renderDesignTokensForPrompt(tokenSet);
      const designCtxFull = tokensCtx ? `${tokensCtx}\n\n${designCtx}` : designCtx;
      // (r) File summaries instead of full content. Dumping every file's full source
      // into context blew the window and confused the model. Summaries (exports,
      // prop signatures, mock-data shape) keep cross-file API knowledge while
      // leaving room for the file we actually want to write.
      // Mutable so the agentic discovery step (below, inside the try block)
      // can replace summaries with FULL contents for files the AI explored.
      let filesCtx =
        files && files.length > 0
          ? `Existing files (SUMMARIES — full source available on request):\n${renderSummaries(files)}`
          : "No existing files.";

      try {
        const existingPathsList = (files || []).map((ef: any) => ef.path);
        const mentionedPaths = extractMentionedPaths(userMessage, existingPathsList);
        const targetedFix = mode === "edit" && existingPathsList.length > 0 && looksLikeTargetedFix(userMessage);
        // ─── TRIVIAL EDIT fast-path ───
        // For surface-only tweaks (color/text/padding) we skip discovery,
        // domain blueprint, smoke test, API/prop contract validators, semantic
        // Claude-fix, and background memory extraction. Keeps only the bare
        // minimum: autoFix → localSyntaxFix → syntax/import validation.
        const trivialEdit = targetedFix && looksLikeTrivialEdit(userMessage);
        if (trivialEdit) {
          send({
            type: "status",
            message: `⚡ Trivial edit detected — using fast-path (skip discovery, smoke test, contract validators) to save credits.`,
          });
        }

        // ─── Agentic DISCOVERY (NEW) ───
        // Before planning files, give the AI tool access (read_file / list_files /
        // search_files) so it can inspect REAL contents of files relevant to the
        // user's request — not just the auto-generated summaries. This fixes the
        // long-standing "implement X page" problem where the planner had to guess
        // from a summary whether X already existed and what shape it had.
        // Skipped for fresh creates and resume runs (they don't need it).
        const discoveryIsResume = looksLikeResume(userMessage);
        if (!trivialEdit && shouldRunDiscovery({
          mode,
          userMessage,
          existingPaths: existingPathsList,
          isResume: discoveryIsResume,
        })) {
          try {
            const discovery = await runDiscovery({
              userMessage,
              files: (files || []).map((f: any) => ({ path: f.path, content: f.content || "" })),
              existingPaths: existingPathsList,
              apiKey,
              send,
            });
            if (discovery.readPaths.size > 0) {
              // Rebuild filesCtx: FULL contents for explored files, summaries
              // for the rest. This is the whole point of discovery.
              const explored = (files || []).filter((f: any) => discovery.readPaths.has(f.path));
              const others = (files || []).filter((f: any) => !discovery.readPaths.has(f.path));
              const fullBlock = explored
                .map((f: any) => `--- ${f.path} ---\n${(f.content || "").slice(0, 15000)}`)
                .join("\n\n");
              const summaryBlock = others.length > 0
                ? `\n\nOther existing files (summaries only):\n${renderSummaries(others)}`
                : "";
              filesCtx = `Existing files — relevant ones shown in FULL (you explored these in discovery), the rest summarised:\n\n${fullBlock}${summaryBlock}`;
            }
          } catch (e) {
            console.error("[discovery] failed; falling back to summaries", e);
          }
        }

        // FREEDOM_MODE: skip blueprint detection + generic skeleton + minFiles enforcement.
        // Re-enable by flipping FREEDOM_MODE to false at top of this file.
        const blueprint = FREEDOM_MODE ? null : detectBlueprint(userMessage, plan);
        const blueprintCtx = FREEDOM_MODE
          ? (targetedFix
              ? "\n\n═══ TARGETED FIX HINT ═══\nInfer the existing app from the current file summaries and patch only the bug. Do NOT expand scope."
              : designCtxFull)
          : (blueprint
              ? targetedFix
                ? `\n\n═══ DOMAIN HINT: ${blueprint.name} ═══\nUse this only to understand the existing app domain. Do NOT expand scope, rebuild all screens, or create a fresh architecture.`
                : `\n\n═══ DOMAIN BLUEPRINT: ${blueprint.name} ═══\n${blueprint.description}\n═══ END BLUEPRINT ═══\n\nYou MUST follow this blueprint. Build EVERY listed screen and component. Do NOT skip any.`
              : targetedFix
                ? "\n\n═══ TARGETED FIX DOMAIN HINT ═══\nNo new blueprint is needed. Infer the existing app from the current file summaries and patch only the bug."
                : `\n\n═══ GENERIC BLUEPRINT ═══\n${GENERIC_BLUEPRINT}\n═══ END BLUEPRINT ═══`);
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
        const dbDeepBlock = needsDatabaseDeep({ userMessage, supabaseCtx }) ? `\n${DATABASE_DEEP}` : "";
        const listSys = `You are a senior mobile-app engineer. ${MOBILE_RULES}\n${DATABASE_CORE}${dbDeepBlock}${dashboardBlock}\n${supabaseCtx}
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

        // (cost) Use the combined plan_files+contract tool for fresh "generate"
        // runs so we save one full LLM round-trip vs. calling plan_files and
        // define_data_contract separately. Combined tool requires no clarify
        // detour (clarify only fires before any planning anyway).
        const useCombined =
          !FREEDOM_MODE &&
          mode === "generate" &&
          !targetedFix &&
          !isResume &&
          existingPathsList.length === 0;

        const primaryPlanTool = useCombined ? FILE_LIST_AND_CONTRACT_TOOL : FILE_LIST_TOOL;
        const primaryToolName = useCombined ? "plan_files_and_contract" : "plan_files";

        const planTools = clarifyAllowed
          ? [primaryPlanTool, CLARIFY_TOOL]
          : [primaryPlanTool];
        const planToolChoice = clarifyAllowed
          ? "auto"
          : { type: "function", function: { name: primaryToolName } };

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
          safeClose();
          return;
        }
        if (listRes.status === 402) {
          send({ type: "error", message: "AI credits exhausted." });
          safeClose();
          return;
        }
        if (!listRes.ok) {
          send({ type: "error", message: "AI gateway error while planning files." });
          safeClose();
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
              safeClose();
              return;
            }
          } catch (e) {
            console.error("clarify parse error", e);
          }
          // Fall through if parsing failed — try a regular file plan.
        }

        let fileList: { path: string; purpose: string }[] = [];
        // Pre-parsed contract from the combined tool (if used). This is later
        // promoted into `dataContract` so the legacy contract call can be skipped.
        let combinedContractRaw: any = null;
        try {
          const parsedArgs = JSON.parse(listCall?.function?.arguments || "{}");
          fileList = parsedArgs.files || [];
          if (useCombined && parsedArgs.contract) combinedContractRaw = parsedArgs.contract;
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
          safeClose();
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
          // Helper: normalise a raw contract args object into a DataContract.
          const normaliseContract = (args: any): DataContract | null => {
            if (!args || !Array.isArray(args.keys) || args.keys.length === 0) return null;
            return {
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
          };

          // (cost) If the combined plan tool already produced a contract, use it
          // directly — saves one full LLM call.
          if (combinedContractRaw) {
            dataContract = normaliseContract(combinedContractRaw);
            if (dataContract) {
              const keyNames = dataContract.keys.map((k) => k.name).join(", ");
              send({
                type: "status",
                message: `📐 Contract (merged): ${dataContract.exportType} export with keys { ${keyNames} }`,
              });
            }
          }

          if (!dataContract) {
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
                    dataContract = normaliseContract(args);
                    if (dataContract) {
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

        // (resume-checkpoint) Persist progress to project_plans after every file
        // so an interrupted run can resume from exactly where it left off
        // instead of re-planning from scratch. Best-effort — never throws.
        const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const allPlannedPaths = fileList.map((f) => f.path);
        const completedPathsCheckpoint: string[] = [];
        const saveCheckpoint = async (justCompleted: string | null, status: "running" | "done" | "error" = "running") => {
          if (!projectId) return;
          try {
            const supaUrl = Deno.env.get("SUPABASE_URL");
            const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
            if (!supaUrl || !serviceKey) return;
            if (justCompleted && !completedPathsCheckpoint.includes(justCompleted)) {
              completedPathsCheckpoint.push(justCompleted);
            }
            const pending = allPlannedPaths.filter((p) => !completedPathsCheckpoint.includes(p));
            await fetch(`${supaUrl}/rest/v1/project_plans?project_id=eq.${projectId}`, {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                "apikey": serviceKey,
                "Authorization": `Bearer ${serviceKey}`,
                "Prefer": "return=minimal",
              },
              body: JSON.stringify({
                run_id: runId,
                run_status: status,
                pending_paths: pending,
                completed_paths: completedPathsCheckpoint,
                last_completed_path: justCompleted,
                last_checkpoint_at: new Date().toISOString(),
              }),
            }).catch(() => {});
          } catch (_e) { /* best-effort */ }
        };
        // Mark run as started.
        saveCheckpoint(null, "running").catch(() => {});

        // Generator helpers (buildReferenceBlock / writeFullFile / fixWithPatch /
        // writeDiffPatch) live in ./generators.ts. We close over the per-stream
        // context here via `genDeps` so the module functions can be called as
        // simple, narrow primitives from inside the per-file loop.
        const genDeps: GeneratorDeps = {
          apiKey,
          userMessage,
          supabaseCtx,
          blueprintCtx,
          planCtx,
          filesCtx,
          fileList,
          writtenFiles,
          files: files || [],
          dataContract,
        };
        const buildReferenceBlock = buildReferenceBlockFactory(genDeps);
        const writeFullFile = (
          f: { path: string; purpose: string },
          extraGuidance = "",
          model: string = MODEL,
          stateSnapshot: string = "",
        ) => writeFullFile_real(genDeps, buildReferenceBlock, f, extraGuidance, model, stateSnapshot);
        const fixWithPatch = (
          path: string,
          brokenContent: string,
          err: ValidationError,
          previousAttempts: string[] = [],
          model: string = REPAIR_MODEL,
          extraGuidance: string = "",
        ) => fixWithPatch_real(genDeps, path, brokenContent, err, previousAttempts, model, extraGuidance);
        const writeDiffPatch = (path: string, existing: string, purpose: string) =>
          writeDiffPatch_real(genDeps, path, existing, purpose);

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
                safeClose();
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
            // STALL-aware retry: if the primary model hangs, immediately retry
            // once with the fallback model instead of skipping the file. This
            // recovers gracefully from transient OpenRouter latency spikes.
            const tryWriteOnce = async (modelToUse: string) =>
              await writeFullFile(f, "", modelToUse, stateSnapshot);
            try {
              send({ type: "status", message: `📝 Writing ${f.path} (${i + 1}/${fileList.length})...` });
              content = await tryWriteOnce(MODEL);
            } catch (e: any) {
              if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                safeClose();
                return;
              }
              if (e.message === "STALL") {
                const nm = nextModel(MODEL);
                if (nm) {
                  send({ type: "status", message: `⏱️ ${MODEL.split("/").pop()} stalled — retrying ${f.path.split("/").pop()} with ${nm.split("/").pop()}.` });
                  try {
                    content = await tryWriteOnce(nm);
                  } catch (e2: any) {
                    send({ type: "status", message: `⚠️ Skipped ${f.path.split("/").pop()} (stalled twice) — ask me to retry it.` });
                    continue;
                  }
                } else {
                  send({ type: "status", message: `⚠️ Skipped ${f.path.split("/").pop()} (stalled, no fallback) — ask me to retry it.` });
                  continue;
                }
              } else {
                send({ type: "status", message: `⚠️ Skipped ${f.path.split("/").pop()} (gateway error) — ask me to retry it.` });
                continue;
              }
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
            // Internal noise — keep available for "Show details" but hidden by default.
            send({
              type: "debug",
              path: f.path,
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
              type: "debug",
              path: f.path,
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
              type: "debug",
              path: f.path,
              message: `🛡️ Semantic fix ${f.path.split("/").pop()}: ${semFix.fixes.slice(0, 3).join("; ")}${semFix.fixes.length > 3 ? ` (+${semFix.fixes.length - 3} more)` : ""}.`,
            });
          }

          const semIssues = analyzeSemanticRisks(f.path, content);
          const semErrors = semIssues.filter((i) => i.severity === "error");

          if (semErrors.length > 0 && !trivialEdit) {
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
          if (dataContract && f.path === dataContract.filePath && !trivialEdit) {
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
                  safeClose();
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
                  safeClose();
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

          // Validation: Babel parse + import resolution + named-export check.
          // The named-export check needs siblings' source so it can verify
          // `import { Foo } from './bar'` actually finds `Foo` in `bar`.
          const buildContentMap = (currentDraft: string): Map<string, string> => {
            const m = new Map<string, string>();
            for (const ef of files || []) m.set(ef.path, ef.content);
            for (const wf of writtenFiles) m.set(wf.path, wf.content);
            m.set(f.path, currentDraft);
            return m;
          };
          const runValidation = (c: string): ValidationError | null => {
            const syn = validateCode(f.path, c);
            if (syn) return syn;
            return validateImports(f.path, c, allPathsArr(), buildContentMap(c));
          };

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
          // (perf v2) Even tighter budget — 3 patches + 3 rewrites was still
          // burning ~2 minutes on stuck files. New policy:
          //   - 3 patch attempts MAX (already low)
          //   - After 3 patch fails OR 5 total attempts → force full rewrite
          //   - After 1 patch fail with no progress → swap to fallback model
          //     (gpt-4.1-mini) immediately instead of waiting for chain end
          // This gets us to recovery in <30s instead of 60s+.
          const MAX_PATCH = 3;
          const MAX_REWRITE = 3;
          const FAST_FALLBACK_AFTER_PATCH = 1; // swap model after 1 failed patch
          // Set-based line failure tracking. Tracks every line Babel has
          // already complained about — if a NEW error lands on a line we've
          // seen before (even after intermediate fixes on other lines), the
          // model is shuffling between the same broken spots ([75,78] →
          // [78,75]) instead of making progress. Escalate to a full rewrite.
          const seenErrLines = new Set<number>();
          let lastErrLine: number | null = null;
          let stuckOnSameLineCount = 0;
          let shuffleCount = 0;
          let errorIndex = 0;

          while (err && (patchAttempts < MAX_PATCH || rewriteAttempts < MAX_REWRITE)) {
            const currentErrLine = err.line ?? null;
            // Same line as previous iteration → strict "no progress".
            if (currentErrLine !== null && currentErrLine === lastErrLine) {
              stuckOnSameLineCount++;
            } else {
              stuckOnSameLineCount = 0;
              errorIndex++;
              // Different line, but one we've ALREADY seen earlier → shuffle.
              if (currentErrLine !== null && seenErrLines.has(currentErrLine)) {
                shuffleCount++;
              }
            }
            if (currentErrLine !== null) seenErrLines.add(currentErrLine);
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
                    message: `🛠️ Local fix recovered ${f.path.split("/").pop()} — no AI call needed.`,
                  });
                  err = null;
                  break;
                }
                if ((errAfterLocal.line ?? 0) > (err.line ?? 0)) {
                  err = errAfterLocal;
                }
              }
            }

            // ── Pre-Babel structural scan ────────────────────────────────
            // Runs in <5ms, no AI call. Detects unbalanced brackets/JSX,
            // unterminated strings/templates, and missing semicolons in one
            // pass — so the AI sees ALL structural problems up front instead
            // of fixing them one Babel-error at a time. Cascade results
            // short-circuit straight to a full rewrite.
            const preflight = preflightStructural(f.path, content);

            // (cascade) Skip targeted patches when the error looks like a cascade
            // (unclosed JSX, unbalanced braces, error near EOF). Patching a
            // symptom won't fix the root cause — go straight to full rewrite.
            const cascade = preflight.isCascade || isCascadeError(err, content);
            if (cascade && patchAttempts === 0) {
              send({
                type: "status",
                message: `⚡ Cascade detected in ${f.path.split("/").pop()} — full rewrite (model: ${currentModel.split("/").pop()}).`,
              });
              patchAttempts = MAX_PATCH; // force-skip patch path
            }

            // Same-line stuck OR shuffle pattern (2+ revisits to old lines)
            // → escalate to full rewrite. Both signals mean patches aren't
            // converging.
            if (
              (stuckOnSameLineCount >= 1 || shuffleCount >= 2) &&
              patchAttempts < MAX_PATCH
            ) {
              const reason =
                shuffleCount >= 2
                  ? `Shuffling between lines [${[...seenErrLines].slice(-4).join(", ")}]`
                  : `Stuck on line ${currentErrLine ?? "?"}`;
              send({
                type: "status",
                message: `⚠️ ${reason} of ${f.path.split("/").pop()} — escalating to full rewrite.`,
              });
              patchAttempts = MAX_PATCH; // force-skip patch path → go to rewrite
              stuckOnSameLineCount = 0;
              shuffleCount = 0;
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
              const patched = await fixWithPatch(
                f.path,
                content,
                err,
                previousPatchAttempts,
                currentModel,
                preflight.hint, // ← inject ALL structural issues into prompt
              );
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

            // Fast fallback: after FAST_FALLBACK_AFTER_PATCH failed patches,
            // proactively swap to a cheaper/faster model BEFORE the rewrite,
            // even if patches "produced changes" but didn't fix the error.
            if (
              patchAttempts >= FAST_FALLBACK_AFTER_PATCH &&
              currentModel === MODEL
            ) {
              const nm = nextModel(currentModel);
              if (nm && nm !== currentModel) {
                send({
                  type: "status",
                  message: `⚡ Fast fallback after ${patchAttempts} attempt(s) → ${nm.split("/").pop()}.`,
                });
                currentModel = nm;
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
                const rewritePreflight = preflightStructural(f.path, content);
                const structuralBlock = rewritePreflight.hint
                  ? `\n\n${rewritePreflight.hint}`
                  : "";
                const guidance = isImport
                  ? `\nPREVIOUS ATTEMPT FAILED IMPORT RESOLUTION:\n  ${err.message}\n  at line ${err.line}\n\nFIX RULES:\n- Only import from these packages: react, react-dom, lucide-react, framer-motion.\n- Local imports MUST point at one of these existing/planned project files (use relative paths like './foo' or '../bar/baz'):\n${allPathsArr().map((p) => `  - ${p}`).join("\n")}\n- Do NOT invent file paths. If you need a helper, inline it in this file.`
                  : `\nPREVIOUS ATTEMPT FAILED with this Babel parse error — DO NOT repeat it:\n  ${err.message}\n  at line ${err.line}, column ${err.column}\nWrite a fresh, simpler implementation that compiles cleanly.${structuralBlock}`;
                const fresh = await writeFullFile(f, guidance, currentModel, stateSnapshot);
                if (fresh) {
                  content = fresh;
                  err = runValidation(content);
                  continue;
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  safeClose();
                  return;
                }
                if (e.message === "STALL") {
                  // Model hung mid-rewrite. Save checkpoint, swap to fallback
                  // model immediately, and let the loop try again. This avoids
                  // burning the rest of the function's time budget waiting for
                  // a response that may never arrive.
                  const nm = nextModel(currentModel);
                  send({
                    type: "status",
                    message: nm
                      ? `⏱️ ${currentModel.split("/").pop()} stalled on ${f.path.split("/").pop()} — switching to ${nm.split("/").pop()}.`
                      : `⏱️ Model stalled on ${f.path.split("/").pop()} — no faster fallback available, skipping file.`,
                  });
                  if (nm) currentModel = nm;
                  // Fall through — outer while loop will try again with the
                  // new model (or break if no more rewrite attempts).
                  continue;
                }
              }
            }
            break;
          }

          // ═══ LAYER 2: Claude (via OpenRouter) deep review fallback ═══
          // Layer 1 (validator + autofix + localfix + patch + rewrite) couldn't fix it.
          // Last resort: send broken file + error to Claude 3.5 Sonnet for a semantic rewrite.
          if (err && ENABLE_CLAUDE_LAYER_2 && !trivialEdit) {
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
          if (!FREEDOM_MODE && !usedFallback && !trivialEdit) {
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
                  safeClose();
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
          // (resume-checkpoint) Persist progress so a crash mid-loop can resume.
          saveCheckpoint(f.path, "running").catch(() => {});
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
                  safeClose();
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
                  safeClose();
                  return;
                }
                send({ type: "status", message: `🔗 API contract auto-fix failed (${e.message ?? "unknown"}) — proceeding.` });
              }
            }
          }
        }
        // ═══ END API CONTRACT VALIDATOR ═══

        // ═══ PROP CONTRACT VALIDATOR ═══
        // Catches the silent-crash bug where component A passes <Card user={u} /> with
        // { name } but Card destructures `user.fullName` → runtime error at render.
        // Cross-file AST scan: extract each exported component's prop type, compare
        // against every JSX usage. Missing required props OR unknown prop names are
        // flagged. ONE targeted rewrite of the worst-offending caller per pass.
        if (!FREEDOM_MODE && mode === "generate" && writtenFiles.length >= 2) {
          const filesForProp = writtenFiles.map((w: any) => ({ path: w.path, content: w.content }));
          let propIssues = validatePropContracts(filesForProp);
          let propErrs = propIssues.filter((i) => i.severity === "error");

          if (propErrs.length === 0) {
            send({ type: "status", message: `🧩 Prop contract check passed — all components receive the props they declare.` });
          } else {
            const target = pickPropFixTarget(propIssues);
            send({
              type: "status",
              message: `🧩 Prop contract MISMATCH (${propErrs.length} error${propErrs.length === 1 ? "" : "s"}) — components may crash at render. Auto-fixing ${target?.split("/").pop() ?? "caller file"}...`,
            });

            if (target) {
              const targetIdx = writtenFiles.findIndex((w) => w.path === target);
              const purposeFromPlan = (fileList as any[]).find((x) => x.path === target)?.purpose ?? "Component caller";
              const targetIssues = propIssues.filter((i) => i.file === target);

              try {
                const guidance = `\nPROP CONTRACT MISMATCH DETECTED — your previous version passes wrong props to imported components, OR omits required props. This causes runtime crashes (cannot read property 'X' of undefined) when the child destructures the missing field.\n\n${renderPropContractIssuesForPrompt(targetIssues)}\n\nFIX RULES:\n- For every flagged usage, OPEN the imported component's file in your mind and check its EXACT prop list and field names. Match them precisely.\n- Provide ALL required props. Use the EXACT field names the child expects (e.g. if Card expects \`user.fullName\`, do NOT pass \`user.name\`).\n- Remove typo'd / extra props that the child doesn't accept.\n- Do NOT change the child component's prop type — fix the CALLER to match.\n- Return the COMPLETE fixed file. Keep all UI/styling intact.`;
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
                    const filesForProp2 = writtenFiles.map((w: any) => ({ path: w.path, content: w.content }));
                    propIssues = validatePropContracts(filesForProp2);
                    propErrs = propIssues.filter((i) => i.severity === "error");
                    if (propErrs.length === 0) {
                      send({ type: "status", message: `🧩 Prop contract now matches ✓` });
                    } else {
                      send({
                        type: "status",
                        message: `🧩 Prop contract still has ${propErrs.length} mismatch${propErrs.length === 1 ? "" : "es"} — first: ${propErrs[0].message}`,
                      });
                    }
                  } else {
                    send({
                      type: "status",
                      message: `🧩 Prop contract auto-fix produced syntax error — keeping previous version.`,
                    });
                  }
                }
              } catch (e: any) {
                if (e.message === "RATE_LIMIT" || e.message === "CREDITS") {
                  send({ type: "error", message: e.message === "RATE_LIMIT" ? "Rate limit reached." : "Credits exhausted." });
                  safeClose();
                  return;
                }
                send({ type: "status", message: `🧩 Prop contract auto-fix failed (${e.message ?? "unknown"}) — proceeding.` });
              }
            }
          }
        }
        // ═══ END PROP CONTRACT VALIDATOR ═══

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
        // (resume-checkpoint) Mark run as fully completed.
        saveCheckpoint(null, "done").catch(() => {});
        safeClose();
      } catch (e) {
        console.error("stream error", e);
        send({ type: "error", message: e instanceof Error ? e.message : "Unknown error" });
        // Note: cannot mark run as errored here — saveCheckpoint is scoped
        // inside the try block. The stale "running" status will be replaced on
        // the next run via the checkpoint upsert.
        safeClose();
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
    const [supabaseCtx, errorHistoryCtx, memoryEntries] = await Promise.all([
      buildSupabaseContext(projectId ?? null, authHeader),
      buildErrorHistoryContext(projectId ?? null, authHeader),
      loadProjectMemory(projectId ?? null, authHeader),
    ]);
    // Append error-memory + project-memory blocks to the supabase context — both
    // prompts already splice supabaseCtx into the system message verbatim, so this
    // piggybacks without needing to thread new parameters through every call site.
    const memoryBlock = renderMemoryForPrompt(memoryEntries);
    const fullCtx = supabaseCtx + (errorHistoryCtx || "") + memoryBlock;

    // Fire-and-forget memory extraction. Runs in background after response
    // starts streaming; never blocks the user.
    // Skip memory extraction entirely for trivial surface-only edits — they
    // never carry user preferences worth persisting and the LLM call wastes credits.
    if (projectId && mode !== "chat" && !(mode === "edit" && looksLikeTrivialEdit(userMessage))) {
      // EdgeRuntime.waitUntil keeps the worker alive past response close.
      const bg = extractAndSaveLessons(projectId, userMessage, authHeader, OPENROUTER_API_KEY);
      // @ts-ignore - EdgeRuntime is provided by Supabase Functions
      if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) {
        // @ts-ignore
        EdgeRuntime.waitUntil(bg);
      } else {
        bg.catch(() => {});
      }
    }

    if (mode === "generate" || mode === "edit") {
      return handleGenerateStream(mode, userMessage, plan, files || [], OPENROUTER_API_KEY, fullCtx, projectId ?? null, authHeader);
    }
    return handlePlanOrChat(mode, userMessage, OPENROUTER_API_KEY, fullCtx, projectId ?? null, authHeader);
  } catch (e) {
    console.error("ai-chat error:", e);
    return jsonError(500, e instanceof Error ? e.message : "Unknown error");
  }
});
