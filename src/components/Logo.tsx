import { motion } from "framer-motion";
import { Sparkles } from "lucide-react";

export const Logo = ({ size = "md" }: { size?: "sm" | "md" | "lg" }) => {
  const sizes = {
    sm: { icon: 18, text: "text-base" },
    md: { icon: 22, text: "text-xl" },
    lg: { icon: 32, text: "text-3xl" },
  };
  const s = sizes[size];

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      className="flex items-center gap-2"
    >
      <div className="relative">
        <div className="absolute inset-0 bg-gradient-hero blur-md opacity-60 rounded-lg" />
        <div className="relative bg-gradient-hero p-1.5 rounded-lg">
          <Sparkles size={s.icon} className="text-background" strokeWidth={2.5} />
        </div>
      </div>
      <span className={`${s.text} font-bold tracking-tight`}>
        <span className="text-gradient">Forge</span>
        <span className="text-foreground">AI</span>
      </span>
    </motion.div>
  );
};
