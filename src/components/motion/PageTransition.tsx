import { motion } from "framer-motion";
import { useLocation } from "react-router-dom";
import type { ReactNode } from "react";

/**
 * Wraps route children in a quick fade-in.
 *
 * Note: We deliberately drop the exit animation. With `mode="wait"` the old
 * page would block the new page's mount for the full exit duration, which
 * felt like a slow navigation. A short fade-in on the new page keeps the
 * polish without the perceived lag. Avoid AnimatePresence here entirely: even
 * non-fatal ref warnings from its presence wrappers are emitted through
 * console.error in dev and can mask real preview/runtime failures.
 */
export const PageTransition = ({ children }: { children: ReactNode }) => {
  const location = useLocation();
  return (
    <motion.div
      key={location.pathname}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.15, ease: [0.4, 0, 0.2, 1] }}
      className="min-h-full"
    >
      {children}
    </motion.div>
  );
};

/** Stagger container — children automatically cascade in. */
export const StaggerGroup = ({
  children,
  delay = 0,
  stagger = 0.06,
  className,
}: {
  children: ReactNode;
  delay?: number;
  stagger?: number;
  className?: string;
}) => (
  <motion.div
    className={className}
    initial="hidden"
    animate="show"
    variants={{
      hidden: {},
      show: { transition: { staggerChildren: stagger, delayChildren: delay } },
    }}
  >
    {children}
  </motion.div>
);

export const StaggerItem = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <motion.div
    className={className}
    variants={{
      hidden: { opacity: 0, y: 12 },
      show: {
        opacity: 1,
        y: 0,
        transition: { duration: 0.4, ease: [0.4, 0, 0.2, 1] },
      },
    }}
  >
    {children}
  </motion.div>
);
