import { useState } from "react";
import { Database, Loader2, Check, Unplug, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSupabaseIntegration } from "@/hooks/useSupabaseIntegration";
import { toast } from "@/hooks/use-toast";

/**
 * Permanent header chip showing backend (Supabase) link status for the current
 * project. Lets the user connect / pick project / disconnect at any time —
 * independent of whether the AI agent emitted the `[[supabase-connect]]` token.
 */
export const BackendStatusButton = ({ projectId }: { projectId: string }) => {
  const {
    connection,
    link,
    loading,
    startConnect,
    listSupabaseProjects,
    linkProject,
    unlinkProject,
  } = useSupabaseIntegration(projectId);
  const [busy, setBusy] = useState(false);

  const connected = !!link;

  const handleConnect = async () => {
    setBusy(true);
    try {
      if (!connection) await startConnect(window.location.pathname);
      const { projects } = await listSupabaseProjects();
      if (!projects?.length) {
        toast({ title: "No backend projects found", description: "Create one and try again." });
        return;
      }
      if (projects.length === 1) {
        const p = projects[0];
        await linkProject({
          supabase_project_ref: p.id,
          supabase_project_name: p.name,
          supabase_org_id: p.organization_id,
          supabase_region: p.region,
        });
        toast({ title: "Backend connected", description: `Linked to ${p.name}.` });
      } else {
        // Multiple projects → show a quick picker via prompt-toast (lightweight).
        const names = projects.map((p, i) => `${i + 1}. ${p.name}`).join("\n");
        const choice = window.prompt(`Pick a backend project number:\n${names}`, "1");
        const idx = Math.max(1, Math.min(projects.length, parseInt(choice || "1", 10))) - 1;
        const p = projects[idx];
        await linkProject({
          supabase_project_ref: p.id,
          supabase_project_name: p.name,
          supabase_org_id: p.organization_id,
          supabase_region: p.region,
        });
        toast({ title: "Backend connected", description: `Linked to ${p.name}.` });
      }
    } catch (e: any) {
      toast({
        title: "Connection failed",
        description: e?.message ?? "Try again.",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    if (!confirm("Unlink the backend from this project? Existing data stays in your backend account.")) return;
    setBusy(true);
    try {
      await unlinkProject();
      toast({ title: "Backend unlinked" });
    } catch (e: any) {
      toast({ title: "Unlink failed", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2" disabled>
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      </Button>
    );
  }

  // Not connected → single click connects
  if (!connected) {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={handleConnect}
        disabled={busy}
        className="h-8 gap-1.5 px-2.5 border-primary/40 bg-primary/5 text-primary hover:bg-primary/10 active:scale-95"
        title="Connect a backend (auth, database, storage)"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Database className="h-3.5 w-3.5" />}
        <span className="text-xs font-medium hidden sm:inline">Connect backend</span>
      </Button>
    );
  }

  // Connected → status pill + dropdown
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-8 gap-1.5 px-2 active:scale-95"
          title={`Linked: ${link?.supabase_project_name}`}
        >
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
          </span>
          <Database className="h-3.5 w-3.5" />
          <span className="text-xs font-medium hidden md:inline max-w-[120px] truncate">
            {link?.supabase_project_name}
          </span>
          <ChevronDown className="h-3 w-3 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-xs">Backend</DropdownMenuLabel>
        <div className="px-2 pb-2 pt-1 text-xs">
          <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
            <Check className="h-3 w-3" /> Connected
          </div>
          <div className="text-muted-foreground mt-0.5 truncate">{link?.supabase_project_name}</div>
          {link?.supabase_region && (
            <div className="text-muted-foreground text-[10px] mt-0.5">{link.supabase_region}</div>
          )}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={handleDisconnect}
          disabled={busy}
          className="text-destructive focus:text-destructive text-xs"
        >
          <Unplug className="h-3.5 w-3.5 mr-2" />
          Unlink backend
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
