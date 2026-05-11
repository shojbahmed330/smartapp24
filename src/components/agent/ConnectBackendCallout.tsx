import { useState } from "react";
import { Database, Loader2 } from "lucide-react";
import { useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useSupabaseIntegration } from "@/hooks/useSupabaseIntegration";
import { toast } from "@/hooks/use-toast";

/**
 * Rendered inside an assistant message when the agent emits the
 * `[[supabase-connect]]` token. Clicking starts the OAuth flow that links a
 * Supabase project to the current Lovable project, then the user can re-prompt
 * and the agent will scaffold the full backend.
 */
export const ConnectBackendCallout = () => {
  const params = useParams();
  const projectId = (params as any).projectId ?? (params as any).id ?? "";
  const { connection, link, startConnect, listSupabaseProjects, linkProject } =
    useSupabaseIntegration(projectId);
  const [busy, setBusy] = useState(false);

  if (link) return null; // already connected — hide

  const handleClick = async () => {
    setBusy(true);
    try {
      if (!connection) {
        await startConnect(window.location.pathname);
      }
      // After connection, prompt the user to pick a project.
      const { projects } = await listSupabaseProjects();
      if (!projects?.length) {
        toast({
          title: "No backend projects found",
          description: "Create one in your Cloud account, then click Connect again.",
        });
        return;
      }
      // Auto-link the first project if only one exists; otherwise just open the OAuth result
      // and let the user choose via the existing Cloud panel UI.
      if (projects.length === 1) {
        const p = projects[0];
        await linkProject({
          supabase_project_ref: p.id,
          supabase_project_name: p.name,
          supabase_org_id: p.organization_id,
          supabase_region: p.region,
        });
        toast({ title: "Backend connected", description: `Linked to ${p.name}. Send your prompt again to scaffold.` });
      } else {
        toast({
          title: "Backend account connected",
          description: "Open the Cloud panel (top-right) to pick which project to link.",
        });
      }
    } catch (e: any) {
      toast({
        title: "Connection failed",
        description: e?.message ?? "Try again from the Cloud panel.",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="my-3 rounded-xl border border-primary/30 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
      <div className="flex-1 min-w-0">
        <div className="font-medium text-sm flex items-center gap-2">
          <Database className="h-4 w-4 text-primary" />
          Connect a backend to continue
        </div>
        <div className="text-xs text-muted-foreground mt-0.5">
          Required for real auth, admin panel, products, orders & image upload.
        </div>
      </div>
      <Button onClick={handleClick} disabled={busy} size="sm" className="active:scale-95 shrink-0">
        {busy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
        {connection ? "Pick a project" : "Connect backend"}
      </Button>
    </div>
  );
};
