import { motion } from "framer-motion";
import { Check, Layers, Smartphone, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProjectPlan } from "@/lib/store";

export const PlanView = ({ plan, onApprove }: { plan: ProjectPlan; onApprove: () => void }) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="h-full overflow-y-auto p-6"
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <div className="text-xs uppercase tracking-wider text-primary font-semibold mb-2">Plan</div>
          <h1 className="text-3xl font-bold mb-2">{plan.appName}</h1>
          <p className="text-muted-foreground">{plan.description}</p>
        </div>

        <div className="glass rounded-2xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Layers size={16} className="text-primary" />
            <h2 className="font-semibold">Features</h2>
          </div>
          <ul className="space-y-2">
            {plan.features.map((f) => (
              <li key={f} className="flex items-start gap-2 text-sm">
                <Check size={14} className="text-primary mt-0.5 shrink-0" />
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="glass rounded-2xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Smartphone size={16} className="text-secondary" />
            <h2 className="font-semibold">Screens</h2>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {plan.screens.map((s) => (
              <div key={s.name} className="p-3 rounded-lg bg-background/50 border border-border">
                <div className="font-medium text-sm">{s.name}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{s.description}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="glass rounded-2xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Database size={16} className="text-accent" />
            <h2 className="font-semibold">Data models</h2>
          </div>
          <div className="space-y-3">
            {plan.dataModels.map((m) => (
              <div key={m.name} className="p-3 rounded-lg bg-background/50 border border-border">
                <div className="font-medium text-sm mb-2">{m.name}</div>
                <div className="flex flex-wrap gap-1.5">
                  {m.fields.map((f) => (
                    <span key={f} className="text-xs font-mono px-2 py-0.5 rounded bg-accent/10 text-accent border border-accent/20">
                      {f}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {plan.approved ? (
          <div className="glass rounded-2xl p-4 flex items-center gap-2 text-sm text-primary border-primary/30">
            <Check size={16} /> Plan approved · ready to generate code
          </div>
        ) : (
          <Button
            onClick={onApprove}
            className="w-full bg-gradient-primary hover:opacity-90 text-primary-foreground font-semibold h-12 shadow-glow"
          >
            <Check size={18} className="mr-2" /> Approve plan & continue
          </Button>
        )}
      </div>
    </motion.div>
  );
};
