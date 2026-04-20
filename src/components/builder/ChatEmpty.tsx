import { motion } from "framer-motion";
import { Sparkles, Globe, LayoutDashboard, User, Twitter } from "lucide-react";
import { cn } from "@/lib/utils";

type Suggestion = {
  label: string;
  prompt: string;
  icon: typeof Sparkles;
};

const SUGGESTIONS: Suggestion[] = [
  {
    label: "SaaS landing page",
    prompt: "Build a modern SaaS landing page with hero, features, pricing, and testimonials.",
    icon: Globe,
  },
  {
    label: "Analytics dashboard",
    prompt: "Create an analytics dashboard with charts, KPIs, and a sidebar navigation.",
    icon: LayoutDashboard,
  },
  {
    label: "Personal portfolio",
    prompt: "Make a minimal personal portfolio with projects, about, and contact sections.",
    icon: User,
  },
  {
    label: "Clone Twitter UI",
    prompt: "Clone the Twitter (X) home feed UI with timeline, sidebar, and compose box.",
    icon: Twitter,
  },
];

type Props = {
  onSelect: (prompt: string) => void;
};

export const ChatEmpty = ({ onSelect }: Props) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.4, 0, 0.2, 1] }}
      className="flex flex-col items-center text-center px-6 pt-12 pb-6"
    >
      {/* Hero icon with glow */}
      <div className="relative mb-5">
        <div className="absolute inset-0 bg-primary/30 blur-2xl rounded-full" />
        <div className="relative size-14 rounded-2xl flex items-center justify-center bg-gradient-primary border border-primary/40 shadow-[0_0_32px_-4px_hsl(var(--primary)/0.5)]">
          <Sparkles size={22} className="text-background" />
        </div>
      </div>

      {/* Headline */}
      <h2 className="text-[22px] font-semibold tracking-[-0.015em] text-foreground mb-1.5">
        What should we build?
      </h2>
      <p className="text-[13px] text-[hsl(var(--foreground-subtle))] max-w-[280px] leading-relaxed">
        Describe your idea or pick a starter below. I'll plan and generate it instantly.
      </p>

      {/* Suggestion chips */}
      <div className="mt-7 flex flex-wrap gap-2 justify-center max-w-[420px]">
        {SUGGESTIONS.map((s, i) => {
          const Icon = s.icon;
          return (
            <motion.button
              key={s.label}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.15 + i * 0.05 }}
              onClick={() => onSelect(s.prompt)}
              className={cn(
                "group flex items-center gap-2 px-3 py-1.5 rounded-full",
                "bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.08)]",
                "text-[12.5px] font-medium text-[hsl(var(--foreground-muted))]",
                "transition-all duration-200",
                "hover:bg-primary/10 hover:border-primary/40 hover:text-foreground",
                "hover:shadow-[0_0_16px_-4px_hsl(var(--primary)/0.4)] hover:-translate-y-px",
                "active:translate-y-0",
              )}
            >
              <Icon size={12} className="text-[hsl(var(--foreground-subtle))] group-hover:text-primary transition-colors" />
              {s.label}
            </motion.button>
          );
        })}
      </div>

      {/* Keyboard shortcuts hint */}
      <div className="mt-10 flex items-center gap-3 text-[10px] font-mono text-[hsl(var(--foreground-subtle))]">
        <ShortcutKey>⏎</ShortcutKey>
        <span>send</span>
        <span className="opacity-30">·</span>
        <ShortcutKey>⇧⏎</ShortcutKey>
        <span>newline</span>
        <span className="opacity-30">·</span>
        <ShortcutKey>/</ShortcutKey>
        <span>commands</span>
      </div>
    </motion.div>
  );
};

const ShortcutKey = ({ children }: { children: React.ReactNode }) => (
  <kbd className="px-1.5 py-0.5 rounded border border-[hsl(0_0%_100%/0.1)] bg-[hsl(var(--bg-muted))] text-[hsl(var(--foreground-muted))] min-w-[18px] inline-flex items-center justify-center">
    {children}
  </kbd>
);
