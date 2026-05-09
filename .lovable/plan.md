## Goal
Tinta high-leverage agent improvement add korbo ja error rate ar build delivery quality aro upore niye jabe — code shob agent backend (`supabase/functions/agent/`, `_shared/`) + minimal frontend UI add hobe.

---

## #10 — Per-file Dependency-aware Planner

**Problem:** Ekhon jokhon agent kono file edit kore (e.g. `Button.tsx` rename), tar importer-ra (Login, Register…) silent-vabe break hoy — heal/build-ei dhora pore, but next turn-er jonno costly retry hoy.

**Solution — new tool: `dep_graph_impact`**
- Input: `{ changed_paths: string[] }`
- Output: `{ direct_importers: string[], transitive: string[], exported_symbols: Record<path, string[]>, suggestion: string }`
- Implementation:
  - Sandbox e `rg -l "from ['\"](\\./|@/)…"` chaliye reverse-import map banabo (cached by file mtime, ~2s for ~200 files).
  - `tsc --listFiles` overkill — ripgrep + simple resolver enough for `@/foo` and relative paths.
  - Returns top 20 importers + symbols that need re-checking.
- **Workflow rule (system prompt):** Multi-file refactor er agee `dep_graph_impact` call koro, planning-er moddhe importer-list include koro, edit korar somoy oi files-o sathe touch koro.

**Files:**
- `supabase/functions/_shared/depGraph.ts` (new, ~80 lines)
- `supabase/functions/agent/index.ts` — register `dep_graph_impact` tool
- `supabase/functions/_shared/systemPrompt.ts` — add Dependency-Aware Editing section + tool list entry

---

## #11 — Auto Screenshot-Diff QA

**Problem:** Visual regression dhora pore na — agent bole "done" kintu screen broken/empty/overflowed.

**Solution — new tool: `screenshot_diff`**
- Input: `{ route, baseline_label?, width=390, height=844 }`
- Behavior:
  1. Existing `screenshot_preview` probe diye PNG nai
  2. PNG ke `/tmp/_baselines/<projectId>/<route_slug>.png` e save kore (first call = baseline-set)
  3. 2nd+ call e — pixel-mismatch percentage compute kore (simple per-channel diff via Deno's built-in `Uint8Array` compare on decoded PNG; jodi diff > threshold ⇒ flag)
  4. Returns `{ ok, diff_pct, baseline_path, current_path, current_base64, hint }`
- **Heuristic flags (no baseline needed):**
  - All-white / all-black detection (>95% same color → "blank screen")
  - Bottom-nav clip detection (last 80px row brightness check vs middle)
- **Workflow rule:** FINAL QA pass e `screenshot_diff` add hobe — first run baseline lock kore, subsequent run-e regression auto-detect.

**Storage:** Baseline images `/tmp` e thake (sandbox lifetime). Long-term persistence pore — for now session-level enough.

**Files:**
- `supabase/functions/_shared/visualDiff.ts` (new, ~120 lines — pngjs via npm)
- `supabase/functions/_shared/browserTools.ts` — register `screenshot_diff`
- `supabase/functions/_shared/systemPrompt.ts` — replace `screenshot_preview` mention in FINAL QA with `screenshot_diff`

---

## #12 — Streaming Progress + Token / Cost Meter

**Problem:** User-er kache opaque — kon tool runtime, koto token poured, koto credit kete jabe ekhono boja jay na till shesh.

**Backend:**
- `agent_runs.events` jsonb e already events push hoche; ekhane `tool_start` / `tool_end` / `token_tick` events add korbo (per `onChunk`).
- `onFinish` time-e `usage` already capture hoche — add interim `token_tick` every ~3s with running totals.
- New table column: `agent_runs.estimated_credits` (int, default 0) updated live during run via `update`.

**Frontend:**
- New component: `src/components/agent/AgentRunMeter.tsx` (~120 lines)
  - Subscribes to `agent_turn_events` realtime channel (already enabled)
  - Shows: live tool-call timeline (icon + name + duration), running token count (in/out), estimated credit cost (live formula), spinner + step count
  - Sticky pill at top of `AgentTranscript` while `status='running'`, collapses to a one-line summary on completion
- Hook: `src/hooks/useAgentRunMeter.ts` (~60 lines) — supabase realtime subscribe, derive aggregate state

**Cost preview formula** (matches backend `consume_run_credits`):
```
estimated = ceil((inTok * inRate + outTok * outRate + steps * stepRate) * tierMultiplier)
```
Rates static client-side const matching server.

**Files:**
- migration: `ALTER TABLE agent_runs ADD COLUMN estimated_credits int NOT NULL DEFAULT 0;`
- `supabase/functions/agent/index.ts` — emit `token_tick` + `tool_start`/`tool_end` to `agent_turn_events`, update `estimated_credits` periodically
- `src/components/agent/AgentRunMeter.tsx` (new)
- `src/hooks/useAgentRunMeter.ts` (new)
- `src/components/agent/AgentTranscript.tsx` — mount meter
- `src/integrations/supabase/types.ts` — auto-regenerated

---

## Order of Execution
1. Migration (add `estimated_credits` column) → auto-approval gate
2. `_shared/depGraph.ts` + `_shared/visualDiff.ts` (pure utils)
3. Wire tools into `agent/index.ts` + `browserTools.ts`
4. System prompt updates (one shot — Dep-Aware Editing section + Visual QA section + tool list entries)
5. Backend live metering events in `onChunk`/`onStepFinish`
6. Frontend `AgentRunMeter` + hook + Transcript mount
7. Deploy `agent` edge function, brace-balance check, done

---

## Out of Scope (next round)
- Persistent baseline storage in Supabase Storage (cross-session diffs)
- Distributed dep-graph cache (per-project Postgres index)
- Cost-cap user setting ("stop run if > X credits")

---

## Risks
- pngjs npm import in Deno — fallback to manual PNG decode if module fails (simple IDAT/IHDR parse).
- Realtime event flood — throttle `token_tick` to max 1 / 3s, batch tool events.
- depGraph false negatives on dynamic imports — accept (rare in this stack).