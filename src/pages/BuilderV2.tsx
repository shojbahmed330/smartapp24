import { useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, MessageSquare, Eye, Code2 } from "lucide-react";
import { useState } from "react";
import { useAgentProject } from "@/hooks/useAgentProject";
import { useAgent } from "@/hooks/useAgent";
import { AgentTranscript } from "@/components/agent/AgentTranscript";
import { AgentComposer } from "@/components/agent/AgentComposer";
import { AgentPreview } from "@/components/agent/AgentPreview";
import { AgentCodeBrowser } from "@/components/agent/AgentCodeBrowser";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";

type MobileTab = "chat" | "code" | "preview";
type DesktopRight = "preview" | "code";

const BuilderV2 = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { id: projectId, name, initialMessages, loading } = useAgentProject(id);
  const [tab, setTab] = useState<MobileTab>("chat");

  if (loading || !projectId) {
    return (
      <div className="min-h-[100dvh] grid place-items-center bg-background">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <div className="size-2 rounded-full bg-primary animate-pulse" />
          Loading workspace…
        </div>
      </div>
    );
  }

  return (
    <ProjectShell
      projectId={projectId}
      name={name}
      initialMessages={initialMessages}
      isMobile={isMobile}
      tab={tab}
      setTab={setTab}
      onBack={() => navigate("/projects")}
    />
  );
};

interface ShellProps {
  projectId: string;
  name: string;
  initialMessages: any[];
  isMobile: boolean;
  tab: MobileTab;
  setTab: (t: MobileTab) => void;
  onBack: () => void;
}

const ProjectShell = ({
  projectId,
  name,
  initialMessages,
  isMobile,
  tab,
  setTab,
  onBack,
}: ShellProps) => {
  const { messages, sendMessage, status, stop } = useAgent(
    projectId,
    initialMessages,
  );

  const chat = (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 min-h-0 overflow-hidden">
        <AgentTranscript messages={messages} status={status} />
      </div>
      <div className="border-t border-border p-3 shrink-0">
        <AgentComposer
          status={status}
          onSend={(text) => sendMessage({ text })}
          onStop={stop}
        />
      </div>
    </div>
  );

  const preview = <AgentPreview messages={messages} />;

  return (
    <div className="h-[100dvh] flex flex-col bg-background">
      <header className="h-12 shrink-0 flex items-center gap-2 px-3 border-b border-border bg-background">
        <Button
          variant="ghost"
          size="sm"
          onClick={onBack}
          className="active:scale-95"
        >
          <ArrowLeft size={16} />
        </Button>
        <h1 className="text-sm font-medium truncate flex-1">{name}</h1>
      </header>

      <main className="flex-1 min-h-0">
        {isMobile ? (
          <div className="h-full">
            {tab === "chat" ? chat : preview}
          </div>
        ) : (
          <ResizablePanelGroup direction="horizontal">
            <ResizablePanel defaultSize={42} minSize={28}>
              {chat}
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={58} minSize={30}>
              {preview}
            </ResizablePanel>
          </ResizablePanelGroup>
        )}
      </main>

      {isMobile && (
        <nav className="h-14 shrink-0 grid grid-cols-2 border-t border-border bg-background">
          <button
            onClick={() => setTab("chat")}
            className={`flex flex-col items-center justify-center gap-0.5 text-xs active:scale-95 transition ${
              tab === "chat" ? "text-primary" : "text-muted-foreground"
            }`}
          >
            <MessageSquare size={18} />
            Chat
          </button>
          <button
            onClick={() => setTab("preview")}
            className={`flex flex-col items-center justify-center gap-0.5 text-xs active:scale-95 transition ${
              tab === "preview" ? "text-primary" : "text-muted-foreground"
            }`}
          >
            <Eye size={18} />
            Preview
          </button>
        </nav>
      )}
    </div>
  );
};

export default BuilderV2;
