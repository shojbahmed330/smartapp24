import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Send, Bot, User, Sparkles } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ChatMessage } from "@/lib/store";

type Props = {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  loading: boolean;
};

export const ChatPanel = ({ messages, onSend, loading }: Props) => {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const isFirst = messages.filter((m) => m.role === "user").length === 0;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  const submit = () => {
    if (!input.trim() || loading) return;
    onSend(input.trim());
    setInput("");
  };

  return (
    <div className="flex flex-col h-full bg-card/30">
      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="text-center text-muted-foreground text-sm mt-8 px-4">
            <Sparkles size={32} className="mx-auto mb-3 text-primary/60" />
            <p className="font-medium mb-1">Describe your app</p>
            <p className="text-xs">Tell me what to build. I'll plan and generate it instantly.</p>
          </div>
        )}
        <AnimatePresence initial={false}>
          {messages.map((msg) => (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`flex gap-3 ${msg.role === "user" ? "flex-row-reverse" : ""}`}
            >
              <div
                className={`shrink-0 w-7 h-7 rounded-lg flex items-center justify-center ${
                  msg.role === "user" ? "bg-secondary" : "bg-gradient-primary"
                }`}
              >
                {msg.role === "user" ? <User size={14} /> : <Bot size={14} className="text-background" />}
              </div>
              <div
                className={`flex-1 max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${
                  msg.role === "user"
                    ? "bg-primary/10 border border-primary/20"
                    : "glass"
                }`}
              >
                <div className="prose prose-sm prose-invert max-w-none prose-p:my-1 prose-headings:my-2">
                  <ReactMarkdown>{msg.content}</ReactMarkdown>
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        {loading && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-3">
            <div className="shrink-0 w-7 h-7 rounded-lg bg-gradient-primary flex items-center justify-center">
              <Bot size={14} className="text-background" />
            </div>
            <div className="glass rounded-2xl px-4 py-3">
              <div className="flex gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "0ms" }} />
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "150ms" }} />
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "300ms" }} />
              </div>
            </div>
          </motion.div>
        )}
      </div>

      {/* Input */}
      <div className="p-3 border-t border-border/50">
        <div className="relative">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={isFirst ? "Describe the app you want to build... (⏎ to send)" : "Ask for changes... (⏎ to send)"}
            className="bg-background/50 border-border resize-none min-h-[80px] pr-12 text-sm"
            disabled={loading}
          />
          <Button
            size="icon"
            onClick={submit}
            disabled={loading || !input.trim()}
            className="absolute bottom-2 right-2 h-8 w-8 bg-gradient-primary hover:opacity-90 text-primary-foreground"
          >
            <Send size={14} />
          </Button>
        </div>
      </div>
    </div>
  );
};
