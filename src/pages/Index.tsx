import { motion } from "framer-motion";
import { ArrowRight, Bot, Code2, Eye, MessageSquare, Sparkles, Zap, Layers, Rocket } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Navbar } from "@/components/Navbar";
import { useReducedMotion } from "@/hooks/useReducedMotion";

const features = [
  { icon: Bot, title: "Plan Mode", desc: "AI architects your app with screens, features and data models before writing a single line.", color: "from-cyan-400 to-blue-500" },
  { icon: Code2, title: "Generate Mode", desc: "Approved plans turn into clean, structured production-ready code instantly.", color: "from-purple-400 to-fuchsia-500" },
  { icon: Sparkles, title: "Edit Mode", desc: "Surgical edits via diffs — change one component without breaking the rest.", color: "from-fuchsia-400 to-pink-500" },
  { icon: MessageSquare, title: "Chat Mode", desc: "Ask, debug, refactor — your AI engineer is always one message away.", color: "from-pink-400 to-rose-500" },
];

const steps = [
  { n: "01", icon: MessageSquare, title: "Describe your idea", desc: "One sentence is enough. AI handles the rest." },
  { n: "02", icon: Layers, title: "Review the plan", desc: "Tweak features, screens and data models before generation." },
  { n: "03", icon: Code2, title: "Generate code", desc: "Full project scaffolded with components, routes and state." },
  { n: "04", icon: Rocket, title: "Edit & ship", desc: "Iterate visually or via chat. Live preview updates instantly." },
];

