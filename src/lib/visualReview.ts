// Captures the Sandpack preview iframe content as a PNG data URL and posts
// it to the `visual-review` edge function for vision-model review.
//
// Two modes:
//  - runVisualReview()  → advisory issues only (manual button)
//  - scoreVisualReview() → 0-50 rubric score + polishPrompt (auto-loop)

import html2canvas from "html2canvas";
import { supabase } from "@/integrations/supabase/client";

// ─── Module-level registry so the agent hook can find the live preview ───
// PreviewPanel registers its wrapper + ready state; consumers (auto-polish loop)
// read it without needing prop drilling through the page.
type PreviewRegistration = {
  element: HTMLElement | null;
  isReady: boolean;
};
const previewRegistry: PreviewRegistration = { element: null, isReady: false };

export function registerPreviewElement(el: HTMLElement | null) {
  previewRegistry.element = el;
}
export function setPreviewReady(ready: boolean) {
  previewRegistry.isReady = ready;
}
export function getPreviewElement(): HTMLElement | null {
  return previewRegistry.isReady ? previewRegistry.element : null;
}

// Wait up to `timeoutMs` for the preview to be both registered AND ready.
// Sandpack typically takes 1-3s after files are written before the iframe paints.
export async function waitForPreviewReady(timeoutMs = 8000): Promise<HTMLElement | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = getPreviewElement();
    if (el) return el;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

export type VisualIssue = {
  severity: "error" | "warn";
  message: string;
  suggestion: string;
};

export type VisualReviewResult = {
  summary: string;
  issues: VisualIssue[];
  model?: string;
  error?: string;
};

export type VisualScores = {
  hierarchy: number;
  color: number;
  layout: number;
  polish: number;
  completeness: number;
};

export type VisualScoreResult = {
  mode: "score";
  scores: VisualScores;
  total: number;          // 0-50
  max: 50;
  passed: boolean;        // total >= 35
  summary: string;
  issues: VisualIssue[];
  polishPrompt: string | null;
  model?: string;
  error?: string;
};

export async function captureElementToDataUrl(el: HTMLElement): Promise<string> {
  const canvas = await html2canvas(el, {
    backgroundColor: "#ffffff",
    scale: 1,
    logging: false,
    useCORS: true,
  });
  return canvas.toDataURL("image/png");
}

export async function runVisualReview(opts: {
  element: HTMLElement;
  appDescription?: string;
  filePaths?: string[];
}): Promise<VisualReviewResult> {
  const dataUrl = await captureElementToDataUrl(opts.element);
  const rect = opts.element.getBoundingClientRect();
  const { data, error } = await supabase.functions.invoke("visual-review", {
    body: {
      screenshot: dataUrl,
      viewportWidth: Math.round(rect.width),
      viewportHeight: Math.round(rect.height),
      appDescription: opts.appDescription,
      filePaths: opts.filePaths,
    },
  });
  if (error) return { summary: "", issues: [], error: error.message };
  return data as VisualReviewResult;
}

// Phase 2 — scoring mode. Used by the auto-polish loop after a scratch build.
export async function scoreVisualReview(opts: {
  element: HTMLElement;
  appDescription?: string;
  domainHint?: string;
}): Promise<VisualScoreResult> {
  const dataUrl = await captureElementToDataUrl(opts.element);
  const rect = opts.element.getBoundingClientRect();
  const { data, error } = await supabase.functions.invoke("visual-review", {
    body: {
      screenshot: dataUrl,
      viewportWidth: Math.round(rect.width),
      viewportHeight: Math.round(rect.height),
      appDescription: opts.appDescription,
      domainHint: opts.domainHint,
      mode: "score",
    },
  });
  if (error) {
    return {
      mode: "score",
      scores: { hierarchy: 0, color: 0, layout: 0, polish: 0, completeness: 0 },
      total: 0,
      max: 50,
      passed: false,
      summary: "",
      issues: [],
      polishPrompt: null,
      error: error.message,
    };
  }
  return data as VisualScoreResult;
}
