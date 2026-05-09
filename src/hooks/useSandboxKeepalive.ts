import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Keeps the Daytona sandbox warm while the builder tab is open.
 * - Wakes immediately on mount (covers cold-start after idle stop).
 * - Heartbeats every 5 min while the tab is visible so Daytona's
 *   auto-stop timer keeps resetting.
 */
export function useSandboxKeepalive(projectId: string | null | undefined) {
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;

    const ping = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      try {
        await supabase.functions.invoke("wake-sandbox", { body: { project_id: projectId } });
      } catch {
        /* best-effort — silent */
      }
    };

    void ping();
    const id = window.setInterval(ping, 5 * 60 * 1000);
    const onVis = () => { if (document.visibilityState === "visible") void ping(); };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [projectId]);
}
