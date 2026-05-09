import { DefaultChatTransport } from "ai";
import { supabase } from "@/integrations/supabase/client";

const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/agent`;

export function createAgentTransport(projectId: string) {
  return new DefaultChatTransport({
    api: FN_URL,
    prepareSendMessagesRequest: async ({ messages }) => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      return {
        body: { projectId, messages },
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      };
    },
  });
}
