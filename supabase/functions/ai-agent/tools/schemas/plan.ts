// ═══════════════════════════════════════════════════════════════════════════
// TOOL SCHEMAS — Plan (3 tools)
// ───────────────────────────────────────────────────────────────────────────
// Bolt-style upfront task plan. Used for MULTI-STEP work (3+ steps) so the
// user sees the agent's roadmap BEFORE any tool calls happen, then watches
// each step tick from pending → running → done in real time.
//
// Tools:
//   • emit_plan     — declare the full step list (call ONCE at the start)
//   • start_step    — mark a step as in-progress
//   • complete_step — mark a step as done
//
// SSE events sent to the frontend:
//   { type: "plan", plan: { title, steps: [{id, title}] } }
//   { type: "plan_step", id, status: "running" | "done" }
// ═══════════════════════════════════════════════════════════════════════════

import type { ToolSchema } from "../registry.ts";

export const PLAN_TOOLS: ToolSchema[] = [
  {
    type: "function",
    function: {
      name: "emit_plan",
      description:
        "Display an upfront, animated checklist of what you are about to build, BEFORE making any other tool calls. Call this ONCE at the very start of a turn when the work involves 3 or more meaningful steps (scratch builds, multi-feature additions, refactors that touch >5 files). Do NOT call this for trivial edits (1-2 file change, color tweak, copy fix). After emitting, call `start_step(id)` when you begin each step and `complete_step(id)` when it's finished — the UI will animate the checklist accordingly.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Short title for the whole plan, e.g. 'Building voice translation app'. Optional — defaults to 'Plan'.",
          },
          steps: {
            type: "array",
            description: "Ordered list of steps the user should see. Each step gets a unique short id and a human-readable title (5-10 words, action-oriented). Aim for 3-10 steps.",
            items: {
              type: "object",
              properties: {
                id: {
                  type: "string",
                  description: "Short slug, lowercase-with-dashes. Used by start_step/complete_step. e.g. 'db-schema', 'agora-token', 'landing-page'.",
                },
                title: {
                  type: "string",
                  description: "Human-readable step title. e.g. 'Set up database schema (rooms, participants)'.",
                },
              },
              required: ["id", "title"],
              additionalProperties: false,
            },
            minItems: 3,
            maxItems: 12,
          },
        },
        required: ["steps"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "start_step",
      description: "Mark a previously-emitted plan step as in-progress (animated spinner). Call right BEFORE you start the actual work for that step.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "The step id from emit_plan." },
        },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "complete_step",
      description: "Mark a previously-emitted plan step as done (green checkmark). Call right AFTER you finish the actual work for that step.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "The step id from emit_plan." },
        },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
];
