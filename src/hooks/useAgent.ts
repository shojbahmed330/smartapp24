import { useChat } from "@ai-sdk/react";
import { useMemo } from "react";
import { toast } from "sonner";
import { createAgentTransport } from "@/lib/agent/transport";

export function useAgent(projectId: string, initialMessages: any[] = []) {
  const transport = useMemo(() => createAgentTransport(projectId), [projectId]);
  return useChat({
    id: projectId,
    transport: transport as any,
    messages: initialMessages as any,
    onError: (err: any) => {
      // Surface insufficient-credit (HTTP 402) with a helpful CTA.
      const msg = String(err?.message ?? err ?? "");
      const isCreditError =
        msg.includes("insufficient_credits") ||
        msg.includes("402") ||
        /out of credits/i.test(msg);
      if (isCreditError) {
        toast.error("Out of credits", {
          description: "Top up to keep building.",
          action: { label: "Top up", onClick: () => { window.location.href = "/shop"; } },
        });
      } else {
        toast.error(msg || "Agent run failed");
      }
    },
  } as any);
}
