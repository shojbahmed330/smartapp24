// Captures the Sandpack preview iframe content as a PNG data URL and posts
// it to the `visual-review` edge function for vision-model review.
//
// Two modes:
//  - runVisualReview()  → advisory issues only (manual button)
//  - scoreVisualReview() → 0-50 rubric score + polishPrompt (auto-loop)

import html2canvas from "html2canvas";
import { supabase } from "@/integrations/supabase/client";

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
