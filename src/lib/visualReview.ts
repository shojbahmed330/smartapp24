// Captures the Sandpack preview iframe content as a PNG data URL and posts
// it to the `visual-review` edge function for vision-model review.
// Use from PreviewPanel: import { runVisualReview } from "@/lib/visualReview";
//
// Note: Sandpack runs in a same-origin sandboxed iframe in dev/preview, so
// html2canvas can read its document. If cross-origin, falls back to capturing
// the iframe wrapper element only.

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
