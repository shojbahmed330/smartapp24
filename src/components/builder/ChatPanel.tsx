import { useState, useRef, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Bot } from "lucide-react";
import { StreamingIndicator } from "./StreamingIndicator";
import { ChatInput, type ChatMode, type Attachment } from "./ChatInput";
import { ChatEmpty } from "./ChatEmpty";
import { ChatHeader } from "./ChatHeader";
import { ChatMessage } from "./ChatMessage";
import { type FileChange } from "./FileDiffCard";
import type { ChatMessage as ChatMessageType, ProjectFile } from "@/lib/store";

export type SendPayload = { text: string; mode: ChatMode; attachments: Attachment[] };

type Props = {
  messages: ChatMessageType[];
  onSend: (payload: SendPayload) => void;
  loading: boolean;
  onStop?: () => void;
  onRegenerate?: (messageId: string) => void;
  onNewChat?: () => void;
  existingPaths?: Set<string>;
  activePath?: string;
  onOpenFile?: (path: string) => void;
  projectFiles?: ProjectFile[];
};

// Extract file paths mentioned in an assistant message.
// Matches paths inside backticks OR bare paths with at least one slash and a known extension.
const FILE_RE = /`([^`\n]+\.[a-z0-9]{1,6})`|([\w./-]+\/[\w./-]+\.[a-z0-9]{1,6})/gi;

function extractFileChanges(content: string, existing: Set<string>): FileChange[] {
  const found: FileChange[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  const re = new RegExp(FILE_RE.source, "gi");
  while ((m = re.exec(content)) !== null) {
    const path = (m[1] || m[2] || "").trim();
    if (!path || seen.has(path)) continue;
    if (/^https?:\/\//.test(path)) continue;
    seen.add(path);
    found.push({ path, kind: existing.has(path) ? "modified" : "created" });
  }
  return found;
}

export const ChatPanel = ({
  messages,
  onSend,
  loading,
  onStop,
  onRegenerate,
  onNewChat,
  existingPaths,
  activePath,
  onOpenFile,
  projectFiles = [],
}: Props) => {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const isFirst = useMemo(
    () => messages.filter((m) => m.role === "user").length === 0,
    [messages],
  );

  const lastAssistantIdx = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
    }
    return -1;
  }, [messages]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  const handleSubmit = (payload: SendPayload) => {
    if ((!payload.text && payload.attachments.length === 0) || loading) return;
    onSend(payload);
    setInput("");
  };

  return (
    <div className="relative flex flex-col h-full bg-[hsl(var(--bg-subtle))]">
      {/* Subtle radial depth — top-left primary glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 600px 400px at 0% 0%, hsl(var(--primary) / 0.05), transparent 60%)",
        }}
        aria-hidden
      />

      <ChatHeader onNewChat={onNewChat} />

      {/* Messages */}
      <div
        ref={scrollRef}
        className="relative flex-1 overflow-y-auto px-3 py-3 space-y-4 scrollbar-thin"
      >
        {messages.length === 0 && <ChatEmpty onSelect={(p) => setInput(p)} />}

        <AnimatePresence initial={false}>
          {messages.map((msg, i) => {
            const isUser = msg.role === "user";
            const changes =
              !isUser && onOpenFile
                ? extractFileChanges(msg.content, existingPaths ?? new Set())
                : [];
            return (
              <ChatMessage
                key={msg.id}
                message={msg}
                changes={changes}
                isStreaming={!isUser && loading && i === lastAssistantIdx}
                existingPaths={existingPaths}
                activePath={activePath}
                onOpenFile={onOpenFile}
                onRegenerate={onRegenerate ? () => onRegenerate(msg.id) : undefined}
              />
            );
          })}
        </AnimatePresence>

        {loading && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex gap-2.5"
          >
            <div className="shrink-0 size-7 rounded-md bg-gradient-primary border border-primary/30 flex items-center justify-center shadow-[0_0_12px_hsl(var(--primary)/0.3)]">
              <Bot size={13} className="text-background" />
            </div>
            <div className="flex-1 max-w-[85%] bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.06)] rounded-lg px-3.5 py-3">
              <StreamingIndicator />
            </div>
          </motion.div>
        )}
      </div>

      {/* Input */}
      <ChatInput
        value={input}
        onChange={setInput}
        onSubmit={handleSubmit}
        loading={loading}
        onStop={onStop}
        isFirst={isFirst}
        projectFiles={projectFiles}
      />
    </div>
  );
};
