// ═══════════════════════════════════════════════════════════════════════════
// AI AGENT — Lovable-style agentic loop
// ═══════════════════════════════════════════════════════════════════════════
// This is the SOLE AI build pipeline. It runs an AGENT LOOP:
//   1. Send user message + system prompt + tool schemas to LLM
//   2. LLM responds with text and/or tool calls
//   3. We execute tools server-side (read_file, write_file, ask_user, etc.)
//   4. Send tool results back to LLM
//   5. LLM continues thinking; loop until LLM returns no more tool calls
//
// The frontend SSE stream emits structured events:
//   { type: "thinking", text }       — assistant reasoning text chunk
//   { type: "tool_call", id, name, args }  — agent invoked a tool
//   { type: "tool_result", id, result }    — tool finished
//   { type: "ask_user", id, question, options }  — agent needs user input
//   { type: "file_changed", path, action } — convenience event for UI
//   { type: "done", summary }        — loop finished
//   { type: "error", message }
//
// All non-orchestration logic lives in sibling modules:
//   ./cors.ts, ./config.ts, ./prompts.ts, ./messages.ts, ./types.ts
//   ./tools/{registry,exec}/ — schemas + executors
//   ./validation/, ./autofix.ts, ./quality-gates/ — checks + heals
//   ./llm/ — gateway client, caching, tool selection, history trim
//   ./handler/ — auth, request parsing, context build, domain match, turn loop
// ═══════════════════════════════════════════════════════════════════════════

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders } from "./cors.ts";
import { buildUserMessage } from "./messages.ts";
import { AGENT_SYSTEM_PROMPT } from "./prompts.ts";
import type { ToolContext } from "./types.ts";

import { authenticate, verifyProjectOwnership } from "./handler/auth.ts";
import { parseRequest } from "./handler/request-parsing.ts";
import { buildFreshContext } from "./handler/context-builder.ts";
import { matchDomain } from "./handler/domain-match.ts";
import { runTurnLoop } from "./handler/turn-loop.ts";

// ═══════════════════════════════════════════════════════════════════════════
// MAIN HANDLER
// ═══════════════════════════════════════════════════════════════════════════
serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // 1. Auth + API-key check
  const authed = await authenticate(req);
  if (authed instanceof Response) return authed;
  const { supabase, userId, token, apiKey } = authed;

  // 2. Parse + validate request body
  const parsed = await parseRequest(req);
  if (parsed instanceof Response) return parsed;
  const {
    projectId,
    userMessage,
    priorMessages,
    resumedHistory,
    model,
    attachments,
    imageAttachments,
    attachmentTextBlock,
  } = parsed;

  // 3. Verify project ownership
  const project = await verifyProjectOwnership(supabase, projectId, userId);
  if (project instanceof Response) return project;

  // 4. Build the SSE stream
  let __closed = false; // shared between start() and cancel()
  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      let __seq = 0;
      const heartbeat = setInterval(() => {
        if (__closed) return;
        try {
          controller.enqueue(enc.encode(`: ping ${Date.now()}\n\n`));
        } catch {
          __closed = true;
        }
      }, 10_000);
      const send = (event: any) => {
        if (__closed) return;
        try {
          controller.enqueue(enc.encode(`data: ${JSON.stringify({ ...event, seq: __seq++ })}\n\n`));
        } catch (e) {
          // Client disconnected (refresh / nav away). Mark closed so we stop
          // trying to write — without this, every subsequent enqueue throws
          // and crashes the agent loop mid-polish.
          __closed = true;
          console.warn("[ai-agent] stream closed by client, suppressing further writes");
        }
      };

      const ctx: ToolContext = {
        supabase,
        userId,
        projectId,
        pendingAsk: null,
        filesChanged: [],
        memoryDirty: false,
        readCache: new Map(),
        matchedDomainId: null,
        userJwt: token,
        attachments,
        send,
        progress: null,
      };

      // 5. Build initial conversation:
      //    • RESUME path  → use resumedHistory verbatim + user's answer
      //    • FRESH path   → fetch context block (file tree + memory + errs)
      let conversation: any[];
      let isEmptyProject = false;
      let autoBackend = false;

      if (resumedHistory.length > 0) {
        console.log(
          `[ai-agent] RESUME with ${resumedHistory.length} prior messages, answer="${userMessage.slice(0, 80)}"`,
        );
        conversation = [
          { role: "system", content: AGENT_SYSTEM_PROMPT },
          ...resumedHistory,
          buildUserMessage(userMessage + attachmentTextBlock, imageAttachments),
        ];
      } else {
        const fresh = await buildFreshContext(supabase, projectId);
        isEmptyProject = fresh.isEmptyProject;
        autoBackend = !!fresh.autoBackend;

        const HISTORY_KEEP = 6; // ~3 user/assistant pairs
        const filteredPrior = priorMessages
          .filter((m) => m && typeof m.role === "string" && typeof m.content === "string")
          .map((m) => ({ role: m.role, content: m.content }));
        const truncatedPrior =
          filteredPrior.length > HISTORY_KEEP ? filteredPrior.slice(-HISTORY_KEEP) : filteredPrior;
        console.log(
          `[ai-agent] FRESH turn, files=${fresh.fileCount}, autoBackend=${autoBackend}, ${truncatedPrior.length}/${filteredPrior.length} prior msgs, msg="${userMessage.slice(0, 80)}"`,
        );
        conversation = [
          { role: "system", content: AGENT_SYSTEM_PROMPT },
          ...truncatedPrior,
          buildUserMessage(`${fresh.contextBlock}\n\n${userMessage}${attachmentTextBlock}`, imageAttachments),
        ];
      }

      // 6. Domain blueprint match (fresh empty-project turns only)
      let domainHint: string | undefined;
      if (isEmptyProject && resumedHistory.length === 0) {
        const matched = await matchDomain(userMessage, model);
        if (matched) {
          domainHint = matched.hint;
          ctx.matchedDomainId = matched.matchedDomainId;
        }
      }

      // 7. Run the agent loop
      try {
        await runTurnLoop({
          ctx,
          conversation,
          apiKey,
          model,
          userMessage,
          isEmptyProject,
          autoBackend,
          domainHint,
          resumedHistory,
          send,
        });
      } catch (err: any) {
        console.error("agent loop error:", err);
        send({ type: "error", message: err?.message ?? "Agent error" });
      } finally {
        clearInterval(heartbeat);
        __closed = true;
        try { controller.close(); } catch { /* already closed by client */ }
      }
    },
    cancel() {
      // Client aborted (refresh / tab close). Flag so in-flight send() calls
      // become no-ops instead of throwing.
      __closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      ...corsHeaders,
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
});
