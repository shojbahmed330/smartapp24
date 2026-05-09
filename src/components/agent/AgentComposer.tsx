import { useState, useRef, useEffect } from "react";
import { Paperclip, X } from "lucide-react";
import {
  PromptInput,
  PromptInputTextarea,
  PromptInputFooter,
  PromptInputSubmit,
} from "@/components/ai-elements/prompt-input";

export interface AttachedImage {
  url: string;        // data URL
  mediaType: string;  // e.g. image/png
  filename: string;
}

interface Props {
  status: "submitted" | "streaming" | "ready" | "error";
  onSend: (text: string, images: AttachedImage[]) => void;
  onStop?: () => void;
}

const fileToDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });

export const AgentComposer = ({ status, onSend, onStop }: Props) => {
  const [text, setText] = useState("");
  const [images, setImages] = useState<AttachedImage[]>([]);
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (status === "ready") ref.current?.focus();
  }, [status]);

  // Listen for external prefill events (e.g. from the visual element picker).
  useEffect(() => {
    const onAppend = (e: Event) => {
      const detail = (e as CustomEvent<{ text?: string }>).detail;
      if (!detail?.text) return;
      setText((prev) => (prev ? prev.replace(/\s*$/, "\n\n") + detail.text : detail.text));
      // Defer focus + caret-to-end until after the textarea re-renders.
      setTimeout(() => {
        const ta = ref.current;
        if (!ta) return;
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
        ta.scrollTop = ta.scrollHeight;
      }, 0);
    };
    window.addEventListener("agent-composer-append", onAppend);
    return () => window.removeEventListener("agent-composer-append", onAppend);
  }, []);

  const handleSubmit = (e: { preventDefault?: () => void }) => {
    e.preventDefault?.();
    const trimmed = text.trim();
    if ((!trimmed && images.length === 0) || status !== "ready") return;
    onSend(trimmed, images);
    setText("");
    setImages([]);
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    const next: AttachedImage[] = [];
    for (const f of Array.from(files).slice(0, 4)) {
      if (!f.type.startsWith("image/")) continue;
      if (f.size > 8 * 1024 * 1024) continue; // 8 MB cap
      const url = await fileToDataUrl(f);
      next.push({ url, mediaType: f.type, filename: f.name });
    }
    setImages((prev) => [...prev, ...next].slice(0, 6));
  };

  return (
    <div className="space-y-2">
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((img, i) => (
            <div key={i} className="relative">
              <img
                src={img.url}
                alt={img.filename}
                className="h-16 w-16 rounded-md object-cover border border-border"
              />
              <button
                type="button"
                onClick={() => setImages((p) => p.filter((_, j) => j !== i))}
                className="absolute -top-1 -right-1 rounded-full bg-background border border-border p-0.5 active:scale-95"
                aria-label="Remove image"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
      <PromptInput onSubmit={handleSubmit as any}>
        <PromptInputTextarea
          ref={ref}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Describe what to build, or attach a design..."
        />
        <PromptInputFooter className="justify-between">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground active:scale-95 transition-transform px-2 py-1"
            aria-label="Attach image"
          >
            <Paperclip className="h-4 w-4" />
            <span className="hidden sm:inline">Attach</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <PromptInputSubmit
            status={status}
            disabled={!text.trim() && images.length === 0}
            onStop={onStop}
          />
        </PromptInputFooter>
      </PromptInput>
    </div>
  );
};
