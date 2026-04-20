// Pre-validates AI-generated TSX/TS code by parsing with Babel.
// Returns null on success, or a structured error message on failure.
// We use the standalone Babel parser via esm.sh for Deno compatibility.

import * as parser from "https://esm.sh/@babel/parser@7.24.7";

export type ValidationError = {
  message: string;       // human-readable error
  line?: number;
  column?: number;
  snippet?: string;      // ~3 lines of code around the error
};

const PARSER_PLUGINS: any[] = ["jsx", "typescript"];

export function validateCode(path: string, content: string): ValidationError | null {
  // Skip non-code files
  if (!/\.(tsx?|jsx?)$/.test(path)) return null;
  if (!content || content.trim().length === 0) {
    return { message: "File is empty." };
  }

  try {
    parser.parse(content, {
      sourceType: "module",
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
      errorRecovery: false,
      plugins: PARSER_PLUGINS,
    });
    return null;
  } catch (e: any) {
    const loc = e?.loc;
    const line: number | undefined = loc?.line;
    const column: number | undefined = loc?.column;
    let snippet = "";
    if (typeof line === "number") {
      const lines = content.split("\n");
      const start = Math.max(0, line - 3);
      const end = Math.min(lines.length, line + 2);
      snippet = lines
        .slice(start, end)
        .map((ln, i) => {
          const n = start + i + 1;
          const marker = n === line ? ">>" : "  ";
          return `${marker} ${String(n).padStart(4)} | ${ln}`;
        })
        .join("\n");
    }
    return {
      message: e?.message || "Syntax error",
      line,
      column,
      snippet,
    };
  }
}
