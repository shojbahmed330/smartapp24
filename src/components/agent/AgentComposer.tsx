import { useState, useRef, useEffect } from "react";
import {
  PromptInput,
  PromptInputTextarea,
  PromptInputFooter,
  PromptInputSubmit,
} from "@/components/ai-elements/prompt-input";

interface Props {
  status: "submitted" | "streaming" | "ready" | "error";
  onSend: (text: string) => void;
  onStop?: () => void;
}

export const AgentComposer = ({ status, onSend, onStop }: Props) => {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (status === "ready") ref.current?.focus();
  }, [status]);

  const handleSubmit = (e: { preventDefault?: () => void }) => {
    e.preventDefault?.();
    const trimmed = text.trim();
    if (!trimmed || status !== "ready") return;
    onSend(trimmed);
    setText("");
  };

  return (
    <PromptInput onSubmit={handleSubmit as any}>
      <PromptInputTextarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Describe what to build..."
      />
      <PromptInputFooter className="justify-end">
        <PromptInputSubmit status={status} disabled={!text.trim()} onStop={onStop} />
      </PromptInputFooter>
    </PromptInput>
  );
};
