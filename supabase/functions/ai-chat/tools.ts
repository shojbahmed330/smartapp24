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

// ─── DISCOVERY TOOLS (agent-style exploration before planning) ───
// These let the planner read/search the actual project files BEFORE deciding
// what to patch — critical for "implement the X page" requests where the
// summary alone hides whether the page already exists and what shape it has.

export const READ_FILE_TOOL = {
  type: "function",
  function: {
    name: "read_file",
    description:
      "Read the FULL contents of an existing project file before deciding what to change. Use this whenever the user mentions a page/screen/component (e.g. 'Settings page', 'profile screen') and you need to see what's already there. Prefer this over guessing from summaries.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Absolute path starting with / (e.g. /src/screens/Settings.tsx). Must be an existing path from the project file list.",
        },
      },
      required: ["path"],
    },
  },
};

export const LIST_FILES_TOOL = {
  type: "function",
  function: {
    name: "list_files",
    description:
      "List all existing file paths in the project. Useful when you're not sure what files exist or how they're organised. Returns paths only — call read_file for contents.",
    parameters: { type: "object", properties: {}, required: [] },
  },
};

export const SEARCH_FILES_TOOL = {
  type: "function",
  function: {
    name: "search_files",
    description:
      "Search file contents for a literal string (case-insensitive). Returns matching paths with line numbers and the matching line. Useful to find where a feature/component is wired up before patching.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "The string to search for. 2-80 chars. Literal match, no regex." },
        max_results: { type: "number", description: "Max number of matches to return. Default 20.", minimum: 1, maximum: 50 },
      },
      required: ["query"],
    },
  },
};

// Signals the discovery loop is done and the planner should proceed to plan_files.
export const FINISH_DISCOVERY_TOOL = {
  type: "function",
  function: {
    name: "finish_discovery",
    description:
      "Call this when you have enough context to plan the file changes. After this, you'll be asked to call plan_files with the file list.",
    parameters: {
      type: "object",
      properties: {
        reason: { type: "string", description: "1-sentence summary of what you learned (e.g. 'Settings.tsx exists with 3 sections, will add theme toggle + notifications').", },
      },
      required: ["reason"],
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
