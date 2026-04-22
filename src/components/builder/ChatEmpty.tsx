import { useMemo } from "react";
import { motion } from "framer-motion";
import {
  Sparkles,
  CheckSquare,
  MessageCircle,
  ShoppingCart,
  Music,
  Camera,
  BookOpen,
  Calendar,
  Dumbbell,
  Wallet,
  Utensils,
  Map,
  Cloud,
  Gamepad2,
  Heart,
  Plane,
  Newspaper,
  Briefcase,
  Film,
  Mic,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Suggestion = {
  label: string;
  prompt: string;
  icon: typeof Sparkles;
};

// Full starter cards — shown on desktop and as secondary row on mobile.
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

// One-tap quick actions — show prominently on mobile so thumbs can fire fast.
const QUICK_ACTIONS: Suggestion[] = [
  {
    label: "Todo app",
    prompt: "Build a beautiful todo app with categories, due dates, and dark mode.",
    icon: CheckSquare,
  },
  {
    label: "Chat app",
    prompt: "Build a real-time chat app UI with conversations list, message thread, and input.",
    icon: MessageCircle,
  },
  {
    label: "E-commerce",
    prompt: "Build an e-commerce product page with image gallery, variants, reviews, and add-to-cart.",
    icon: ShoppingCart,
  },
  {
    label: "Improve design",
    prompt: "Improve the visual design — better typography, spacing, colors, and overall polish.",
    icon: Palette,
  },
  {
    label: "Fix bugs",
    prompt: "Scan the project for bugs and fix any issues you find.",
    icon: Bug,
  },
  {
    label: "Add animations",
    prompt: "Add tasteful framer-motion animations and micro-interactions throughout the app.",
    icon: Zap,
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
      className="flex flex-col items-center text-center px-5 pt-10 md:pt-12 pb-6"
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
      <p className="text-[13.5px] text-[hsl(var(--foreground-muted))] max-w-[300px] leading-relaxed">
        Tap a starter, type your idea, or use{" "}
        <span className="text-primary font-medium">🎤 voice input</span>.
      </p>

      {/* ─── Quick actions (one-tap) — prominent grid on mobile ─── */}
      <div className="mt-7 w-full max-w-[460px]">
        <div className="text-[10.5px] font-mono uppercase tracking-[0.12em] text-[hsl(var(--foreground-subtle))] mb-2.5 text-left">
          ⚡ Quick start
        </div>
        <div className="grid grid-cols-3 md:grid-cols-3 gap-2">
          {QUICK_ACTIONS.map((s, i) => {
            const Icon = s.icon;
            return (
              <motion.button
                key={s.label}
                initial={{ opacity: 0, scale: 0.92, y: 6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{
                  duration: 0.28,
                  delay: 0.12 + i * 0.04,
                  ease: [0.4, 0, 0.2, 1],
                }}
                whileTap={{ scale: 0.94 }}
                onClick={() => onSelect(s.prompt)}
                className={cn(
                  "group flex flex-col items-center justify-center gap-1.5",
                  "px-2 py-3 min-h-[72px] rounded-xl",
                  "bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.08)]",
                  "text-[11.5px] font-medium text-foreground",
                  "transition-colors duration-200",
                  "hover:bg-primary/10 hover:border-primary/40",
                  "active:bg-primary/15",
                )}
                aria-label={`Quick start: ${s.label}`}
              >
                <div className="size-8 rounded-lg bg-gradient-primary-soft border border-primary/20 flex items-center justify-center group-hover:border-primary/40 group-active:scale-95 transition-transform">
                  <Icon size={15} className="text-primary" />
                </div>
                <span className="leading-tight">{s.label}</span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* ─── Full starter prompts ─── */}
      <div className="mt-6 w-full max-w-[460px]">
        <div className="text-[10.5px] font-mono uppercase tracking-[0.12em] text-[hsl(var(--foreground-subtle))] mb-2.5 text-left">
          ✨ Or start with a template
        </div>
        <div className="flex flex-wrap gap-2 justify-start">
          {SUGGESTIONS.map((s, i) => {
            const Icon = s.icon;
            return (
              <motion.button
                key={s.label}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: 0.3 + i * 0.05 }}
                whileTap={{ scale: 0.96 }}
                onClick={() => onSelect(s.prompt)}
                className={cn(
                  "group flex items-center gap-2 px-3 py-2 min-h-[40px] rounded-full",
                  "bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.08)]",
                  "text-[12.5px] font-medium text-[hsl(var(--foreground-muted))]",
                  "transition-all duration-200",
                  "hover:bg-primary/10 hover:border-primary/40 hover:text-foreground",
                  "active:bg-primary/15",
                )}
              >
                <Icon
                  size={13}
                  className="text-[hsl(var(--foreground-subtle))] group-hover:text-primary transition-colors"
                />
                {s.label}
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Keyboard shortcuts — desktop only */}
      <div className="mt-8 hidden md:flex items-center gap-3 text-[10px] font-mono text-[hsl(var(--foreground-subtle))]">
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
