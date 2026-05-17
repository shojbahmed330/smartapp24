import { useCallback, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type Status = "idle" | "generating" | "preview" | "error";

export interface DesignModeState {
  status: Status;
  html: string | null;
  prompt: string | null;
  error: string | null;
}

export function useDesignMode() {
  const [state, setState] = useState<DesignModeState>({
    status: "idle",
    html: null,
    prompt: null,
    error: null,
  });

  const generate = useCallback(async (prompt: string) => {
    setState({ status: "generating", html: null, prompt, error: null });
    try {
      const { data, error } = await supabase.functions.invoke("design-prototype", {
        body: { prompt },
      });
      if (error) throw error;
      if (!data?.html) throw new Error("No HTML returned");
      setState({ status: "preview", html: data.html, prompt, error: null });
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      setState({ status: "error", html: null, prompt, error: msg });
      toast.error("Design preview failed", { description: msg });
    }
  }, []);

  const regenerate = useCallback(async () => {
    if (!state.prompt) return;
    await generate(state.prompt);
  }, [state.prompt, generate]);

  const dismiss = useCallback(() => {
    setState({ status: "idle", html: null, prompt: null, error: null });
  }, []);

  /** Build the enriched prompt to send to the main agent after approval. */
  const buildAgentPrompt = useCallback((): string | null => {
    if (!state.prompt || !state.html) return null;
    return [
      state.prompt,
      "",
      "---",
      "DESIGN REFERENCE (approved by user) — implement React + Tailwind UI that matches this prototype's layout, color palette, typography, spacing, and overall feel as closely as possible. Wire up real backend persistence with Lovable Cloud (Supabase). The HTML below is mobile-first (390px); make your React version responsive.",
      "",
      "```html",
      state.html,
      "```",
    ].join("\n");
  }, [state.prompt, state.html]);

  return { state, generate, regenerate, dismiss, buildAgentPrompt };
}
