// OpenAI-style tool/function schemas used by ai-chat for Plan and Generate.
// Extracted from index.ts to keep the orchestrator file scannable.

export const FILE_LIST_TOOL = {
  type: "function",
  function: {
    name: "plan_files",
    description: "List the files that will be generated for this mobile app",
    parameters: {
      type: "object",
      properties: {
        files: {
          type: "array",
          items: {
            type: "object",
            properties: {
              path: { type: "string", description: "Absolute path starting with /src/ or /index.html" },
              purpose: { type: "string", description: "What this file does" },
            },
            required: ["path", "purpose"],
          },
        },
      },
      required: ["files"],
    },
  },
};

// Step 0: Optional clarifying question before file planning. The AI can pick
// this tool when the user's request is ambiguous on a SINGLE high-impact
// decision (theme, auth needed?, target platform variant, etc). Use sparingly —
// most requests should skip straight to plan_files. Question is streamed to
// the client as an `ask_user` SSE event and the run pauses until the user
// answers.
export const CLARIFY_TOOL = {
  type: "function",
  function: {
    name: "ask_clarifying_question",
    description:
      "Ask the user ONE quick clarifying question BEFORE generating files. " +
      "Only use this when a single decision would meaningfully change the architecture (e.g. light vs dark theme, auth required vs guest-only, list vs grid layout). " +
      "Do NOT use for trivial preferences or details that can be reasonably defaulted. Skip this tool entirely if the request is clear.",
    parameters: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "Short, specific question (max 1 sentence). Example: 'Should this app require user login or work offline as a guest?'",
        },
        options: {
          type: "array",
          items: { type: "string" },
          description: "2-4 short option labels (max 5 words each). Example: ['Login required', 'Guest only', 'Both']",
          minItems: 2,
          maxItems: 4,
        },
        allow_other: {
          type: "boolean",
          description: "Whether to allow a free-text 'Other' answer. Default true.",
        },
      },
      required: ["question", "options"],
    },
  },
};

export const PLAN_TOOL = {
  type: "function",
  function: {
    name: "create_plan",
    description: "Return a structured mobile app plan",
    parameters: {
      type: "object",
      properties: {
        appName: { type: "string" },
        description: { type: "string" },
        features: { type: "array", items: { type: "string" } },
        screens: {
          type: "array",
          items: {
            type: "object",
            properties: { name: { type: "string" }, description: { type: "string" } },
            required: ["name", "description"],
          },
        },
        dataModels: {
          type: "array",
          items: {
            type: "object",
            properties: { name: { type: "string" }, fields: { type: "array", items: { type: "string" } } },
            required: ["name", "fields"],
          },
        },
        summary: { type: "string" },
      },
      required: ["appName", "description", "features", "screens", "dataModels", "summary"],
    },
  },
};
