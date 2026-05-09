# Refactor: agent edge function modularization

## Why

`supabase/functions/agent/index.ts` is **2172 lines** — way over the 250-line rule. The bulk is:

- `buildTools(...)` at lines 158–1680 (~1500 lines!) — one giant function that returns ~25 AI-SDK tool definitions, most of which embed long template strings for scaffolding files (vitest config, auth pages, edge function templates, etc.).
- The actual HTTP entrypoint (`Deno.serve`) is only ~500 lines at the bottom and that's where the real agent loop lives.

Same pattern for several other big files (see "Other oversized files" below).

## Files >250 lines (top offenders)

```text
2395  src/integrations/supabase/types.ts          ← auto-generated, leave alone
2172  supabase/functions/agent/index.ts           ← THIS REFACTOR
1463  src/components/ai-elements/prompt-input.tsx ← shadcn upstream, low priority
1015  src/hooks/useBuilderAgent.ts                ← legacy/deprecated path, can delete later
 976  src/components/builder/PreviewPanel.tsx     ← legacy builder
 931  src/components/builder/AgentTimeline.tsx    ← legacy builder
 828  src/components/builder/ChatInput.tsx        ← legacy builder
 646  src/components/builder/ChatPanel.tsx        ← legacy builder
 637  src/components/ui/sidebar.tsx               ← shadcn upstream
 567  src/components/ai-elements/code-block.tsx   ← shadcn upstream
 521  src/components/admin/OrdersManager.tsx
 519  supabase/functions/_shared/systemPrompt.ts  ← single big prompt string, OK
 513  src/hooks/useBuilderHeal.ts                 ← legacy
 499  src/lib/aiAgent.ts                          ← legacy
 496  src/components/builder/SupabaseCloudPanel.tsx
 495  src/pages/Profile.tsx
 485  src/components/admin/AnalyticsDashboard.tsx
 481  src/pages/Dashboard.tsx
 451  src/components/admin/UserManagement.tsx
 445  src/components/builder/BuildAPKDialog.tsx
```

Note: many `src/components/builder/*` files are **legacy** (replaced by `src/components/agent/*` + `BuilderV2.tsx`). Per the project memory, the old builder/heal/plan-chat path is deprecated. Those are candidates for **deletion**, not refactor — flagged for a separate cleanup pass.

This plan only tackles `agent/index.ts`.

## New file layout

```text
supabase/functions/agent/
├── index.ts                    (~150 lines) — Deno.serve entry + auth + routing
├── runAgent.ts                 (~180 lines) — agent loop: model pick, streamText, persist
├── persistMessages.ts          (~80 lines)  — user/assistant chat_messages upsert helpers
├── credits.ts                  (~60 lines)  — consume_run_credits + cost estimation
├── sandbox.ts                  (~120 lines) — ensureRunning + getOrCreateSandbox (moved from top)
├── diff.ts                     (~30 lines)  — capDiffText + diffStats
└── tools/
    ├── index.ts                (~80 lines)  — buildTools() composes all tools, returns map
    ├── fs.ts                   (~120 lines) — list_dir, read_file, write_file, edit_file, multi_edit, delete_file, copy_file, move_file, make_dir
    ├── shell.ts                (~80 lines)  — run_command, install_dep, uninstall_dep, npm_script, read_package_json
    ├── search.ts               (~60 lines)  — search_code, glob_files
    ├── dev.ts                  (~80 lines)  — start_dev_server, stop_dev_server, get_preview_url, read_dev_log
    ├── quality.ts              (~120 lines) — typecheck, lint, format, build_app, heal, verify_routes
    ├── tests.ts                (~150 lines) — run_tests + generate_tests (with the vitest-config template)
    ├── web.ts                  (~50 lines)  — web_search, web_fetch
    ├── images.ts               (~40 lines)  — generate_image
    ├── supabase.ts             (~140 lines) — supabase_sql, supabase_create_table, supabase_add_policy, supabase_setup_auth
    ├── scaffold.ts             (~180 lines) — scaffold_auth_pages, scaffold_edge_function (the big template strings)
    ├── memory.ts               (~50 lines)  — recall, remember, record_lesson
    ├── plan.ts                 (~60 lines)  — get_plan, propose_plan, approve_plan
    ├── deps.ts                 (~50 lines)  — dep_graph_impact
    ├── github.ts               (~60 lines)  — github_status, github_init_repo, github_push
    ├── browser.ts              (~80 lines)  — read_console_logs, read_network, screenshot_preview, screenshot_diff, e2e_smoke_test
    └── meta.ts                 (~40 lines)  — think (and any other reflection tools)
```

Total: same logic, but every file ≤180 lines.

## Approach

1. **Don't touch `Deno.serve` behavior or tool I/O contracts** — rename only, no logic change. The currently-deployed agent must keep working.
2. **Split `buildTools` first** into `tools/*.ts`, each exporting a `makeXxxTools(sandbox, ctx, cwd)` function that returns a partial tool map. `tools/index.ts` merges them.
3. **Move helpers**: `ensureRunning`, `getOrCreateSandbox`, `capDiffText`, `diffStats` to `sandbox.ts` / `diff.ts`.
4. **Extract the agent loop** from inside `Deno.serve` into `runAgent.ts` — takes `{ projectId, userId, messages, model, token }`, returns the streamed `Response`.
5. **Extract persistence + credits** into `persistMessages.ts` and `credits.ts`.
6. **`index.ts` shrinks** to: CORS + JWT validation + body parse + `runAgent(...)` call.
7. After each step run `supabase--deploy_edge_functions` + a smoke test (`curl_edge_functions` with a tiny "hi" prompt) to confirm nothing regressed.

## Out of scope (separate follow-up tasks)

- Deleting legacy `src/components/builder/*` and `src/hooks/useBuilder*` files (memory says these are deprecated).
- Refactoring admin pages (`OrdersManager`, `UserManagement`, etc.) — each into ~3 subcomponents.
- Splitting `src/pages/Profile.tsx` and `src/pages/Dashboard.tsx`.

## Risk & verification

- Risk: edge function imports break Daytona sandbox calls or AI SDK wiring → caught by deploy + smoke test after each phase.
- No DB migrations, no schema change, no API contract change — frontend untouched.
- Build check + edge function logs confirm green before declaring done.

## Approval needed

This is a ~6-step refactor touching ~20 new files. Want me to proceed with just `agent/index.ts` modularization now, or should I also clean up the legacy `builder/*` files in the same pass?
