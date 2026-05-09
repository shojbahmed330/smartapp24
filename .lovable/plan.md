# Backend Architecture — Status: ✅ Implemented

## Current Stack

- **Brain:** Claude Agent SDK (Anthropic via Lovable AI Gateway / AI SDK)
- **Sandbox:** Daytona workspace (one per project, persistent)
- **Persistence:** Supabase — auth, projects, chat_messages (with `parts JSONB`), project_files, app_builds
- **Frontend:** AI SDK `useChat` (`useAgent` hook) → SSE stream → `<AgentTranscript>` renders message parts (text + tool calls)

## Live edge functions

```text
supabase/functions/
  agent/                  ← orchestrator (auth, history, sandbox, runner, persist)
  agent-files/            ← project file CRUD for the workspace
  wake-sandbox/           ← keepalive ping
  branding-config/        ← app icon/splash/version metadata
  trigger-build/          ← GitHub Actions Android build dispatch
  build-files/            ← signed file payload for the GH workflow
  build-webhook/          ← progress callback from GH Actions
  keystore-init/, keystore-info/, keystore-action/  ← Play Store signing
  estimate-build/, generate-title/                  ← small utilities
  github-oauth-*, supabase-oauth-*, supabase-link-project/, supabase-list-projects/, supabase-run-sql/
  get-project-supabase-creds/, github-helper-decrypt/
  _shared/                ← cors, daytona, modelRouter, contextBuilder, keystoreCrypto, etc.
```

## Deprecated / removed

The following old surfaces from the original proposal have been deleted:

```text
ai-agent/, ai-agent-v2/, heal-claude/, plan-chat/, visual-review/
src/lib/healState.ts, completenessCheck.ts, streamingFiles.ts (legacy)
src/hooks/useBuilderHeal.ts, useBuilderResume.ts (legacy)
```

## What's next (not in this plan)

- Direct Google Play Developer API upload (one-click publish from AAB)
- iOS build pipeline (Capacitor + Xcode + IPA)
- Multi-user real-time collaboration on a single project

These are tracked separately and not part of the backend rewrite.
