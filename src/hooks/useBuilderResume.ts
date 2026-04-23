// Helpers to detect "resume / continue" prompts and rewrite them with full
// context (real files, broken placeholders, recent generation log) so the
// LLM keeps the SAME app instead of re-planning a new one.
//
// Extracted from Builder.tsx to keep the page slim. Pure functions — no React,
// no side effects — so they're trivial to unit test.

import type { Project, ProjectFile } from "@/lib/store";

export const isGeneratedFallbackContent = (content: string | null | undefined): boolean => {
  const text = String(content ?? "");
  return /Generator hit an error on App\.tsx|placeholder · retry to generate|Placeholder — generation failed|Ask the AI to "fix [^"]+" to retry|baseline shell|App ready/i.test(
    text,
  );
};

const RESUME_RE =
  /\b(resume|continue|keep going|pick up where|where you stopped|finish|complete)\b|continue from where|next theke|start koro|suru koro|shuru koro|theke\s+(?:suru|shuru)\s+koro|(?:jei|je|jey|jekhane|jeikhane).*?(?:ses|shesh).*?(?:korcho|korecho|hoise|hoyeche)/i;

export function normalizeResumePrompt(
  text: string,
  snapshot: Project | null,
  recentGenerationLogOverride?: string,
): string {
  if (!snapshot?.files.length) return text;
  if (!RESUME_RE.test(text)) return text;

  const realFiles = snapshot.files
    .filter((file) => !isGeneratedFallbackContent(file.content))
    .map((file) => file.path);
  const placeholders = snapshot.files
    .filter((file) => isGeneratedFallbackContent(file.content))
    .map((file) => file.path);
  const recentGenerationLog =
    recentGenerationLogOverride?.slice(-3500) ||
    [...snapshot.messages]
      .reverse()
      .find(
        (message) =>
          message.role === "assistant" &&
          /(Will create|Will patch|Writing|Patching|Chunk|Syntax error|Skipped|Generated)/i.test(
            message.content,
          ),
      )
      ?.content.slice(-3500);

  return `${text}

---
**RESUME REQUEST**
Continue the SAME existing app. Do NOT create a new plan. Do NOT rewrite these completed files:
${realFiles.length ? realFiles.map((path) => `- ${path}`).join("\n") : "- (none yet)"}

Regenerate placeholder/broken files first, then add only truly missing files:
${placeholders.length ? placeholders.map((path) => `- ${path}`).join("\n") : "- (none detected)"}
${
  recentGenerationLog
    ? `\nRecent generation log — use this to continue from the exact last unfinished file, not to re-plan:\n\`\`\`\n${recentGenerationLog}\n\`\`\``
    : ""
}

Keep the original app idea and continue from the next unfinished file.`;
}

export function buildAutoResumePrompt(
  originalText: string,
  statusLog: string,
  latestProject: Project | null,
  newFiles: ProjectFile[] = [],
  lastBuildIntent = "",
): string {
  if (!latestProject) return originalText;
  const baseIntent = /^(continue|resume|keep going|finish|complete)$/i.test(originalText.trim())
    ? lastBuildIntent || originalText
    : originalText;

  const mergedFiles = new Map<string, ProjectFile>();
  for (const file of latestProject.files) mergedFiles.set(file.path, file);
  for (const file of newFiles) mergedFiles.set(file.path, file);

  const snapshot: Project = {
    ...latestProject,
    files: Array.from(mergedFiles.values()),
  };

  return normalizeResumePrompt(
    `${baseIntent}\n\nContinue from where you stopped. Do NOT start over, switch app domain, or create a different file plan.`,
    snapshot,
    statusLog,
  );
}

export function mergeProjectSnapshot(
  snapshot: Project | null | undefined,
  extraFiles: ProjectFile[] = [],
): Project | null {
  if (!snapshot) return null;
  if (extraFiles.length === 0) return snapshot;

  const mergedFiles = new Map(snapshot.files.map((file) => [file.path, file]));
  for (const file of extraFiles) mergedFiles.set(file.path, file);

  return {
    ...snapshot,
    files: Array.from(mergedFiles.values()),
  };
}