const Index = () => {
  const reduce = useReducedMotion();
  // When motion is reduced (low-end device, save-data, OS preference), drop
  // the in/out transitions entirely so we don't waste CPU/GPU.
  const fade = (delay = 0) =>
    reduce
      ? { initial: false, animate: { opacity: 1, y: 0 } }
      : { initial: { opacity: 0, y: 20 }, animate: { opacity: 1, y: 0 }, transition: { delay } };

  return (
    <div className="min-h-[100dvh] bg-background overflow-x-hidden">
      <Navbar />

      {/* Hero */}
      <section className="relative pt-24 sm:pt-32 pb-16 sm:pb-24 px-4 sm:px-6">
        <div className="absolute inset-0 grid-bg opacity-20 pointer-events-none" />
        {/* Heavy blur orbs are GPU-expensive — skip the pulse animation on low-end */}
        <div className={`absolute top-1/4 left-1/4 w-72 sm:w-96 h-72 sm:h-96 bg-primary/20 rounded-full blur-3xl ${reduce ? "" : "animate-pulse-glow"}`} />
        <div className="absolute top-1/3 right-1/4 w-72 sm:w-96 h-72 sm:h-96 bg-accent/20 rounded-full blur-3xl" />

        <div className="relative max-w-5xl mx-auto text-center">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 px-3 sm:px-4 py-1.5 rounded-full glass border-primary/30 text-xs sm:text-sm mb-6 sm:mb-8"
          >
            <Zap size={14} className="text-primary" />
            <span className="text-muted-foreground">AI-powered app engineering</span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-4xl sm:text-5xl md:text-7xl font-bold tracking-tight mb-5 sm:mb-6 leading-[1.1] sm:leading-[1.05]"
          >
            Build apps with an
            <br className="hidden sm:block" />{" "}
            <span className="text-gradient">AI software engineer</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-base sm:text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto mb-8 sm:mb-10 px-2"
          >
            Plan, generate and edit production-grade applications through conversation.
            Visual editing, live preview, and surgical AI-powered diffs.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="flex flex-col sm:flex-row gap-3 sm:gap-4 justify-center px-4 sm:px-0"
          >
            <Link to="/dashboard" className="w-full sm:w-auto">
              <Button size="lg" className="w-full sm:w-auto h-12 bg-gradient-primary hover:opacity-90 text-primary-foreground font-semibold shadow-glow group">
                Start building free
                <ArrowRight className="ml-2 group-hover:translate-x-1 transition-transform" size={18} />
              </Button>
            </Link>
            <Link to="/auth" className="w-full sm:w-auto">
              <Button size="lg" variant="outline" className="w-full sm:w-auto h-12 border-border bg-card/50 backdrop-blur">
                Sign in
              </Button>
            </Link>
          </motion.div>

          {/* Mock preview — hidden on small mobile to keep hero clean */}
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5, duration: 0.8 }}
            className="hidden sm:block mt-16 sm:mt-20 relative"
          >
            <div className="absolute inset-x-0 -top-10 h-40 bg-gradient-hero opacity-20 blur-3xl" />
            <div className="relative glass-strong rounded-2xl p-2 shadow-elegant border border-primary/20">
              <div className="rounded-xl overflow-hidden bg-background/80">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-border/50">
                  <div className="flex gap-1.5">
                    <div className="w-3 h-3 rounded-full bg-destructive/60" />
                    <div className="w-3 h-3 rounded-full bg-yellow-500/60" />
                    <div className="w-3 h-3 rounded-full bg-green-500/60" />
                  </div>
                  <div className="flex-1 text-center text-xs text-muted-foreground font-mono">forge.ai/builder/notes-app</div>
                </div>
                <div className="grid grid-cols-12 gap-px bg-border/50 min-h-[400px]">
                  <div className="col-span-3 bg-card p-4 space-y-2">
                    <div className="text-xs text-muted-foreground mb-3 font-semibold">FILES</div>
                    {["src/App.tsx", "src/pages/Notes.tsx", "src/components/NoteCard.tsx", "src/lib/store.ts"].map((f, i) => (
                      <div key={f} className={`text-xs px-2 py-1.5 rounded font-mono ${i === 1 ? "bg-primary/10 text-primary" : "text-muted-foreground"}`}>
                        {f}
                      </div>
                    ))}
                  </div>
                  <div className="col-span-5 bg-background p-4 font-mono text-xs space-y-1 text-left">
                    <div className="text-muted-foreground">{"// Notes.tsx"}</div>
                    <div><span className="text-accent">export default</span> <span className="text-primary">function</span> Notes() {`{`}</div>
                    <div className="pl-4"><span className="text-accent">return</span> (</div>
                    <div className="pl-8 text-secondary">{"<NoteCard />"}</div>
                    <div className="pl-4">)</div>
                    <div>{`}`}</div>
                  </div>
                  <div className="col-span-4 bg-card p-4">
                    <div className="text-xs text-muted-foreground mb-3 font-semibold">AI CHAT</div>
                    <div className="space-y-3">
                      <div className="text-xs p-3 rounded-lg bg-background/50">Build a notes app with tags</div>
                      <div className="text-xs p-3 rounded-lg bg-primary/10 border border-primary/20">
                        <span className="text-primary font-semibold">PLAN</span> · 4 screens, tag system, local storage ✓
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="py-16 sm:py-24 px-4 sm:px-6 relative">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-10 sm:mb-16">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-bold mb-3 sm:mb-4">Four modes. <span className="text-gradient">One engineer.</span></h2>
            <p className="text-muted-foreground text-base sm:text-lg max-w-2xl mx-auto">Not a chatbot. A complete AI workflow that thinks, plans, builds and refines.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {features.map((f, i) => (
              <motion.div
                key={f.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className="glass rounded-2xl p-5 sm:p-6 hover:border-primary/40 transition-all hover:-translate-y-1 group"
              >
                <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-br ${f.color} p-2.5 mb-3 sm:mb-4 group-hover:scale-110 transition-transform`}>
                  <f.icon className="w-full h-full text-background" />
                </div>
                <h3 className="font-semibold text-base sm:text-lg mb-1.5 sm:mb-2">{f.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{f.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="py-16 sm:py-24 px-4 sm:px-6 relative">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-10 sm:mb-16">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-bold mb-3 sm:mb-4">From idea to <span className="text-gradient">shipped app</span></h2>
            <p className="text-muted-foreground text-base sm:text-lg">Four steps. Minutes, not months.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {steps.map((s, i) => (
              <motion.div
                key={s.n}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className="relative"
              >
                <div className="glass rounded-2xl p-5 sm:p-6 h-full">
                  <div className="text-4xl sm:text-5xl font-bold text-gradient opacity-50 mb-2 sm:mb-3">{s.n}</div>
                  <s.icon size={22} className="text-primary mb-3" />
                  <h3 className="font-semibold mb-2">{s.title}</h3>
                  <p className="text-sm text-muted-foreground">{s.desc}</p>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section id="pricing" className="py-16 sm:py-24 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto">
          <div className="relative glass-strong rounded-2xl sm:rounded-3xl p-6 sm:p-12 text-center overflow-hidden">
            <div className="absolute inset-0 bg-gradient-hero opacity-10" />
            <div className="absolute -top-20 -right-20 w-60 h-60 bg-primary/30 rounded-full blur-3xl" />
            <div className="absolute -bottom-20 -left-20 w-60 h-60 bg-accent/30 rounded-full blur-3xl" />
            <div className="relative">
              <h2 className="text-3xl sm:text-4xl md:text-5xl font-bold mb-3 sm:mb-4">Ready to ship faster?</h2>
              <p className="text-muted-foreground text-base sm:text-lg mb-6 sm:mb-8 max-w-xl mx-auto">
                Stop wiring boilerplate. Start solving real problems with an AI engineer at your side.
              </p>
              <Link to="/dashboard">
                <Button size="lg" className="w-full sm:w-auto h-12 bg-gradient-primary hover:opacity-90 text-primary-foreground font-semibold shadow-glow">
                  Open dashboard
                  <ArrowRight className="ml-2" size={18} />
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-border/50 py-6 sm:py-8 px-4 sm:px-6 text-center text-xs sm:text-sm text-muted-foreground">
        Built with <Eye size={14} className="inline mx-1" /> by ForgeAI · An AI app builder MVP
      </footer>
    </div>
  );
};

export default Index;
