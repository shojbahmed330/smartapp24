import { useAgent } from "@/hooks/useAgent";
import { AgentTranscript } from "./AgentTranscript";
import { AgentComposer, type AttachedImage } from "./AgentComposer";
import { SqlConfirmationGate } from "./SqlConfirmationGate";

export const AgentChat = ({ projectId }: { projectId: string }) => {
  const { messages, sendMessage, status, stop, regenerate } = useAgent(projectId) as any;

  const handleSend = (text: string, images: AttachedImage[]) => {
    const parts: any[] = [];
    if (text) parts.push({ type: "text", text });
    for (const img of images) {
      parts.push({ type: "file", mediaType: img.mediaType, url: img.url, filename: img.filename });
    }
    sendMessage({ parts } as any);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 min-h-0 overflow-hidden">
        <AgentTranscript messages={messages} status={status} onRetry={regenerate} />
      </div>
      <SqlConfirmationGate messages={messages} projectId={projectId} />
      <div className="border-t border-border p-3 shrink-0">
        <AgentComposer status={status} onSend={handleSend} onStop={stop} />
      </div>
    </div>
  );
};
