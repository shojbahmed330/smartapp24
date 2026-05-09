
# Plan A — সম্পূর্ণ Backend Rewrite (Claude Agent SDK + Daytona)

## লক্ষ্য
বর্তমান `ai-agent` backend (~50+ ফাইল, 40 tools, autofix, escalation, snippets, quality gates ইত্যাদি) সম্পূর্ণ মুছে ফেলে নতুন clean architecture বানানো — যেখানে:
- **Claude Agent SDK** = brain (planning + tool loop + reasoning)
- **Daytona** = execution sandbox (real shell, npm, dev server, file system)
- **Adapter layers** = ভবিষ্যতে SDK বা sandbox বদলানো সহজ
- **Supabase** = শুধু auth + project metadata + chat history persist

## চূড়ান্ত Architecture

```text
┌─────────────────────────────────────────────────┐
│ Frontend (React + AI SDK UI - useChat)          │
│   - ChatPanel, FileTree, PreviewPanel আগের মতো │
│   - নতুন: AI SDK message parts রেন্ডার         │
└──────────────────┬──────────────────────────────┘
                   │ POST /agent (SSE stream)
                   ▼
┌─────────────────────────────────────────────────┐
│ Edge Function: agent (orchestrator, slim)       │
│   - Auth + project ownership                    │
│   - Load chat history                           │
│   - Call AgentRunner                            │
│   - Stream events → client                      │
│   - Persist messages on finish                  │
└──────────────────┬──────────────────────────────┘
                   │
        ┌──────────┴──────────┐
        ▼                     ▼
┌──────────────────┐   ┌────────────────────┐
│ AgentRunner      │   │ Sandbox            │
│ (interface)      │   │ (interface)        │
│ ↓ default impl   │   │ ↓ default impl     │
│ ClaudeAgentRunner│◄──┤ DaytonaSandbox     │
│ (Anthropic SDK)  │   │ (workspace per     │
│                  │   │  project)          │
└──────────────────┘   └────────────────────┘
```

## কোন ফাইল মুছবে (~ পুরো backend)

```text
supabase/functions/ai-agent/         ← সম্পূর্ণ মুছে
supabase/functions/ai-agent-v2/      ← মুছে
supabase/functions/heal-claude/      ← মুছে
supabase/functions/plan-chat/        ← মুছে
supabase/functions/visual-review/    ← মুছে
supabase/functions/build-files/      ← মুছে (Daytona থেকেই zip হবে)
supabase/functions/estimate-build/   ← মুছে (পরে যোগ হবে দরকারে)
supabase/functions/generate-title/   ← রাখব (small utility)

src/lib/aiAgent.ts                   ← rewrite
src/lib/healState.ts                 ← মুছে
src/lib/streamingFiles.ts            ← মুছে
src/lib/completenessCheck.ts         ← মুছে
src/lib/agentSession.ts              ← rewrite (AI SDK transport)
src/hooks/useBuilderAgent.ts         ← rewrite (useChat-based)
src/hooks/useBuilderHeal.ts          ← মুছে (SDK নিজেই heal করবে)
src/hooks/useBuilderResume.ts        ← মুছে (AI SDK-র resume)
```

**যা থাকবে অপরিবর্তিত:**
- সব auth (`useAuth`, AuthForm), shop, admin, profile, dashboard pages
- Supabase tables: `projects`, `project_files`, `chat_messages`, `app_builds`
- `trigger-build`, `build-webhook`, GitHub Actions Android build flow
- UI components: ChatPanel, FileTree, PreviewPanel, BuilderHeader, ইত্যাদি (props adjust করব)

## নতুন ফাইল কাঠামো

```text
supabase/functions/
  _shared/
    cors.ts
    ai-gateway.ts           # Lovable AI Gateway provider helper
  agent/
    index.ts                # main orchestrator (~150 lines)
    auth.ts                 # JWT verify + project ownership
    history.ts              # load/save chat_messages
    persist.ts              # write generated files to project_files table
  agent-runner/
    types.ts                # AgentRunner interface
    claude.ts               # Claude Agent SDK adapter
  sandbox/
    types.ts                # Sandbox interface (create/exec/writeFile/readFile/destroy/preview)
    daytona.ts              # Daytona adapter
  tools/
    index.ts                # AI SDK tool definitions (thin wrappers around sandbox)
    file-tools.ts           # read_file, write_file, list_dir, delete_file
    shell-tools.ts          # run_command, install_dep
    preview-tools.ts        # start_dev_server, get_preview_url
    build-tools.ts          # trigger_apk_build (existing edge function)

src/
  lib/
    agentClient.ts          # AI SDK transport wrapper
  hooks/
    useAgent.ts             # useChat-based hook
  components/builder/
    ChatPanel.tsx           # adjusted for AI SDK message parts
    ToolCallCard.tsx        # নতুন: tool execution UI
```

## Phase-by-Phase Rollout

### Phase 0 — Prep & Secrets (১ দিন)
- Anthropic API key + Daytona API key add (`add_secret`)
- `LOVABLE_API_KEY` ইতিমধ্যে আছে
- Migration: `chat_messages` table-এ `parts JSONB` column যোগ (AI SDK message parts store করার জন্য)

### Phase 1 — Sandbox Layer (২ দিন)
- `sandbox/types.ts` — interface
- `sandbox/daytona.ts` — Daytona REST API দিয়ে workspace create/exec/files/preview-url/destroy
- প্রতি project-এর জন্য একটা persistent Daytona workspace (mapping `project_id → workspace_id` table-এ store)
- Test: standalone test যেটা workspace বানায়, একটা file লেখে, `npm install` চালায়, dev server start করে, preview URL ফেরত দেয়

