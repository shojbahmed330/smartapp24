import { motion } from "framer-motion";
import logoMark from "@/assets/oneclick-logo.png";

export const Logo = ({ size = "md" }: { size?: "sm" | "md" | "lg" }) => {
  const sizes = {
    sm: { box: 24, text: "text-base" },
    md: { box: 32, text: "text-xl" },
    lg: { box: 44, text: "text-3xl" },
  };
  const s = sizes[size];

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      className="flex items-center gap-2"
    >
      <div className="relative" style={{ width: s.box, height: s.box }}>
        <div className="absolute inset-0 bg-gradient-hero blur-lg opacity-50 rounded-xl" />
        <img
          src={logoMark}
          alt="OneClick Studio logo"
          width={s.box}
          height={s.box}
          className="relative object-contain drop-shadow-md"
        />
      </div>
      <span className={`${s.text} font-bold tracking-tight`}>
        <span className="text-gradient">OneClick</span>
        <span className="text-foreground"> Studio</span>
      </span>
    </motion.div>
  );
};
