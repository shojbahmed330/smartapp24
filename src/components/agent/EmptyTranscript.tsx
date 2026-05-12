import { Sparkles, Wand2, Bug, Palette, Database } from "lucide-react";

const SUGGESTIONS: { icon: React.ReactNode; title: string; prompt: string }[] = [
  {
    icon: <Wand2 className="h-4 w-4" />,
    title: "একটা feature যোগ করো",
    prompt: "Add a new feature: ",
  },
  {
    icon: <Palette className="h-4 w-4" />,
    title: "UI পরিষ্কার ও polished করো",
    prompt: "Polish the UI of the current page — improve spacing, typography, and visual hierarchy.",
  },
  {
    icon: <Bug className="h-4 w-4" />,
    title: "একটা bug fix করো",
    prompt: "Fix this bug: ",
  },
  {
    icon: <Database className="h-4 w-4" />,
    title: "Backend / database setup",
    prompt: "Set up a database table for ",
  },
];

export const EmptyTranscript = () => {
  const pick = (text: string) => {
    window.dispatchEvent(new CustomEvent("agent-composer-append", { detail: { text } }));
  };
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
      <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Sparkles className="h-5 w-5" />
      </div>
      <h2 className="text-lg font-semibold text-foreground">কী বানাতে চাও?</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        নিচের একটা থেকে শুরু করো বা সরাসরি লিখে পাঠাও।
      </p>
      <div className="mt-5 grid w-full max-w-md grid-cols-1 sm:grid-cols-2 gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s.title}
            type="button"
            onClick={() => pick(s.prompt)}
            className="group flex items-start gap-2.5 rounded-xl border border-border bg-card/60 p-3 text-left transition hover:border-primary/40 hover:bg-card active:scale-[0.98]"
          >
            <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary transition">
              {s.icon}
            </span>
            <span className="text-[13px] font-medium text-foreground leading-snug">
              {s.title}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
