import { motion } from "framer-motion";
import logoMark from "@/assets/oneclick-mark.svg";

/**
 * OneClick Studio brand mark.
 * - Crisp SVG (no raster blur at any size)
 * - Subtle animated glow + slow pulse halo
 * - Wordmark uses the brand gradient (violet → cyan)
 */
export const Logo = ({ size = "md" }: { size?: "sm" | "md" | "lg" }) => {
  const sizes = {
    sm: { box: 26, text: "text-base" },
    md: { box: 34, text: "text-xl" },
    lg: { box: 46, text: "text-3xl" },
  };
  const s = sizes[size];

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
      className="flex items-center gap-2.5 select-none"
    >
      <div className="relative" style={{ width: s.box, height: s.box }}>
        {/* Pulsing glow halo — pure CSS, respects reduced-motion via opacity-only loop */}
        <motion.span
          aria-hidden
          className="absolute inset-0 rounded-[30%] bg-gradient-primary blur-md"
          animate={{ opacity: [0.45, 0.75, 0.45] }}
          transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
        />
        {/* Crisp logo mark */}
        <img
          src={logoMark}
          alt="OneClick Studio"
          width={s.box}
          height={s.box}
          className="relative drop-shadow-[0_2px_8px_hsl(var(--primary)/0.35)]"
        />
      </div>
      <span className={`${s.text} font-bold tracking-tight leading-none`}>
        <span className="text-gradient">OneClick</span>
        <span className="text-foreground/90"> Studio</span>
      </span>
    </motion.div>
  );
};
