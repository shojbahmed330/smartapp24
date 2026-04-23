// QuestionCard — interactive multi-choice prompt rendered when the agent
// calls the `ask_user` tool. The user picks an option (or types a custom
// answer) and the parent resumes the agent with that answer.
import { useState } from "react";
import { motion } from "framer-motion";
import { HelpCircle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  question: string;
  options: string[];
  allowOther?: boolean;
  onAnswer: (answer: string) => void;
  disabled?: boolean;
};

export const QuestionCard = ({
  question,
  options,
  allowOther = true,
  onAnswer,
  disabled,
}: Props) => {
  const [picked, setPicked] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [showOther, setShowOther] = useState(false);

  const handlePick = (opt: string) => {
    if (disabled) return;
    setPicked(opt);
    onAnswer(opt);
  };

  const handleOther = () => {
    const v = other.trim();
    if (!v || disabled) return;
    setPicked(v);
    onAnswer(v);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="rounded-xl border border-primary/30 bg-primary/5 p-3 space-y-2.5"
    >
      <div className="flex items-start gap-2">
        <HelpCircle size={15} className="text-primary mt-0.5 shrink-0" />
        <p className="text-[13px] font-medium text-foreground leading-snug">
          {question}
        </p>
      </div>

      <div className="grid gap-1.5">
        {options.map((opt) => {
          const active = picked === opt;
          return (
            <button
              key={opt}
              onClick={() => handlePick(opt)}
              disabled={disabled || picked !== null}
              className={cn(
                "text-left text-[13px] rounded-lg px-3 py-2 border transition-colors min-h-[40px]",
                "border-[hsl(0_0%_100%/0.08)] bg-[hsl(var(--bg-elevated))] hover:border-primary/40 hover:bg-primary/10",
                active && "border-primary bg-primary/15 text-foreground",
                (disabled || (picked !== null && !active)) && "opacity-50 cursor-not-allowed",
              )}
            >
              {opt}
            </button>
          );
        })}
      </div>

      {allowOther && picked === null && (
        <>
          {!showOther ? (
            <button
              onClick={() => setShowOther(true)}
              disabled={disabled}
              className="text-[12px] text-[hsl(var(--foreground-muted))] hover:text-primary transition-colors"
            >
              Or type your own answer →
            </button>
          ) : (
            <div className="flex gap-1.5">
              <input
                autoFocus
                value={other}
                onChange={(e) => setOther(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleOther()}
                placeholder="Your answer…"
                disabled={disabled}
                className="flex-1 min-w-0 rounded-md border border-[hsl(0_0%_100%/0.08)] bg-[hsl(var(--bg-elevated))] px-2.5 py-1.5 text-[13px] outline-none focus:border-primary"
              />
              <Button size="sm" onClick={handleOther} disabled={!other.trim() || disabled}>
                <Send size={13} />
              </Button>
            </div>
          )}
        </>
      )}

      {picked && (
        <p className="text-[11.5px] text-[hsl(var(--foreground-muted))] pt-0.5">
          You answered: <span className="text-foreground">{picked}</span>
        </p>
      )}
    </motion.div>
  );
};
