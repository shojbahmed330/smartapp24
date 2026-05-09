import { useMemo, useState } from "react";
import { AlertTriangle, ShieldAlert, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface PendingSql {
  toolCallId: string;
  sql: string;
  reason: string;
}

interface Props {
  messages: any[];
  projectId: string;
}

/**
 * Surfaces destructive-SQL confirmation requests from the agent.
 * The `supabase-run-sql` edge fn returns `{ requires_confirmation: true }`
 * for DROP / TRUNCATE / DELETE-without-WHERE / UPDATE-without-WHERE.
 * The user must explicitly approve before the SQL actually runs.
 */
export const SqlConfirmationGate = ({ messages, projectId }: Props) => {
  const [resolved, setResolved] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState<string | null>(null);

  const pending = useMemo<PendingSql[]>(() => {
    const out: PendingSql[] = [];
    for (const m of messages) {
      const parts = m?.parts ?? [];
      for (const p of parts) {
        if (p?.type !== "tool-supabase_sql") continue;
        if (p.state !== "output-available") continue;
        const out_ = p.output;
        if (!out_?.requires_confirmation) continue;
        if (resolved.has(p.toolCallId)) continue;
        out.push({ toolCallId: p.toolCallId, sql: String(out_.sql ?? ""), reason: String(out_.reason ?? "") });
      }
    }
    return out;
  }, [messages, resolved]);

  if (pending.length === 0) return null;

  const handleConfirm = async (item: PendingSql) => {
    setRunning(item.toolCallId);
    try {
      const { data, error } = await supabase.functions.invoke("supabase-run-sql", {
        body: { project_id: projectId, sql: item.sql, confirm: true },
      });
      if (error) throw error;
      if ((data as any)?.ok === false) throw new Error((data as any).error || "SQL failed");
      toast.success("Destructive SQL executed");
      setResolved((s) => new Set(s).add(item.toolCallId));
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to run SQL");
    } finally {
      setRunning(null);
    }
  };

  const handleCancel = (item: PendingSql) => {
    setResolved((s) => new Set(s).add(item.toolCallId));
    toast("SQL cancelled — destructive change skipped");
  };

  return (
    <div className="space-y-2 px-3 pb-2">
      {pending.map((item) => (
        <div
          key={item.toolCallId}
          className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 space-y-2"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-destructive">
            <ShieldAlert size={15} />
            Destructive SQL — confirmation required
          </div>
          <div className="flex items-start gap-2 text-xs text-muted-foreground">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" />
            <span>{item.reason}</span>
          </div>
          <pre className="text-[11px] font-mono bg-background/60 border border-border rounded-md p-2 max-h-40 overflow-auto whitespace-pre-wrap break-all">
            {item.sql}
          </pre>
          <div className="flex gap-2 justify-end">
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleCancel(item)}
              disabled={running === item.toolCallId}
            >
              <X size={13} className="mr-1" /> Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => handleConfirm(item)}
              disabled={running === item.toolCallId}
            >
              <Check size={13} className="mr-1" />
              {running === item.toolCallId ? "Running…" : "Confirm & run"}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
};
