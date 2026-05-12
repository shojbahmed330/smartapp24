import type { UIMessage } from "npm:ai@5.0.26";

const MAX_TOOL_CHARS = 320;

function compactValue(value: any, max = MAX_TOOL_CHARS): any {
  if (value == null) return value;
  if (typeof value === "string") return value.length > max ? `${value.slice(0, max)}…` : value;
  if (Array.isArray(value)) return value.slice(0, 8).map((v) => compactValue(v, Math.max(80, Math.floor(max / 3))));
  if (typeof value !== "object") return value;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value).slice(0, 12)) {
    out[k] = compactValue(v, Math.max(80, Math.floor(max / 3)));
  }
  return out;
}

function compressToolOutput(output: any): { value: any; compressed: boolean } {
  if (output == null) return { value: output, compressed: false };
  if (typeof output === "string") {
    if (output.length <= MAX_TOOL_CHARS) return { value: output, compressed: false };
    const lines = output.split("\n");
    return {
      value: `${lines.slice(0, 12).join("\n").slice(0, MAX_TOOL_CHARS)}\n… [truncated — original ${output.length} chars / ${lines.length} lines]`,
      compressed: true,
    };
  }
  try {
    const json = JSON.stringify(output);
    if (json.length <= MAX_TOOL_CHARS) return { value: output, compressed: false };
    const meta: Record<string, any> = {};
    for (const k of ["ok", "status", "success", "error", "errorCount", "exitCode", "path", "count", "iteration", "repeated", "hint"]) {
      if (k in output) meta[k] = output[k];
    }
    if (Array.isArray(output.errors)) meta.errors = compactValue(output.errors.slice(0, 3));
    if (Array.isArray(output.entries)) meta.entries = compactValue(output.entries.slice(0, 20));
    if (typeof output.content === "string") meta.content_preview = compactValue(output.content);
    return { value: { ...meta, _truncated: true, _originalChars: json.length }, compressed: true };
  } catch {
    return { value: output, compressed: false };
  }
}

function compressToolInput(input: any): { value: any; compressed: boolean } {
  if (input == null) return { value: input, compressed: false };
  const raw = typeof input === "string" ? input : JSON.stringify(input);
  if (raw.length <= MAX_TOOL_CHARS) return { value: input, compressed: false };
  if (typeof input !== "object" || Array.isArray(input)) return { value: compactValue(input), compressed: true };
  const meta: Record<string, any> = {};
  for (const k of ["path", "command", "query", "name", "pattern", "packages", "timeout_sec"]) {
    if (k in input) meta[k] = compactValue(input[k]);
  }
  for (const k of ["content", "old_string", "new_string", "replacement", "spec_content"]) {
    if (typeof input[k] === "string") meta[`${k}_preview`] = compactValue(input[k]);
  }
  return { value: { ...meta, _truncatedInput: true, _originalChars: raw.length }, compressed: true };
}

export function compressOldToolResults(messages: UIMessage[], verbatimTail = 1): { messages: UIMessage[]; compressedCount: number } {
  if (messages.length <= verbatimTail) return { messages, compressedCount: 0 };
  const cutoff = messages.length - verbatimTail;
  let compressedCount = 0;
  const out = messages.map((msg, idx) => {
    if (idx >= cutoff) return msg;
    const parts = (msg as any).parts;
    if (!Array.isArray(parts)) return msg;
    let touched = false;
    const newParts = parts.map((p: any) => {
      if (!p || typeof p !== "object" || !p.type?.startsWith?.("tool-")) return p;
      let next = p;
      if (p.input !== undefined) {
        const r = compressToolInput(p.input);
        if (r.compressed) { touched = true; compressedCount++; next = { ...next, input: r.value }; }
      }
      if (p.output !== undefined) {
        const r = compressToolOutput(p.output);
        if (r.compressed) { touched = true; compressedCount++; next = { ...next, output: r.value }; }
      }
      return next;
    });
    return touched ? { ...(msg as any), parts: newParts } : msg;
  });
  return { messages: out, compressedCount };
}