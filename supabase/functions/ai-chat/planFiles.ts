// Step 1 of the streaming generator: ask the AI for the list of files to
// write/patch this run. Wraps:
//   • optional clarifying-question detour (fresh "create" requests only)
//   • plan_files tool call → JSON parse
//   • TARGETED FIX merging (force user-mentioned paths, cap to 3)
//   • RESUME merging (repair fallback stubs + finish files extracted from
//     the user's pasted log)
//   • dedup
//   • dependency-tier sort (entry → data → utils → components → screens)
//
// Extracted from index.ts (handleGenerateStream Step 1) so the inner stream
// stays focused on the per-file generation loop.
import { MODEL, FREEDOM_MODE } from "./config.ts";
import { callGateway } from "./gateway.ts";
import { FILE_LIST_TOOL, CLARIFY_TOOL } from "./tools.ts";
import {
  RESUME_REPAIR_BATCH_SIZE,
  isGeneratedFallbackContent,
} from "./fallback.ts";
import {
  extractMentionedPaths,
  looksLikeTargetedFix,
  looksLikeResume,
  extractResumePlannedPaths,
  orderResumeRepairPaths,
} from "./intent.ts";
import { renderSummaries } from "./summarize.ts";
import {
  detectBlueprint as detectBlueprint_real,
  listBlueprintNames as listBlueprintNames_real,
  GENERIC_BLUEPRINT as GENERIC_BLUEPRINT_real,
} from "./blueprints.ts";
import { buildDesignContext } from "./designContext.ts";
import {
  MOBILE_RULES,
  DATABASE_CORE,
  DATABASE_DEEP,
  DASHBOARD_RULES,
  needsDashboardRules,
  needsDatabaseDeep,
} from "./prompts.ts";
import { RAW_MODE } from "./config.ts";

// RAW_MODE wrappers (mirror index.ts behaviour)
const detectBlueprint = (...args: Parameters<typeof detectBlueprint_real>) =>
  RAW_MODE ? null : detectBlueprint_real(...args);
const listBlueprintNames = () => (RAW_MODE ? "" : listBlueprintNames_real());
const GENERIC_BLUEPRINT = RAW_MODE ? "" : GENERIC_BLUEPRINT_real;

export type PlannedFile = { path: string; purpose: string };

export interface PlanContext {
  /** parsed file list ready to feed the per-file loop (already sorted/deduped) */
  fileList: PlannedFile[];
  /** mode flags consumers need later */
  isResume: boolean;
  targetedFix: boolean;
  /** pre-computed groups used by stub generation + status messages */
  fallbackPaths: string[];
  resumeRepairPaths: string[];
  pendingFromLog: string[];
  realExistingPathsList: string[];
  mentionedPaths: string[];
  /** blueprint context block to splice into per-file write prompts */
  blueprintCtx: string;
  /** approved plan rendered for prompts ("" when none) */
  planCtx: string;
  /** existing files block for prompts */
  filesCtx: string;
  /** "early-exit" flag — when true, the caller should stream `done` and stop
   *  without entering the per-file loop. Either an empty plan or a clarifying
   *  question was streamed via `send`. */
  done: { kind: "empty" | "ask" | "error"; summary?: string } | null;
}

/**
 * Build the file list for this run. Streams its own status / ask_user / error
 * events via `send` so the caller only needs to check `result.done`.
 */
