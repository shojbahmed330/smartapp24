import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Sequentially append events to `agent_runs.events` (chained promise so
 * concurrent `publish()` calls don't trample each other's reads/writes).
 */
export function makePublisher(admin: SupabaseClient, runId: string) {
  let seq = 0;
  let chain: Promise<void> = Promise.resolve();
  return (event: any) => {
    const mySeq = seq++;
    chain = chain.then(async () => {
      try {
        const { data: row } = await admin
          .from("agent_runs")
          .select("events")
          .eq("id", runId)
          .single();
        const cur = Array.isArray(row?.events) ? row!.events : [];
        const next = [...cur, { ...event, seq: mySeq, ts: Date.now() }];
        await admin
          .from("agent_runs")
          .update({ events: next, last_event_seq: mySeq, updated_at: new Date().toISOString() })
          .eq("id", runId);
      } catch (e) {
        console.error("[v2] publish failed", e);
      }
    });
    return chain;
  };
}

export async function updateRun(admin: SupabaseClient, runId: string, patch: Record<string, unknown>) {
  try {
    await admin
      .from("agent_runs")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", runId);
  } catch (e) {
    console.error("[v2] updateRun failed", e);
  }
}
