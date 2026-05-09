import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";

export interface AgentProjectState {
  id: string | null;
  name: string;
  initialMessages: any[];
  loading: boolean;
}

/**
 * Loads (or creates) a project row and its prior chat messages for the
 * new Daytona-backed agent. Keeps state tiny — the agent runtime owns the
 * sandbox & files.
 */
export function useAgentProject(routeId: string | undefined): AgentProjectState {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState<AgentProjectState>({
    id: null,
    name: "New chat",
    initialMessages: [],
    loading: true,
  });

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/auth", { replace: true });
      return;
    }
    let cancelled = false;

    const ensure = async () => {
      try {
        let id = routeId ?? null;
        let name = "New chat";

        if (!id) {
          const { data, error } = await supabase
            .from("projects")
            .insert({ user_id: user.id, name: "New chat" })
            .select("id, name")
            .single();
          if (error) throw error;
          id = data.id;
          name = data.name;
          navigate(`/dashboard/${id}`, { replace: true });
        } else {
          const { data, error } = await supabase
            .from("projects")
            .select("id, name, user_id")
            .eq("id", id)
            .maybeSingle();
          if (error) throw error;
          if (!data) {
            toast.error("Project not found");
            navigate("/projects", { replace: true });
            return;
          }
          name = data.name;
        }

        const { data: rows } = await supabase
          .from("chat_messages")
          .select("id, role, content, parts, created_at, status, run_id, metadata")
          .eq("project_id", id!)
          .order("created_at", { ascending: true });

        // Mark any 'running' rows older than 3 minutes as interrupted (UI-only).
        const STALE_MS = 3 * 60 * 1000;
        const now = Date.now();
        const initial = (rows ?? []).map((r: any) => {
          const isStale =
            r.status === "running" &&
            r.created_at &&
            now - new Date(r.created_at).getTime() > STALE_MS;
          return {
            id: r.id,
            role: r.role,
            metadata: r.metadata ?? undefined,
            parts:
              Array.isArray(r.parts) && r.parts.length > 0
                ? (isStale
                    ? [...r.parts, { type: "text", text: "\n\n_⏸ Run interrupted — send another message to resume._" }]
                    : r.parts)
                : [{ type: "text", text: r.content ?? "" }],
          };
        });

        if (!cancelled) {
          setState({ id, name, initialMessages: initial, loading: false });
        }
      } catch (err: any) {
        console.error("[useAgentProject]", err);
        toast.error(err?.message ?? "Could not load project");
        if (!cancelled) setState((s) => ({ ...s, loading: false }));
      }
    };

    void ensure();
    return () => {
      cancelled = true;
    };
  }, [routeId, user, authLoading, navigate]);

  return state;
}
