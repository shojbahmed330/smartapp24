import { useMemo } from "react";
import { Loader2, Wrench, Check, X, Coins } from "lucide-react";

interface ToolEvent {
  name: string;
  status: "started" | "ok" | "fail";
  t: number;
  ms?: number;
  summary?: string;
}

interface Props {
  /** The streaming assistant message — its metadata is updated live via realtime upserts. */
  message: any;
  /** True only while AI SDK is actively streaming this message. */
  isStreaming: boolean;
}

/**
 * Live progress + token/credit meter for the in-flight agent turn.
 * Reads from the assistant message's `metadata` which the backend
 * refreshes on every onStepFinish via chat_messages upsert.
 */
export const AgentRunMeter = ({ message, isStreaming }: Props) => {
  const meta = (message?.metadata ?? {}) as Record<string, unknown>;
  const tokensIn = Number(meta.tokens_in ?? 0);
  const tokensOut = Number(meta.tokens_out ?? 0);
  const steps = Number(meta.steps ?? 0);
  const estimated = Number(meta.estimated_credits ?? 0);
  const timeline = (meta.tool_timeline as ToolEvent[] | undefined) ?? [];

  // Show only while actively streaming and we have at least 1 data point.
  const hasData = tokensIn > 0 || tokensOut > 0 || steps > 0 || timeline.length > 0;
  if (!isStreaming || !hasData) return null;

  // Last 6 distinct tool actions (newest right) for compact pill rail.
  const recent = useMemo(() => {
    const slice = timeline.slice(-12);
    const seen = new Set<string>();
    const out: ToolEvent[] = [];
    for (let i = slice.length - 1; i >= 0 && out.length < 6; i--) {
      const ev = slice[i];
      const key = `${ev.name}-${ev.status}-${ev.t}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.unshift(ev);
    }
    return out;
  }, [timeline]);

  const fmt = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);

  return (
    <div className="my-2 rounded-2xl border border-border bg-card/60 backdrop-blur-sm px-3 py-2 text-xs flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
        Step {steps || 1}
      </span>

      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <span className="text-foreground font-medium">{fmt(tokensIn)}</span>
        <span>in</span>
        <span className="text-foreground font-medium">·{fmt(tokensOut)}</span>
        <span>out</span>
      </span>

      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20"
        title="Live estimate — final cost may differ slightly."
      >
        <Coins className="h-3 w-3" />
        ~{estimated} credits
      </span>

      {recent.length > 0 && (
        <div className="flex items-center gap-1 ml-auto overflow-x-auto max-w-full">
          {recent.map((ev, i) => (
            <ToolPill key={`${ev.name}-${ev.t}-${i}`} ev={ev} />
          ))}
        </div>
      )}
    </div>
  );
};

const ToolPill = ({ ev }: { ev: ToolEvent }) => {
  const icon = ev.status === "ok" ? <Check className="h-3 w-3" />
    : ev.status === "fail" ? <X className="h-3 w-3" />
    : <Wrench className="h-3 w-3 animate-pulse" />;
  const tone = ev.status === "ok" ? "bg-muted text-muted-foreground border-border"
    : ev.status === "fail" ? "bg-destructive/10 text-destructive border-destructive/20"
    : "bg-primary/10 text-primary border-primary/20";
  const ms = ev.ms ? `${ev.ms < 1000 ? `${ev.ms}ms` : `${(ev.ms / 1000).toFixed(1)}s`}` : "";
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border whitespace-nowrap ${tone}`}
      title={ev.summary ? `${ev.name} — ${ev.summary}` : ev.name}
    >
      {icon}
      <span className="font-medium">{ev.name}</span>
      {ms && <span className="opacity-70">{ms}</span>}
    </span>
  );
};
