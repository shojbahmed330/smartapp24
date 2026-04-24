// Auto-heal pipeline for the live preview.
// Listens for `preview-error` window events, extracts the most likely culprit
// file from the stack, and asks the AI for a surgical fix (max 3 attempts).
//
// Extracted from Builder.tsx so the page only wires it up via a single hook.

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { Project, ProjectFile } from "@/lib/store";

const MAX_HEAL_ATTEMPTS = 3;

type Culprit = { path: string | null; line: number | null; column: number | null };

export function extractCulprit(text: string, files: ProjectFile[]): Culprit {
  if (!text) return { path: null, line: null, column: null };
  const paths = files.map((f) => f.path);
  let bestMatch: Culprit | null = null;
  for (const p of paths) {
    const needle = p.replace(/^\//, "");
    const idx = text.indexOf(needle);
    if (idx === -1) continue;
    const tail = text.slice(idx + needle.length, idx + needle.length + 32);
    const m = tail.match(/^:(\d+)(?::(\d+))?/);
    const line = m ? parseInt(m[1], 10) : null;
    const column = m && m[2] ? parseInt(m[2], 10) : null;
    bestMatch = { path: p, line, column };
  }
  const compStackRe = /\(at\s+([^\s:)]+):(\d+)(?::(\d+))?\)/g;
  let m: RegExpExecArray | null;
  while ((m = compStackRe.exec(text))) {
    const fileName = m[1];
    const matchPath = paths.find((p) => p.endsWith(fileName) || p.endsWith("/" + fileName));
    if (matchPath) {
      bestMatch = {
        path: matchPath,
        line: parseInt(m[2], 10),
        column: m[3] ? parseInt(m[3], 10) : null,
      };
    }
  }
  return bestMatch ?? { path: null, line: null, column: null };
}

export function buildCodeWindow(file: ProjectFile, line: number | null): string {
  if (!line) return "";
  const lines = file.content.split("\n");
  const start = Math.max(1, line - 6);
  const end = Math.min(lines.length, line + 6);
  return lines
    .slice(start - 1, end)
    .map((ln, i) => {
      const n = start + i;
      const marker = n === line ? ">>" : "  ";
      return `${marker} ${String(n).padStart(4)} | ${ln}`;
    })
    .join("\n");
}

export function useBuilderHeal({
  project,
  loading,
  onHealPrompt,
}: {
  project: Project | null;
  loading: boolean;
  onHealPrompt: (prompt: string) => Promise<void>;
}) {
  const healAttemptsRef = useRef(0);
  const lastHealedErrorRef = useRef<string>("");
  const healHistoryRef = useRef<string[]>([]);

  const resetHeal = () => {
    healAttemptsRef.current = 0;
    lastHealedErrorRef.current = "";
    healHistoryRef.current = [];
  };

  useEffect(() => {
    const handler = async (event: Event) => {
      const raw = (event as CustomEvent<any>).detail;
      const message = typeof raw === "string" ? raw : String(raw?.message ?? "");
      const stack = typeof raw === "string" ? raw : String(raw?.stack ?? "");
      const componentStack = typeof raw === "string" ? "" : String(raw?.componentStack ?? "");
      const detailKey = `${message}|${stack.slice(0, 200)}`;
      if (!message && !stack) return;
      if (!project || loading) return;
      if (detailKey === lastHealedErrorRef.current) return;

      if (healAttemptsRef.current >= MAX_HEAL_ATTEMPTS) {
        const culprit = extractCulprit(stack + "\n" + componentStack, project.files);
        toast.error(
          culprit.path
            ? `Auto-heal stopped after ${MAX_HEAL_ATTEMPTS} attempts — kept ${culprit.path.split("/").pop()} unchanged.`
            : `Auto-heal stopped after ${MAX_HEAL_ATTEMPTS} attempts — kept existing files unchanged.`,
        );
        lastHealedErrorRef.current = detailKey;
        return;
      }

      lastHealedErrorRef.current = detailKey;
      healAttemptsRef.current += 1;
      healHistoryRef.current.push(message);

      const culprit = extractCulprit(stack + "\n" + componentStack, project.files);
      const culpritFile = culprit.path ? project.files.find((f) => f.path === culprit.path) : null;
      const codeWindow = culpritFile ? buildCodeWindow(culpritFile, culprit.line) : "";
      const previousAttempts =
        healHistoryRef.current.length > 1
          ? `\n\n═══ PREVIOUS HEAL ATTEMPTS (do NOT repeat the same fix) ═══\n${healHistoryRef.current
              .slice(0, -1)
              .map((msg, i) => `Attempt ${i + 1}: ${msg}`)
              .join("\n")}`
          : "";

      const trimmedStack = stack.length > 1500 ? stack.slice(0, 1500) + "…" : stack;
      const trimmedCompStack =
        componentStack.length > 800 ? componentStack.slice(0, 800) + "…" : componentStack;
      const targetBlock = culprit.path
        ? `\n\n═══ SUSPECTED CULPRIT ═══\nFile: ${culprit.path}\nLine: ${culprit.line ?? "?"} (col ${culprit.column ?? "?"})\n${codeWindow ? `\nCode window (>> marks the suspected line):\n${codeWindow}` : ""}\n\nFix ONLY this file. Do NOT touch any other file. Do NOT re-plan the project.`
        : `\n\n(Could not pinpoint the culprit file from the stack — fix the most likely file based on the error message.)`;

      toast.info(
        `Auto-fixing preview error (attempt ${healAttemptsRef.current}/${MAX_HEAL_ATTEMPTS})${
          culprit.path ? ` — ${culprit.path.split("/").pop()}` : ""
        }…`,
      );

      const prompt = `The live preview crashed with a runtime error. Apply a SURGICAL fix to the suspected file only.\n\n═══ ERROR MESSAGE ═══\n${message || "(no message)"}\n\n═══ STACK TRACE ═══\n${trimmedStack || "(no stack)"}${trimmedCompStack ? `\n\n═══ REACT COMPONENT STACK ═══\n${trimmedCompStack}` : ""}${targetBlock}${previousAttempts}\n\nRules:\n- Edit ONLY the suspected file (or at most one closely-related file).\n- Add optional chaining / default values to fix the runtime crash.\n- Do NOT change unrelated logic or styling.\n- Do NOT re-plan the project.`;

      await onHealPrompt(prompt);
    };

    window.addEventListener("preview-error", handler as EventListener);
    return () => window.removeEventListener("preview-error", handler as EventListener);
  }, [loading, project, onHealPrompt]);

  return { resetHeal };
}
