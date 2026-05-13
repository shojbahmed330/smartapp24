import type { UIMessage } from "npm:ai@5.0.26";
import { compactToolInput, compactToolOutput } from "../agent/compact.ts";

function compressToolOutput(output: any): { value: any; compressed: boolean } {
  if (output == null) return { value: output, compressed: false };
  const next = compactToolOutput(output);
  return { value: next, compressed: next !== output };
}

function compressToolInput(input: any): { value: any; compressed: boolean } {
  if (input == null) return { value: input, compressed: false };
  const next = compactToolInput(input);
  return { value: next, compressed: next !== input };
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