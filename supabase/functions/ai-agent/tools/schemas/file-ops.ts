// ═══════════════════════════════════════════════════════════════════════════
// TOOL SCHEMAS — File Ops (5 tools)
// ───────────────────────────────────────────────────────────────────────────
// JSON-Schema definitions for the LLM's function-calling interface.
// Execution logic lives in `../../index.ts` execTool switch (later phase: split
// alongside this file as `./file-ops-exec.ts`).
// ═══════════════════════════════════════════════════════════════════════════

import type { ToolSchema } from "../registry.ts";

export const FILE_OPS_TOOLS: ToolSchema[] = [
  {
    type: "function",
    function: {
      name: "read_file",
      description:
        "Read the current content of a file in the project. Use BEFORE editing existing files. Returns the full file content as a string, or an error if the file does not exist.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Project-relative file path, e.g. '/src/App.tsx'",
          },
        },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Create a new file or REPLACE an existing file with the provided content. The entire file is overwritten — you must provide the complete new content. Use after read_file when modifying existing files.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Project-relative file path, e.g. '/src/App.tsx'",
          },
          content: {
            type: "string",
            description: "Complete new file content (entire file is replaced)",
          },
        },
        required: ["path", "content"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "bulk_write_files",
      description:
        "Create or replace multiple files in ONE tool call. Prefer this for scratch builds and multi-file features so code generation finishes before the Edge Function time limit. Each file content must be complete.",
      parameters: {
        type: "object",
        properties: {
          files: {
            type: "array",
            description: "Files to create or replace",
            minItems: 1,
            maxItems: 12,
            items: {
              type: "object",
              properties: {
                path: { type: "string", description: "Project-relative file path, e.g. '/src/App.tsx'" },
                content: { type: "string", description: "Complete new file content" },
              },
              required: ["path", "content"],
              additionalProperties: false,
            },
          },
        },
        required: ["files"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "edit_file",
      description:
        "Make a small, targeted edit to an existing file using literal search-and-replace. MUCH cheaper than write_file when changing only a few lines — use this for small tweaks (rename a variable, change a string, add an import). The `search` text must appear EXACTLY ONCE in the file (use enough surrounding context to make it unique). For large rewrites or new files, use write_file instead.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Project-relative file path, e.g. '/src/App.tsx'" },
          search: { type: "string", description: "Exact existing text to replace (must match once)" },
          replace: { type: "string", description: "New text to put in its place" },
        },
        required: ["path", "search", "replace"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_file",
      description:
        "Permanently remove a file from the project. Use when a file is no longer needed (e.g., refactored away, replaced by another). Cannot be undone in this turn — be sure first.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Project-relative file path to delete" },
        },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
];
