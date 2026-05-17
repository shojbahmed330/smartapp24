import { useCallback, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type Status = "idle" | "generating" | "preview" | "saving" | "error";

export interface DesignModeState {
  status: Status;
  html: string | null;
  prompt: string | null;
  error: string | null;
}

export function useDesignMode(projectId: string) {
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

  /**
   * Save HTML to design_references and return a slim agent prompt that
   * does NOT inline the HTML. Agent fetches it once via get_design_reference tool.
   */
  const approveAndBuildPrompt = useCallback(async (): Promise<string | null> => {
    if (!state.prompt || !state.html) return null;
    setState((s) => ({ ...s, status: "saving" }));
    try {
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData?.user?.id;
      if (!uid) throw new Error("Not authenticated");

      // Upsert: one design ref per project (overwrite if user regenerated)
      const { error } = await supabase
        .from("design_references")
        .upsert(
          {
            project_id: projectId,
            user_id: uid,
            prompt: state.prompt,
            html: state.html,
            model: "anthropic/claude-opus-4.7",
          },
          { onConflict: "project_id" },
        );
      if (error) throw error;

      const slimPrompt = [
        state.prompt,
        "",
        "📐 [Design reference attached]",
        "I've approved a mobile HTML prototype for this project. Before writing any UI code, call the `get_design_reference` tool ONCE to fetch it, then match its layout, color palette, typography, spacing, and component structure as closely as possible while implementing in React + Tailwind. Make the React version responsive (the reference is mobile-first 390px). Wire up real backend persistence with Lovable Cloud.",
      ].join("\n");

      setState({ status: "idle", html: null, prompt: null, error: null });
      return slimPrompt;
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      setState((s) => ({ ...s, status: "error", error: msg }));
      toast.error("Couldn't save design reference", { description: msg });
      return null;
    }
  }, [projectId, state.prompt, state.html]);

  return { state, generate, regenerate, dismiss, approveAndBuildPrompt };
}
