// Cross-device sync — subscribes to chat_messages + project_files realtime
// streams for the current project, so opening the same project on a second
// device automatically refreshes when the first device sends a message,
// runs the agent, or saves a file.
//
// Usage:
//   useCrossDeviceSync(projectId, () => qc.invalidateQueries(['messages', projectId]));

import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

export function useCrossDeviceSync(
  projectId: string | null | undefined,
  onChange: (kind: "message" | "file" | "plan") => void,
) {
  useEffect(() => {
    if (!projectId) return;
    const channel = supabase
      .channel(`sync:${projectId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "chat_messages", filter: `project_id=eq.${projectId}` },
        () => onChange("message"),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_files", filter: `project_id=eq.${projectId}` },
        () => onChange("file"),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_plans", filter: `project_id=eq.${projectId}` },
        () => onChange("plan"),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [projectId, onChange]);
}