export async function planFileList(opts: {
  mode: string;
  userMessage: string;
  plan: any;
  files: any[];
  apiKey: string;
  supabaseCtx: string;
  send: (event: any) => void;
}): Promise<PlanContext> {
  const { mode, userMessage, plan, files, apiKey, supabaseCtx, send } = opts;

  const planCtx = plan ? `Approved plan:\n${JSON.stringify(plan, null, 2)}` : "";
  const designCtx = buildDesignContext(userMessage);
  const filesCtx =
    files && files.length > 0
      ? `Existing files (SUMMARIES — full source available on request):\n${renderSummaries(files)}`
      : "No existing files.";

  const existingPathsList = (files || []).map((ef: any) => ef.path);
  const mentionedPaths = extractMentionedPaths(userMessage, existingPathsList);
  const targetedFix =
    mode === "edit" && existingPathsList.length > 0 && looksLikeTargetedFix(userMessage, existingPathsList);

  const blueprint = FREEDOM_MODE ? null : detectBlueprint(userMessage, plan);
  const blueprintCtx = FREEDOM_MODE
    ? targetedFix
      ? "\n\n═══ TARGETED FIX HINT ═══\nInfer the existing app from the current file summaries and patch only the bug. Do NOT expand scope."
      : designCtx
    : blueprint
    ? targetedFix
      ? `\n\n═══ DOMAIN HINT: ${blueprint.name} ═══\nUse this only to understand the existing app domain. Do NOT expand scope, rebuild all screens, or create a fresh architecture.`
      : `\n\n═══ DOMAIN BLUEPRINT: ${blueprint.name} ═══\n${blueprint.description}\n═══ END BLUEPRINT ═══\n\nYou MUST follow this blueprint. Build EVERY listed screen and component. Do NOT skip any.`
    : targetedFix
    ? "\n\n═══ TARGETED FIX DOMAIN HINT ═══\nNo new blueprint is needed. Infer the existing app from the current file summaries and patch only the bug."
    : `\n\n═══ GENERIC BLUEPRINT ═══\n${GENERIC_BLUEPRINT}\n═══ END BLUEPRINT ═══`;
  const minFiles = FREEDOM_MODE ? 0 : (blueprint?.minFiles ?? 5);

  send({
    type: "status",
    message: targetedFix
      ? "🎯 Targeted fix mode — finding only the files that need a patch..."
      : blueprint
      ? `🧠 Detected: ${blueprint.name}. Planning files...`
      : "🧠 Planning files to create...",
  });

  // Resume detection + bookkeeping
  const isResume = looksLikeResume(userMessage);
  const fallbackExistingFiles = (files || []).filter((ef: any) =>
    isGeneratedFallbackContent(ef.content),
  );
  const fallbackPaths = orderResumeRepairPaths(fallbackExistingFiles.map((ef: any) => ef.path));
  const resumeRepairPaths = fallbackPaths.slice(0, RESUME_REPAIR_BATCH_SIZE);
  const realExistingPathsList = (files || [])
    .filter((ef: any) => !isGeneratedFallbackContent(ef.content))
    .map((ef: any) => ef.path);

  const realPathSet = new Set(realExistingPathsList);
  const plannedFromUserMsg = isResume
    ? extractResumePlannedPaths(userMessage, existingPathsList)
    : [];
  const pendingFromLog = plannedFromUserMsg.filter(
    (p) => !realPathSet.has(p) || fallbackPaths.includes(p),
  );

  const resumeBlock =
    isResume && existingPathsList.length > 0
      ? `\n\n═══ RESUME MODE — CRITICAL ═══\nThis is NOT a new app request. Continue the SAME existing app. Do NOT create a fresh architecture.\n\nThese REAL files already exist and MUST NOT be re-planned or rewritten:\n${
          realExistingPathsList.length > 0
            ? realExistingPathsList.map((p: string) => `  ✅ ${p}`).join("\n")
            : "  (none yet)"
        }\n\nThese files are only baseline placeholders/stubs and MUST be regenerated with real code first:\n${
          resumeRepairPaths.length > 0
            ? resumeRepairPaths.map((p: string) => `  🛟 ${p}`).join("\n")
            : "  (none)"
        }\n${
          pendingFromLog.length > 0
            ? `\nThe previous run was interrupted before finishing these planned files — finish them now (in this exact order):\n${pendingFromLog
                .map((p) => `  ⏭️ ${p}`)
                .join("\n")}\n`
            : ""
        }\nReturn ONLY placeholder/stub files listed above (max ${RESUME_REPAIR_BATCH_SIZE}) plus truly missing files needed to complete the current app. Do NOT include real existing files. If everything looks complete and no placeholders remain, return an empty list.\n═══ END RESUME MODE ═══\n`
      : "";
  const targetedBlock = targetedFix
    ? `\n\n═══ TARGETED FIX MODE — CRITICAL ═══\nThis is NOT a new app request. Do NOT create a new plan. Do NOT regenerate the whole app.\nExisting files:\n${existingPathsList
        .map((p: string) => `  - ${p}`)
        .join("\n")}\n${
        mentionedPaths.length > 0
          ? `\nUser explicitly mentioned these file(s); update ONLY these unless impossible:\n${mentionedPaths
              .map((p) => `  🎯 ${p}`)
              .join("\n")}`
          : "\nChoose the smallest set of existing files needed to fix the described bug (max 3). For bottom tab/nav clicks, usually update /src/App.tsx and the BottomTabBar/nav component only."
      }\nReturn ONLY existing file paths that need surgical patches. Never add screens/data/components in targeted fix mode.\n═══ END TARGETED FIX MODE ═══\n`
    : "";

  const dashboardBlock = needsDashboardRules(userMessage) ? `\n${DASHBOARD_RULES}\n` : "";
  const dbDeepBlock = needsDatabaseDeep({ userMessage, supabaseCtx }) ? `\n${DATABASE_DEEP}` : "";
  const listSys = `You are a senior mobile-app engineer. ${MOBILE_RULES}\n${DATABASE_CORE}${dbDeepBlock}${dashboardBlock}\n${supabaseCtx}\n${blueprintCtx}${resumeBlock}${targetedBlock}\n\nThe user wants to ${mode === "edit" ? "modify their existing mobile app" : "build a brand new mobile app"}.\n${planCtx}\n${filesCtx}\n\nReturn via the plan_files tool the FULL list of files to ${
    mode === "edit"
      ? targetedFix
        ? "patch surgically (TARGETED FIX MODE)"
        : isResume
        ? "create (ONLY missing files — see RESUME MODE above)"
        : "update"
      : "create"
  }.\n${
  isResume || targetedFix
    ? ""
    : FREEDOM_MODE
    ? "For a NEW app, decide the file structure yourself based on what fits the user's request best. Always include /src/App.tsx as the entry. Use mobile-friendly layouts. Paths must start with / and be valid."
    : `For a NEW app generate AT LEAST ${minFiles} files. Required structure:\n- /src/App.tsx (entry, holds global state like cart/currentTab, switches screens)\n- /src/components/BottomTabBar.tsx\n- /src/components/TopBar.tsx\n- /src/screens/*.tsx (one file per screen listed in the blueprint)\n- /src/components/*.tsx (each reusable component listed in the blueprint)\n- /src/data/*.ts (mock data — products/posts/messages/etc., RICH realistic dataset)\nFor EDIT: only files that need to change.\nAlways include /src/App.tsx if missing.`
} Paths must start with / and be valid.`;

  // Allow ONE clarifying question on fresh "create" requests with no existing
  // files and no inline answer suffix.
  const clarifyAllowed =
    mode === "generate" &&
    !targetedFix &&
    !isResume &&
    existingPathsList.length === 0 &&
    !/\[Answer to [^\]]+\]:/i.test(userMessage);

  const planTools = clarifyAllowed ? [FILE_LIST_TOOL, CLARIFY_TOOL] : [FILE_LIST_TOOL];
  const planToolChoice = clarifyAllowed
    ? "auto"
    : ({ type: "function", function: { name: "plan_files" } } as const);

  const listRes = await callGateway(apiKey, {
    model: MODEL,
    messages: [
      { role: "system", content: listSys },
      { role: "user", content: userMessage },
    ],
    tools: planTools,
    tool_choice: planToolChoice as any,
  });

  const empty = (): PlanContext => ({
    fileList: [],
    isResume,
    targetedFix,
    fallbackPaths,
    resumeRepairPaths,
    pendingFromLog,
    realExistingPathsList,
    mentionedPaths,
    blueprintCtx,
    planCtx,
    filesCtx,
    done: { kind: "empty" },
  });

  if (listRes.status === 429) {
    send({ type: "error", message: "Rate limit reached." });
    return { ...empty(), done: { kind: "error" } };
  }
  if (listRes.status === 402) {
    send({ type: "error", message: "AI credits exhausted." });
    return { ...empty(), done: { kind: "error" } };
  }
  if (!listRes.ok) {
    send({ type: "error", message: "AI gateway error while planning files." });
    return { ...empty(), done: { kind: "error" } };
  }

  const listData = await listRes.json();
  const listCall = listData.choices?.[0]?.message?.tool_calls?.[0];

  // Clarifying-question detour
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
        send({ type: "done", summary: `❓ Waiting for your answer: ${question}` });
        return { ...empty(), done: { kind: "ask" } };
      }
    } catch (e) {
      console.error("clarify parse error", e);
    }
    // Fall through if parsing failed — try a regular file plan.
  }

  let fileList: PlannedFile[] = [];
  try {
    fileList = JSON.parse(listCall?.function?.arguments || "{}").files || [];
  } catch (_e) { /* fall through */ }

  // ─── Folder convention enforcement ───
  // Models occasionally drop hooks into /src/data/ or use the wrong extension
  // (e.g. /src/data/index.tsx alongside /src/data/index.ts). Normalize paths
  // BEFORE any other processing so dedup can collapse the collisions.
  const normalizePath = (rawPath: string): string => {
    let p = rawPath.trim();
    if (!p.startsWith("/")) p = "/" + p;
    p = p.replace(/\/{2,}/g, "/");

    const fname = p.split("/").pop() || "";
    const base = fname.replace(/\.(tsx?|jsx?)$/, "");
    const isHookName = /^use[A-Z0-9]/.test(base);
    const isComponentName = /^[A-Z]/.test(base);
    const isContextName = /(Context|Provider)$/.test(base);

    // Route hooks → /src/hooks/  (never /src/data/, /src/utils/, /src/lib/)
    if (isHookName && /\/(data|utils|lib|helpers|services)\//i.test(p)) {
      p = `/src/hooks/${base}.ts`;
    }
    // Route React contexts → /src/context/
    if (isContextName && /\/(data|utils|lib|helpers)\//i.test(p)) {
      p = `/src/context/${base}.tsx`;
    }
    // PascalCase identifier in /src/data/ usually means a component misfiled.
    if (isComponentName && /^\/src\/data\//i.test(p) && !/(types|schema|model)/i.test(base)) {
      p = `/src/components/${base}.tsx`;
    }

    // Extension correction:
    //   • Files that contain JSX (components/screens/App) → .tsx
    //   • Hooks, data, utils, types → .ts (never .tsx)
    //   • Anything in /data/, /types/, /utils/, /lib/ → .ts
    const looksLikeJsxLocation = /\/(components|screens|pages)\//i.test(p) || /\/App$|\/App\.[jt]sx?$/.test(p);
    const looksLikeTsLocation = /\/(data|hooks|utils|lib|types|helpers|services|context)\//i.test(p);
    if (looksLikeJsxLocation && /\.(ts|js)$/.test(p) && !/\.tsx?$/.test(p.replace(/\.tsx?$/, ".tsx"))) {
      p = p.replace(/\.(ts|js)$/, ".tsx");
    }
    // Hooks/utils/data must NOT be .tsx (no JSX expected) — except contexts.
    if (
      looksLikeTsLocation &&
      /\.tsx$/.test(p) &&
      !/\/context\//i.test(p) &&
      !isContextName
    ) {
      p = p.replace(/\.tsx$/, ".ts");
    }
    return p;
  };

  fileList = fileList
    .map((f) => ({ ...f, path: normalizePath(f.path) }))
    .filter((f) => f.path && f.path !== "/");

  // ─── TARGETED FIX merging ───
  if (targetedFix) {
    const existingSet = new Set(existingPathsList);
    const mentionedSet = new Set(mentionedPaths);
    const plannedExisting = fileList.filter((f) => existingSet.has(f.path));
    const forcedMentioned = mentionedPaths
      .filter(
        (path) => existingSet.has(path) && !plannedExisting.some((f) => f.path === path),
      )
      .map((path) => ({
        path,
        purpose: `Surgically fix the user-reported issue in ${path}; do not change unrelated logic or styling.`,
      }));
    fileList = [...forcedMentioned, ...plannedExisting]
      .filter((f) => mentionedSet.size === 0 || mentionedSet.has(f.path))
      .slice(0, mentionedSet.size > 0 ? mentionedSet.size : 3);
    if (fileList.length === 0 && mentionedSet.size === 0) {
      fileList = existingPathsList
        .filter((path: string) => /\/src\/App\.tsx$|BottomTab|TabBar|Nav/i.test(path))
        .slice(0, 3)
        .map((path: string) => ({
          path,
          purpose: `Surgically fix the user-reported click/navigation issue in ${path}; do not change unrelated logic or styling.`,
        }));
    }
  }

  // ─── RESUME — repair fallback stubs ───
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

  // ─── RESUME — finish files extracted from the user's pasted log ───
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
    // Filter out only REAL files; keep placeholder/stub files so they get rewritten.
    const realSet = new Set(realExistingPathsList.filter((p) => !fallbackPaths.includes(p)));
    fileList = fileList.filter((f) => !realSet.has(f.path));
  }

  // Dedup
  const deduped = new Map<string, PlannedFile>();
  for (const f of fileList) deduped.set(f.path, f);
  fileList = Array.from(deduped.values());

  // Extension-aware dedup: if both /foo/bar.ts and /foo/bar.tsx are planned,
  // keep only one (prefer .tsx when the location implies JSX, else .ts).
  const byBase = new Map<string, PlannedFile>();
  for (const f of fileList) {
    const base = f.path.replace(/\.(tsx?|jsx?)$/, "");
    const existing = byBase.get(base);
    if (!existing) {
      byBase.set(base, f);
      continue;
    }
    const wantsTsx = /\/(components|screens|pages)\//i.test(f.path) || /\/App\.[jt]sx?$/.test(f.path);
    const winner = wantsTsx
      ? (f.path.endsWith(".tsx") ? f : existing)
      : (f.path.endsWith(".ts") && !f.path.endsWith(".tsx") ? f : existing);
    byBase.set(base, winner);
  }
  fileList = Array.from(byBase.values());

  if (fileList.length === 0) {
    send({
      type: "done",
      summary: isResume
        ? "✅ Nothing unfinished found — the existing files already look complete. If preview still crashes, send the runtime error and I'll patch that file only."
        : "AI did not return any files. Try again with a more specific app request.",
    });
    return { ...empty(), done: { kind: "empty" } };
  }

  // ─── Dependency-tier ordering ───
  // 1. App.tsx + config (entry early so partial generations boot)
  // 2. data    (mock JSON arrays — no project imports)
  // 3. types & utils (pure TS, imported by everything)
  // 4. components (reusable, imported by screens & App)
  // 5. screens   (consume components + types + data)
  const fileTier = (path: string): number => {
    const p = path.toLowerCase();
    if (p.endsWith("package.json") || p.endsWith("tsconfig.json") || p.endsWith("index.html")) return 1;
    if (p.endsWith("/app.tsx") || p.endsWith("/src/app.tsx")) return 1;
    if (p.includes("/data/") || p.endsWith("/mock.ts") || p.endsWith("/mockdata.ts")) return 2;
    if (
      p.endsWith("/types.ts") ||
      p.endsWith("/utils.ts") ||
      p.endsWith("/helpers.ts") ||
      p.endsWith("/constants.ts") ||
      p.includes("/lib/") ||
      p.includes("/utils/") ||
      p.includes("/types/")
    )
      return 3;
    if (p.includes("/components/")) return 4;
    if (p.includes("/screens/") || p.includes("/pages/")) return 5;
    return 5;
  };
  fileList.sort((a, b) => {
    const ta = fileTier(a.path);
    const tb = fileTier(b.path);
    if (ta !== tb) return ta - tb;
    return a.path.length - b.path.length;
  });

  send({
    type: "status",
    message: isResume
      ? `📋 Continuing with ${fileList.length} unfinished/missing files: ${fileList
          .map((f) => f.path.split("/").pop())
          .join(" → ")}`
      : targetedFix
      ? `📋 Will patch ${fileList.length} file${fileList.length === 1 ? "" : "s"}: ${fileList
          .map((f) => f.path.split("/").pop())
          .join(" → ")}`
      : `📋 Will create ${fileList.length} files (dependency-ordered): ${fileList
          .map((f) => f.path.split("/").pop())
          .join(" → ")}`,
  });

  return {
    fileList,
    isResume,
    targetedFix,
    fallbackPaths,
    resumeRepairPaths,
    pendingFromLog,
    realExistingPathsList,
    mentionedPaths,
    blueprintCtx,
    planCtx,
    filesCtx,
    done: null,
  };
}
