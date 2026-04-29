// ═══════════════════════════════════════════════════════════════════════════
// TOOL REGISTRY — JSON Schema definitions for every tool the LLM can call
// ───────────────────────────────────────────────────────────────────────────
// This file ONLY contains the tool *schemas* (name, description, parameters).
// The actual execution logic for each tool lives in the `execTool` switch in
// `../index.ts` (and will be split into `./exec.ts` in a later refactor phase).
//
// Schema format follows the OpenAI / OpenRouter function-calling spec:
//   { type: "function", function: { name, description, parameters: JSON Schema } }
// ═══════════════════════════════════════════════════════════════════════════

export interface ToolSchema {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export 
const TOOLS = [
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
      name: "list_files",
      description:
        "List all files currently in the project. Use to discover what exists before making changes. Returns an array of file paths.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_files",
      description:
        "Search for a substring across all project files. Returns matching file paths and the line where the match was found. Use to locate where a function, import, or pattern is used.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Literal substring to search for (case-sensitive)",
          },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "grep_files",
      description:
        "Regex search across project files. More powerful than search_files (literal). Use to find usages of a hook, component, import path. Returns matches with line context.",
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "JavaScript regex source (no /.../)" },
          flags: { type: "string", description: "Regex flags, e.g. 'i'. Default 'g'." },
          path_filter: {
            type: "string",
            description: "Optional substring to filter file paths (e.g. '.tsx', '/components/').",
          },
        },
        required: ["pattern"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_memory",
      description:
        "Read a persistent project memory entry by key. Memory survives across chat sessions. Common keys: 'design.theme', 'design.colors', 'design.fonts', 'user.preferences', 'project.purpose'. Returns the stored value or null if not set.",
      parameters: {
        type: "object",
        properties: { key: { type: "string", description: "Memory key, e.g. 'design.colors'" } },
        required: ["key"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_memory",
      description:
        "Save a persistent note about this project that future sessions can read. Use for: confirmed design decisions (palette, fonts), explicit user preferences ('always Bangla', 'no animations'), project domain ('fitness app for trainers'), or anything the user said once and shouldn't have to repeat. Overwrites existing value.",
      parameters: {
        type: "object",
        properties: {
          key: { type: "string", description: "Memory key, e.g. 'design.theme'" },
          value: { type: "string", description: "The note to remember (1-3 sentences)" },
        },
        required: ["key", "value"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_memory",
      description:
        "List all stored memory keys for this project (with short value previews). Useful at session start to see what's already known.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "ask_user",
      description:
        "Ask the user a clarifying multiple-choice question when their request is genuinely ambiguous and blocks meaningful work. The agent loop pauses, the user picks an option, and execution resumes with their answer. Do NOT use for questions you can answer yourself — only when user input is truly required.",
      parameters: {
        type: "object",
        properties: {
          question: {
            type: "string",
            description: "Clear, specific question (end with '?')",
          },
          options: {
            type: "array",
            description: "2-4 concise answer choices the user can pick from",
            items: { type: "string" },
            minItems: 2,
            maxItems: 4,
          },
          allow_other: {
            type: "boolean",
            description:
              "If true, user can also type a free-text 'Other' answer. Default true.",
          },
        },
        required: ["question", "options"],
        additionalProperties: false,
      },
    },
  },
  // ── Phase 11: Richer user interaction ─────────────────────────────────
  {
    type: "function",
    function: {
      name: "request_file_upload",
      description:
        "Pause the agent and ask the user to upload one or more files (image, PDF, DOCX, code, CSV, etc.) needed to continue. Use when the task explicitly requires user-provided content — e.g. 'clone this design' (need screenshot), 'use my logo', 'process this CSV'. Files arrive as attachments on the resume turn (vision for images, parsed text for PDF/DOCX). Do NOT use just for 'nice to have' inputs — only when the work is genuinely blocked.",
      parameters: {
        type: "object",
        properties: {
          purpose: {
            type: "string",
            description: "Plain-language explanation of WHY you need the file(s) — shown to the user.",
          },
          accept: {
            type: "string",
            description: "Comma-separated MIME types or extensions (e.g. 'image/*,.pdf,.docx'). Default: any.",
          },
          multiple: {
            type: "boolean",
            description: "Allow multiple file uploads. Default false.",
          },
        },
        required: ["purpose"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "request_confirmation",
      description:
        "Pause the agent and require explicit user confirmation BEFORE a destructive or irreversible action. Use before: deleting many files, dropping a database table, removing user data, rotating a secret, deploying a breaking change, or any action the user might regret. The user sees a high-contrast danger dialog with a clear ACCEPT / CANCEL choice. Returns the chosen option as the resume answer.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            description: "One-line summary of what's about to happen, e.g. 'Delete 14 files from /src/legacy'.",
          },
          impact: {
            type: "string",
            description: "What will change and what cannot be undone. Be specific — counts, paths, side-effects.",
          },
          severity: {
            type: "string",
            enum: ["low", "medium", "high"],
            description: "Visual severity. 'high' = red banner + typed-confirm, 'medium' = amber, 'low' = neutral.",
          },
          confirm_label: {
            type: "string",
            description: "Custom confirm button text (default 'Confirm').",
          },
        },
        required: ["action", "impact"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "report_progress",
      description:
        "Emit a non-blocking progress update so the user sees a determinate progress bar with ETA. Call ONCE at the start with `total` (the number of major steps you plan to execute), then call again per step with `current` to advance the bar. The agent loop does NOT pause. Use for long multi-step tasks (5+ steps) so the user knows the work is moving and roughly when it'll finish. For short tasks, skip this — the timeline already shows step-by-step activity.",
      parameters: {
        type: "object",
        properties: {
          total: { type: "number", description: "Total steps in this task (set on first call)." },
          current: { type: "number", description: "Steps completed so far (0..total)." },
          label: { type: "string", description: "Short label of the current step, e.g. 'Generating products page'." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_typecheck",
      description:
        "Run a deep static check across ALL project files. Detects: unbalanced brackets/JSX, forbidden imports (next/*, react-router*, axios, @/), unknown bare packages, unresolved relative imports, missing default exports on App/screens/pages, broken named/default cross-file imports, and runtime-safety patterns (`.map()`/`.length`/`.toFixed()` on potentially-undefined values). Returns issues with severity ('error' | 'warn') and a fix hint per issue. Use as a final sanity gate before declaring done.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "validate_files",
      description:
        "Validate ONLY the listed files (faster than run_typecheck) using the same checks: bracket/JSX balance, forbidden + unknown imports, unresolved relative imports, default-export requirement, cross-file named/default export resolution, and runtime-safety patterns. Returns issues with severity and a fix hint. Use after a batch of write_file calls to catch errors quickly.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            description: "File paths to validate",
            items: { type: "string" },
            minItems: 1,
          },
        },
        required: ["paths"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "auto_fix_file",
      description:
        "Run the deterministic self-healing engine on one or more files. Automatically: (1) adds missing lucide-react icon imports and React hook imports based on usage, (2) rewrites `@/` alias imports to relative paths when resolvable, (3) strips forbidden react-router imports, (4) appends a missing `export default` when a clear component identifier exists, (5) removes truncation placeholder comments. Returns the list of fixes applied. Use this BEFORE attempting manual edits when you see typical 'Cannot find name' or 'unresolved import' errors — it's free and fast.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            description: "File paths to auto-fix",
            items: { type: "string" },
            minItems: 1,
          },
        },
        required: ["paths"],
        additionalProperties: false,
      },
    },
  },
  // ── Phase 10: Quality Gates ────────────────────────────────────────────
  {
    type: "function",
    function: {
      name: "run_quality_gates",
      description:
        "Run a unified quality-gate suite over the project — lint (ESLint-style), types (TS-style validation), a11y (axe-style accessibility), security (DB linter + secret/XSS scan), and tests (presence + structure). Returns a single PASS/FAIL verdict plus per-gate findings. Use BEFORE declaring a feature done, or to give the user a confidence check. Cheap — runs entirely in the edge function, no shell.",
      parameters: {
        type: "object",
        properties: {
          gates: {
            type: "array",
            description: "Subset of gates to run. Default: all five.",
            items: { type: "string", enum: ["lint", "types", "a11y", "security", "tests"] },
          },
          paths: {
            type: "array",
            description: "Optional file filter for lint/types/a11y (security & tests scan all).",
            items: { type: "string" },
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "code_quality_lint",
      description:
        "Run only the lint gate — ESLint-style heuristics: no-debugger, no-console, no-alert, no-eval, no-var, prefer-const, no-explicit-any, max-lines, react-hooks/rules-of-hooks. Returns per-file findings. Use when the user asks to clean up code quality.",
      parameters: {
        type: "object",
        properties: {
          paths: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "accessibility_scan",
      description:
        "Run only the a11y gate — axe-core-inspired heuristics: img-alt, button-name (icon-only buttons need aria-label), label-has-associated-control, anchor-has-href, html-has-lang, no-positive-tabindex, no-autofocus, interactive-supports-focus. Use after building UI to ensure screen-reader friendliness.",
      parameters: {
        type: "object",
        properties: {
          paths: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "security_audit",
      description:
        "Run only the security gate — combines (1) Supabase DB linter (RLS gaps, missing policies, exposed columns) via Management API and (2) static code scan for hard-coded secrets (Stripe/AWS/Google keys, JWTs, private keys), service_role key exposure on the client, dangerouslySetInnerHTML, raw SQL interpolation, and open-redirect patterns. Run before publishing.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "run_tests",
      description:
        "Inspect the project's test files (*.test.ts(x), *.spec.ts(x)) — counts test cases, validates imports (vitest / @testing-library), flags empty describe blocks. Note: tests aren't executed inside this tool (the harness runs them on file-write); this is a structural check.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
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
  {
    type: "function",
    function: {
      name: "read_console_logs",
      description:
        "Read recent runtime errors and console messages captured from the user's live preview. Use when the user reports a bug, blank screen, or unexpected behavior — this shows real browser-side errors (stack traces, failed network calls, React render errors) so you can diagnose without guessing.",
      parameters: {
        type: "object",
        properties: {
          limit: { type: "number", description: "Max entries to return (default 20, max 50)" },
          search: { type: "string", description: "Optional substring filter on the error message" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_dependency",
      description:
        "Add an npm package to package.json so it becomes available to import. Use ONLY for packages NOT already in the allowed default set (react, react-dom, lucide-react, framer-motion, @supabase/supabase-js are pre-installed). Never add forbidden packages (next, react-router, react-native, axios). Reads, edits, and re-writes package.json in one step.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "npm package name, e.g. 'date-fns'" },
          version: { type: "string", description: "Semver range, default '^latest'. Optional." },
          dev: { type: "boolean", description: "Add as devDependency. Default false." },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "db_migration",
      description:
        "Create a Supabase SQL migration file (CREATE TABLE, ALTER TABLE, RLS policies, triggers, functions). The migration is saved as a timestamped file under supabase/migrations/ and applied by the build pipeline. ALWAYS include RLS policies for user-scoped tables. Never use this for data SELECT/INSERT — only for schema changes.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Short snake_case name, e.g. 'create_notes_table'" },
          sql: { type: "string", description: "Full SQL statements (CREATE TABLE / ALTER / policies / triggers)" },
          description: { type: "string", description: "Plain-English summary of what this migration does (1-2 sentences)" },
        },
        required: ["name", "sql"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "deploy_edge_function",
      description:
        "Create or replace a Supabase Edge Function (Deno). Saves the file at supabase/functions/<name>/index.ts where the build pipeline picks it up for deployment. Use for backend logic: AI gateway calls, webhooks, third-party API integration, server-side validation. The function receives HTTP requests; always include CORS headers.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Function name (kebab-case), e.g. 'send-email'" },
          code: { type: "string", description: "Complete Deno TypeScript source for the function (full file contents)" },
          verify_jwt: { type: "boolean", description: "Require Supabase JWT to invoke (default true). Set false for public webhooks." },
        },
        required: ["name", "code"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_snippet",
      description:
        "Fetch the FULL TSX code of one premium reference snippet by exact name. The iter-0 system prompt only lists snippet names + why (to save tokens) — call this when you're ready to adapt a specific snippet into a component. Returns code + required imports (framer-motion, lucide icons). Adapt: rename, swap palette, wire to real props. Never copy verbatim.",
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Exact snippet name from the references list (e.g. 'Sticky mini-player with scrub bar')",
          },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description:
        "Search the web for up-to-date information: library docs, API changes, error solutions, npm package details. Returns a list of titles + URLs + short snippets. Use BEFORE adding an unfamiliar dependency or implementing an integration you're not sure about. Then call fetch_url on the most promising result for the full content.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query (be specific, include library/version)" },
          limit: { type: "number", description: "Max results (default 5, max 10)" },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description:
        "Fetch the text content of a public URL (docs page, README, API spec). Returns the body as plain text (HTML stripped, max ~8000 chars). Use after web_search to read the actual documentation before coding. Never use for private/auth-required URLs.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Full https:// URL" },
        },
        required: ["url"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "lookup_npm_package",
      description:
        "Look up a package on the npm registry. Returns the latest version, description, homepage, repository, license, and a link to the README. Use BEFORE asking the user to install a dependency, to verify the package actually exists, see what it does, and confirm the latest version. Much more reliable than web_search for package metadata.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Exact npm package name (e.g. 'zod', '@tanstack/react-query')" },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_attachment",
      description:
        "List or read the user's chat attachments for this turn. Without arguments, returns a list of all attachments (name, kind, size). Pass `name` to read the full text content of a specific text/code attachment. Images are already injected into your view at the top of this conversation — you can REFERENCE them directly (e.g. 'the screenshot you shared'); use this tool only for text/code/PDF/document files.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Optional: attachment name to read in full. Omit to list all." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_network_requests",
      description:
        "Read recent network/API request failures captured from the user's live preview (4xx/5xx, CORS errors, fetch failures). Use when the user reports a feature is broken or data isn't loading — this shows real failed requests with status codes and URLs.",
      parameters: {
        type: "object",
        properties: {
          limit: { type: "number", description: "Max entries (default 20, max 50)" },
          status_filter: { type: "string", description: "Optional: 'errors' (4xx/5xx only) or 'all' (default 'errors')" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_secrets",
      description:
        "List the NAMES of secrets already configured for this project (Supabase Edge Function secrets). Returns names only — never values, for security. Use BEFORE asking the user to add an API key, to check if they already have it. Common names: STRIPE_SECRET_KEY, OPENAI_API_KEY, RESEND_API_KEY, LOVABLE_API_KEY.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_image",
      description:
        "Generate an image asset (PNG) using AI from a text prompt. Saves the file in the project (default /public/) so it can be referenced as a static asset. Use for placeholder images, hero visuals, icons, illustrations. The image is generated via Lovable AI Gateway (google/gemini-3-flash-image-preview).",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string", description: "Detailed description of the image (subject, style, colors, mood)" },
          path: { type: "string", description: "Where to save (e.g. '/public/hero.png' or '/src/assets/logo.png')" },
        },
        required: ["prompt", "path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_edge_function_logs",
      description:
        "Fetch recent execution logs for a deployed Supabase Edge Function (errors, console.log output, runtime crashes). Use to debug WHY an edge function call from the frontend failed — pair with read_network_requests which shows the failed HTTP call, then this to see what happened server-side.",
      parameters: {
        type: "object",
        properties: {
          function_name: { type: "string", description: "Edge function name (kebab-case, e.g. 'send-email')" },
          limit: { type: "number", description: "Max log lines (default 30, max 100)" },
        },
        required: ["function_name"],
        additionalProperties: false,
      },
    },
  },
  // ── Database introspection & query tools (Phase 5) ────────────────────
  {
    type: "function",
    function: {
      name: "list_tables",
      description:
        "List all tables in the user's linked Supabase project (public schema) with column names, types, RLS-enabled flag, and row count. Reads from the cached schema snapshot — fast, no SQL roundtrip. Use BEFORE writing migrations or queries to understand existing schema. Returns empty list if Supabase isn't linked yet.",
      parameters: {
        type: "object",
        properties: {
          include_columns: { type: "boolean", description: "Include column details (default true)" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "introspect_schema",
      description:
        "Live schema introspection — runs SELECT queries against information_schema and pg_catalog to fetch tables, columns, indexes, RLS policies, foreign keys, or triggers. More accurate than list_tables (no cache lag). Use `target` to pick what to inspect. Returns structured rows.",
      parameters: {
        type: "object",
        properties: {
          target: {
            type: "string",
            enum: ["tables", "columns", "policies", "indexes", "foreign_keys", "triggers", "functions"],
            description: "What to introspect",
          },
          table_name: { type: "string", description: "Optional: filter to a specific table (public schema)" },
        },
        required: ["target"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_query",
      description:
        "Run a read-only SELECT query against the user's linked Supabase database. SELECT statements only — INSERT/UPDATE/DELETE/DDL are rejected. Use for inspecting data when debugging (e.g. `SELECT * FROM orders WHERE status='pending' LIMIT 10`). Reserved schemas (auth, storage, etc.) are blocked. Returns rows or an error.",
      parameters: {
        type: "object",
        properties: {
          sql: { type: "string", description: "A single SELECT statement. No semicolons except a trailing one." },
          limit: { type: "number", description: "Optional row cap (default 100, max 1000) — appended automatically if missing" },
        },
        required: ["sql"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "suggest_rls_policy",
      description:
        "Generate a vetted RLS policy template for a table based on the access pattern. Returns ready-to-paste SQL (CREATE POLICY ...) following project conventions: `auth.uid() = user_id` for user-scoped data, `has_role(auth.uid(), 'admin')` for admin overrides, security-definer functions for cross-table checks (avoids recursion). Use BEFORE writing a migration that creates a new table.",
      parameters: {
        type: "object",
        properties: {
          table_name: { type: "string", description: "Target table name (public schema)" },
          pattern: {
            type: "string",
            enum: ["user_owned", "user_owned_admin_override", "public_read_admin_write", "admin_only", "authenticated_read"],
            description: "Access pattern: user_owned = each user only sees/edits own rows; user_owned_admin_override = same + admins see all; public_read_admin_write = anyone reads, only admins write; admin_only = admins only; authenticated_read = any logged-in user reads, only admins write.",
          },
          user_id_column: { type: "string", description: "Column that holds the owning user's auth.uid (default 'user_id'). Only relevant for user_owned patterns." },
        },
        required: ["table_name", "pattern"],
        additionalProperties: false,
      },
    },
  },
  // ── Phase 6: Backend awareness — secret management & function ops ─────
  {
    type: "function",
    function: {
      name: "request_secret",
      description:
        "Ask the user to add or update a secret (API key, token) for an integration. NEVER includes the value — emits a UI banner the user clicks to enter it securely. Use BEFORE calling list_secrets confirms the key is missing AND the user clearly wants this integration. After this call returns, the agent loop pauses; the user is prompted out-of-band, and on resume the secret will be present in list_secrets.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Secret env-var name (UPPER_SNAKE_CASE), e.g. 'STRIPE_SECRET_KEY'" },
          purpose: { type: "string", description: "1-line plain-English reason shown to the user, e.g. 'Required to charge customers via Stripe.'" },
          docs_url: { type: "string", description: "Optional URL where the user can find this secret in the provider's dashboard" },
        },
        required: ["name", "purpose"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_secret",
      description:
        "Delete a user-managed secret. Use ONLY when the user explicitly asks to remove an integration (e.g. 'remove Stripe', 'I no longer use Resend'). Refuses to delete platform-managed secrets (LOVABLE_*, SUPABASE_*).",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Secret env-var name to delete" },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_edge_functions",
      description:
        "List all edge functions in the project (deployed or pending) with their file paths. Use to see what backend functions exist before adding/modifying one — avoids accidental name collisions.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "invoke_edge_function",
      description:
        "Invoke a deployed Supabase Edge Function with a JSON body and return the response (status, body). Use AFTER deploy_edge_function to verify it works end-to-end. Auth is forwarded automatically (the user's JWT). Returns parsed JSON when possible, otherwise raw text. Times out after 15s.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Function name (kebab-case)" },
          method: { type: "string", description: "HTTP method (default POST). One of GET, POST, PUT, DELETE, PATCH." },
          body: { type: "object", description: "Optional JSON body for POST/PUT/PATCH" },
          query: { type: "object", description: "Optional query string params, e.g. {id:'123'}" },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
];

// Re-export under a typed alias too, in case future code wants stricter typing.
export type { ToolSchema as Tool };
