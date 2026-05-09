import { useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, MessageSquare, Eye, Code2, BookOpen, Sparkles } from "lucide-react";
import { useState } from "react";
import { UserMenu } from "@/components/UserMenu";
import { NotificationBell } from "@/components/NotificationBell";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { useAgentProject } from "@/hooks/useAgentProject";
import { useAgent } from "@/hooks/useAgent";
import { useSandboxKeepalive } from "@/hooks/useSandboxKeepalive";
import { AgentTranscript } from "@/components/agent/AgentTranscript";
import { AgentComposer } from "@/components/agent/AgentComposer";
import { AgentPreview } from "@/components/agent/AgentPreview";
import { AgentCodeBrowser } from "@/components/agent/AgentCodeBrowser";
import { KnowledgePanel } from "@/components/agent/KnowledgePanel";
import { SqlConfirmationGate } from "@/components/agent/SqlConfirmationGate";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";

type MobileTab = "chat" | "code" | "preview" | "knowledge";
type DesktopRight = "preview" | "code" | "knowledge";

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
  const { messages, sendMessage, status, stop, regenerate } = useAgent(
    projectId,
    initialMessages,
  ) as any;
  useSandboxKeepalive(projectId);

  const chat = (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 min-h-0 overflow-hidden">
        <AgentTranscript messages={messages} status={status} onRetry={regenerate} />
      </div>
      <SqlConfirmationGate messages={messages} projectId={projectId} />
      <div className="border-t border-border p-3 shrink-0">
        <AgentComposer
          status={status}
          onSend={(text, images) => {
            const parts: any[] = [];
            if (text) parts.push({ type: "text", text });
            for (const img of images) {
              parts.push({ type: "file", mediaType: img.mediaType, url: img.url, filename: img.filename });
            }
            sendMessage({ parts } as any);
          }}
          onStop={stop}
        />
      </div>
    </div>
  );

  const preview = <AgentPreview messages={messages} />;
  const code = <AgentCodeBrowser projectId={projectId} />;
  const knowledge = <KnowledgePanel projectId={projectId} />;
  const [desktopRight, setDesktopRight] = useState<DesktopRight>("preview");

  const TabBtn = ({
    label, icon: Icon, active, onClick,
  }: { label: string; icon: any; active: boolean; onClick: () => void }) => (
    <button
      onClick={onClick}
      className={cn(
        "flex flex-col items-center justify-center gap-0.5 text-xs active:scale-95 transition",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      <Icon size={18} />
      {label}
    </button>
  );

  return (
    <div className="h-[100dvh] flex flex-col bg-background">
      <header className="h-12 shrink-0 flex items-center gap-2 px-3 border-b border-border bg-background">
        <Button variant="ghost" size="sm" onClick={onBack} className="active:scale-95">
          <ArrowLeft size={16} />
        </Button>
        <h1 className="text-sm font-medium truncate flex-1">{name}</h1>
        {!isMobile && (
          <div className="flex items-center rounded-md border border-border overflow-hidden text-xs">
            <button
              onClick={() => setDesktopRight("preview")}
              className={cn("px-3 py-1 flex items-center gap-1 transition",
                desktopRight === "preview" ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
            >
              <Eye size={13} /> Preview
            </button>
            <button
              onClick={() => setDesktopRight("code")}
              className={cn("px-3 py-1 flex items-center gap-1 transition border-l border-border",
                desktopRight === "code" ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
            >
              <Code2 size={13} /> Code
            </button>
            <button
              onClick={() => setDesktopRight("knowledge")}
              className={cn("px-3 py-1 flex items-center gap-1 transition border-l border-border",
                desktopRight === "knowledge" ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
            >
              <BookOpen size={13} /> Knowledge
            </button>
          </div>
        )}
      </header>

      <main className="flex-1 min-h-0">
        {isMobile ? (
          <div className="h-full">
            {tab === "chat" ? chat : tab === "code" ? code : tab === "knowledge" ? knowledge : preview}
          </div>
        ) : (
          <ResizablePanelGroup direction="horizontal">
            <ResizablePanel defaultSize={42} minSize={28}>
              {chat}
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={58} minSize={30}>
              {desktopRight === "preview" ? preview : desktopRight === "code" ? code : knowledge}
            </ResizablePanel>
          </ResizablePanelGroup>
        )}
      </main>

      {isMobile && (
        <nav className="h-14 shrink-0 grid grid-cols-4 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]">
          <TabBtn label="Chat" icon={MessageSquare} active={tab === "chat"} onClick={() => setTab("chat")} />
          <TabBtn label="Code" icon={Code2} active={tab === "code"} onClick={() => setTab("code")} />
          <TabBtn label="Preview" icon={Eye} active={tab === "preview"} onClick={() => setTab("preview")} />
          <TabBtn label="Knowledge" icon={BookOpen} active={tab === "knowledge"} onClick={() => setTab("knowledge")} />
        </nav>
      )}
    </div>
  );
};

export default BuilderV2;