### Phase 2 — Tools Layer (১ দিন)
- AI SDK `tool({ description, inputSchema, execute })` হিসাবে ৮-১০টা core tool
  - `read_file`, `write_file`, `list_dir`, `delete_file`
  - `run_command` (with `needsApproval` for destructive), `install_dep`
  - `start_dev_server`, `get_preview_url`
  - `trigger_apk_build`
- প্রতিটা tool ভেতরে শুধু `ctx.sandbox.X(...)` কল করে → sandbox swap করা trivial

### Phase 3 — Agent Runner (২ দিন)
- `agent-runner/types.ts` — `AgentRunner` interface
- `agent-runner/claude.ts` — Claude Agent SDK ব্যবহার করে run
  - System prompt = generated app rules (mobile UX, semantic tokens, 100dvh ইত্যাদি — Memory থেকে)
  - Tools = উপরের list
  - `stopWhen: stepCountIs(50)`
  - SSE stream emit করবে: `text-delta`, `tool-call`, `tool-result`, `finish`

### Phase 4 — Edge Function Orchestrator (১ দিন)
- `agent/index.ts` — auth, load history, instantiate Daytona sandbox + ClaudeAgentRunner, call `runner.run()`, return `toUIMessageStreamResponse`
- `agent/persist.ts` — `onFinish` hook-এ generated/modified files Supabase `project_files`-এ sync, messages save

### Phase 5 — Frontend Refactor (৩ দিন)
- `bun add ai @ai-sdk/react`
- `useAgent` hook = `useChat({ transport: DefaultChatTransport, id: projectId })`
- `ChatPanel` = `message.parts` map করে render:
  - `text` → markdown bubble
  - `tool-*` → `<ToolCallCard>` (icon + summary + accordion দিয়ে input/output)
- পুরনো streaming/heal/resume UI বাদ
- FileTree + PreviewPanel = Supabase `project_files` realtime subscribe করে আগের মতোই

### Phase 6 — Cleanup (১ দিন)
- পুরনো edge functions delete (`delete_edge_functions`)
- পুরনো hooks/lib files delete
- `package.json` থেকে unused deps remove
- README + plan.md update

### Phase 7 — Verification (১ দিন)
- End-to-end test: signup → new project → "build a todo app" prompt → Daytona workspace spin up → files generate হয় → preview URL দেখায় → APK build trigger হয়
- Error path test: invalid prompt, sandbox crash, network drop

**মোট সময়: ১১-১২ কাজের দিন** (১.৫-২ সপ্তাহ)

## খরচ (আনুমানিক)

| Item | Cost |
|---|---|
| Anthropic Claude Sonnet 4.5 | ~$3/M input, $15/M output |
| Daytona | Free tier আছে; pro ~$0.05-0.10/workspace-hour |
| Lovable AI Gateway (fallback) | বর্তমান |
| Supabase | অপরিবর্তিত |

প্রতি active user/দিন আনুমানিক $0.50-2.00 (use-case ভেদে)।

## ঝুঁকি ও Mitigation

| ঝুঁকি | Mitigation |
|---|---|
| Claude SDK Deno-তে চলবে কিনা অজানা | Phase 1-এর শুরুতে spike test; fallback = Node.js compatible deployment বা SDK-র internals manually port |
| Daytona workspace cold start slow | Snapshot + warm pool; Phase 2-এ test |
| পুরনো user-দের ongoing project break | Migration script: পুরনো `project_files` যেমন আছে রাখব; প্রথম interaction-এ Daytona workspace bootstrap |
| Anthropic rate limit / cost spike | Budget cap per user; Lovable AI Gateway-তে fallback model |
| Resume/long-running task | Daytona workspace persistent থাকে → resume automatic |

## কারিগরি বিবরণ (technical section)

### Daytona integration
- API: `https://app.daytona.io/api` (REST)
- Auth: Bearer token (`DAYTONA_API_KEY` secret)
- Per-project workspace: image = `node:20-alpine` + git + bun
- File ops via Daytona's Toolbox API (`/toolbox/{workspaceId}/files`)
- Preview: Daytona's port forwarding → public URL → iframe

### Claude Agent SDK
- Package: `@anthropic-ai/claude-agent-sdk` (npm)
- Deno import: `npm:@anthropic-ai/claude-agent-sdk`
- Custom tools = AI SDK style → adapter converts to Anthropic tool format
- Streaming via SDK's built-in async iterator → re-emit as AI SDK UI stream

### Adapter interfaces (lock-in protection)
```ts
interface Sandbox {
  create(projectId: string): Promise<void>
  writeFile(path: string, content: string): Promise<void>
  readFile(path: string): Promise<string>
  exec(cmd: string): Promise<{stdout, stderr, code}>
  startDevServer(): Promise<{url: string}>
  destroy(): Promise<void>
}

interface AgentRunner {
  run(input: {
    messages: UIMessage[]
    sandbox: Sandbox
    onEvent: (e: StreamEvent) => void
  }): Promise<{ finalMessages: UIMessage[] }>
}
```

ভবিষ্যতে `E2BSandbox`, `OpenAIAgentRunner`, `MastraRunner` যোগ করা = একটা ফাইল লেখা।

## Open Questions (শুরু করার আগে answer চাই)

1. **Anthropic API key** আছে কি? না থাকলে [console.anthropic.com](https://console.anthropic.com) থেকে নিতে হবে।
2. **Daytona** — Daytona Cloud (managed) ব্যবহার করব নাকি self-hosted? Cloud সহজ, তবে paid।
3. **Existing user projects** — তাদের file ও chat history রাখব নাকি reset করে দেব?
4. **Rollout** — সরাসরি live নাকি একটা feature flag দিয়ে gradual?

এই ৪টা প্রশ্নের উত্তর পেলে আমি Phase 0 শুরু করব। Plan approve করলে জানাবেন।
