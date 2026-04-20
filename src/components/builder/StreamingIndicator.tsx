import { useEffect, useState } from "react";
import { motion } from "framer-motion";

const STATUSES = [
  { at: 0, label: "Thinking…" },
  { at: 2200, label: "Generating…" },
  { at: 6500, label: "Almost done…" },
];

export const StreamingIndicator = () => {
  const [status, setStatus] = useState(STATUSES[0].label);

  useEffect(() => {
    const timers = STATUSES.map((s) =>
      window.setTimeout(() => setStatus(s.label), s.at),
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="px-1 py-1 space-y-2.5"
      aria-live="polite"
    >
      {/* Shimmer skeleton lines */}
      <div className="space-y-2">
        <ShimmerLine width="92%" />
        <ShimmerLine width="78%" />
        <ShimmerLine width="55%" />
      </div>
      {/* Status text with blinking cursor */}
      <div className="flex items-center gap-1.5 pt-0.5">
        <motion.span
          key={status}
          initial={{ opacity: 0, y: 2 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-[11px] font-mono uppercase tracking-wider text-[hsl(var(--foreground-subtle))]"
        >
          {status}
        </motion.span>
        <span className="inline-block w-[7px] h-[12px] bg-primary/80 animate-pulse rounded-[1px]" />
      </div>
    </motion.div>
  );
};

const ShimmerLine = ({ width }: { width: string }) => (
  <div
    className="h-3 rounded-md relative overflow-hidden bg-[hsl(0_0%_100%/0.04)]"
    style={{ width }}
  >
    <div
      className="absolute inset-0 -translate-x-full animate-[shimmer_1.6s_linear_infinite] bg-gradient-to-r from-transparent via-[hsl(var(--primary)/0.15)] to-transparent"
      style={{ backgroundSize: "200% 100%" }}
    />
  </div>
);
