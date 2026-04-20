// Real AI service powered by Lovable AI Gateway via edge function.
import { supabase } from "@/integrations/supabase/client";
import type { ChatMode, ProjectPlan, ProjectFile } from "./store";

export type AIResponse = {
  text: string;
  plan?: ProjectPlan;
  files?: ProjectFile[];
  error?: string;
};

export async function callAI(
  mode: ChatMode,
  userMessage: string,
  context: { plan?: ProjectPlan | null; files?: ProjectFile[] } = {}
): Promise<AIResponse> {
  const { data, error } = await supabase.functions.invoke("ai-chat", {
    body: {
      mode,
      userMessage,
      plan: context.plan ?? null,
      files: context.files ?? [],
    },
  });

  if (error) {
    const msg = error.message || "AI request failed";
    return { text: `⚠️ ${msg}`, error: msg };
  }
  if (data?.error) {
    return { text: `⚠️ ${data.error}`, error: data.error };
  }

  const files: ProjectFile[] | undefined = data?.files?.map((f: any) => ({
    path: f.path,
    content: f.content,
    updatedAt: Date.now(),
  }));

  return {
    text: data?.text || "Done.",
    plan: data?.plan,
    files,
  };
}
