import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { NetworkStatusBanner } from "@/components/NetworkStatusBanner";
import { BuilderHeader } from "@/components/builder/BuilderHeader";
import { BuildLiveBadge } from "@/components/builder/BuildLiveBadge";
import { useActiveBuild } from "@/hooks/useAppBuilds";
import type { MobileView } from "@/components/builder/BuilderMobileNav";
import { loadProject, type Project, type ProjectFile } from "@/lib/store";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { haptic } from "@/lib/haptics";
import { useBuilderHeal } from "@/hooks/useBuilderHeal";
import { useBuilderAgent } from "@/hooks/useBuilderAgent";
import { useBuilderFileOps } from "@/hooks/useBuilderFileOps";
import { useBuilderUndo } from "@/hooks/useBuilderUndo";
import { useBuilderPlanChat } from "@/hooks/useBuilderPlanChat";
import { useBuilderSend } from "@/hooks/useBuilderSend";
import { useBuilderMessageActions } from "@/hooks/useBuilderMessageActions";
import { useProfile } from "@/hooks/useProfile";
import { WorkspaceLoader } from "@/components/builder/WorkspaceLoader";
import { PreviewFallback } from "@/components/builder/PreviewFallback";
import { BuilderFileCrudDialogs } from "@/components/builder/BuilderFileCrudDialogs";
import { BuilderMobileShell } from "@/components/builder/BuilderMobileShell";
import { BuilderDesktopShell, type RightView } from "@/components/builder/BuilderDesktopShell";
import type { BuilderChatPanelProps } from "@/components/builder/builderChatPanelProps";

const LazyPreviewPanel = lazy(() =>
  import("@/components/builder/PreviewPanel").then((m) => ({ default: m.PreviewPanel })),
);

const Builder = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  const { profile, update: updateProfile } = useProfile();
  const isMobile = useIsMobile();
  const network = useNetworkStatus();

  const chatMode: "agent" | "plan" = profile?.chat_mode === "plan" ? "plan" : "agent";
  const handleChatModeChange = useCallback(
    (next: "agent" | "plan") => {
      if (next === chatMode) return;
      void updateProfile({ chat_mode: next }).catch((e) => toast.error(e?.message ?? "Could not save mode preference"));
    },
    [chatMode, updateProfile],
  );

  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(false);
  const [activePath, setActivePath] = useState("");
  const [rightView, setRightView] = useState<RightView>("preview");
  const [mobileView, setMobileView] = useState<MobileView>("chat");
  const [buildDialogOpen, setBuildDialogOpen] = useState(false);
  const [activeBuildId, setActiveBuildId] = useState<string | null>(null);
  const [badgeDismissed, setBadgeDismissed] = useState(false);

  // Mobile preview-pill bumps when files change OR generation completes.
  const [previewPillTrigger, setPreviewPillTrigger] = useState(0);
  const prevFileCountRef = useRef(0);
  const prevLoadingRef = useRef(false);
  useEffect(() => {
    const fileCount = project?.files.length ?? 0;
    const justFinished = prevLoadingRef.current && !loading;
    const filesGrew = fileCount > prevFileCountRef.current;
    if (filesGrew || justFinished) setPreviewPillTrigger((n) => n + 1);
    prevFileCountRef.current = fileCount;
    prevLoadingRef.current = loading;
  }, [project?.files.length, loading]);

  // Seed activeBuildId from DB so reload mid-build still shows progress.
  const { activeBuild } = useActiveBuild(project?.id ?? null);
  useEffect(() => {
    if (activeBuild?.id && !activeBuildId) {
      setActiveBuildId(activeBuild.id);
      setBadgeDismissed(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBuild?.id]);

  const autoPromptFiredRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const projectRef = useRef<Project | null>(null);
  projectRef.current = project; // sync ref synchronously so first send sees latest project

  // Auth gate
  useEffect(() => {
    if (!authLoading && !user) navigate("/auth", { replace: true });
  }, [user, authLoading, navigate]);

  // Bootstrap empty workspace when no project id
  useEffect(() => {
    if (id || !user) return;
    setProject(
      (prev) =>
        prev ?? {
          id: "",
          name: "New chat",
          description: "",
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [],
          files: [],
          plan: null,
        },
    );
  }, [id, user]);

  const agent = useBuilderAgent({
    project,
    setProject,
    projectRef,
    navigate,
    setActivePath,
    setRightView,
    setMobileView,
    isMobile,
    online: network.online,
    setLoading,
    abortRef,
    onBuildResume: (wrapped) => handleSend(wrapped),
  });

  // Load project + restore agent session
  useEffect(() => {
    if (!id || !user) return;
    let cancelled = false;
    loadProject(id)
      .then((p) => {
        if (cancelled) return;
        if (!p) {
          toast.error("Project not found");
          navigate("/projects", { replace: true });
          return;
        }
        setProject(p);
        if (p.files.length > 0) setActivePath(p.files[0].path);
        agent.restoreAgentSession(p.id);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("[Builder] loadProject failed:", err);
        toast.error("Couldn't load project. Please try again.");
        navigate("/projects", { replace: true });
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user, navigate]);

  // Auto-prompt from navigation state
  useEffect(() => {
    const state = location.state as { autoPrompt?: string } | null;
    const prompt = state?.autoPrompt;
    if (!prompt || !project || autoPromptFiredRef.current || project.messages.length > 0) return;
    if (projectRef.current?.id !== project.id) return;
    autoPromptFiredRef.current = true;
    Promise.resolve(agent.handleAgent(prompt)).finally(() => {
      navigate(location.pathname, { replace: true, state: null });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.state, navigate, project]);

  const handleStop = () => {
    (window as any).__manualStop = true;
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    toast.info("Generation stopped. Type 'continue' to resume from where it left off.");
  };

  // Heal preview crashes
  const handleClaudeHealed = useCallback((path: string, content: string) => {
    setProject((prev) => {
      if (!prev) return prev;
      const idx = prev.files.findIndex((f) => f.path === path);
      const updated: ProjectFile = { path, content, updatedAt: Date.now() };
      const files = idx === -1 ? [...prev.files, updated] : prev.files.map((f, i) => (i === idx ? updated : f));
      return { ...prev, files, updatedAt: Date.now() };
    });
  }, []);

  const { resetHeal } = useBuilderHeal({
    project,
    loading,
    onHealPrompt: (prompt) => handleSend(prompt),
    onClaudeHealed: handleClaudeHealed,
  });

  const { fileDialog, setFileDialog, handleFileChange, handleFileAction, applyFileOp } = useBuilderFileOps({
    project,
    setProject,
    activePath,
    setActivePath,
    onAfterCreate: () => {
      if (!isMobile) setRightView("code");
    },
  });

  const { pushSnapshot, undo, canUndo, clear: clearUndo } = useBuilderUndo(project, setProject);

  const { handleSend, handleRetry, handleResumeBuild, queue, lastFailed } = useBuilderSend({
    project,
    setProject,
    loading,
    online: network.online,
    agentSend: (text) => agent.handleAgent(text),
    resetHeal,
    pushSnapshot,
  });

  const { handleRegenerate, handleDeleteMessage, handleBranchMessage } = useBuilderMessageActions({
    project,
    setProject,
    loading,
    agentSend: agent.handleAgent,
  });

  const handlePlanSend = useBuilderPlanChat({
    project,
    setProject,
    setLoading,
    abortRef,
    online: network.online,
  });

  const handleNewChat = useCallback(() => {
    if (loading) {
      toast.info("Wait for the current run to finish before starting a new chat.");
      return;
    }
    haptic("light");
    clearUndo();
    autoPromptFiredRef.current = false;
    navigate("/dashboard", { replace: false });
  }, [loading, navigate, clearUndo]);

  const handleUndo = useCallback(async () => {
    if (loading) {
      toast.info("Can't undo while a run is in progress.");
      return;
    }
    if (!canUndo) return;
    haptic("medium");
    const ok = await undo();
    if (ok) toast.success("Reverted to the previous version.");
    else toast.error("Nothing to undo.");
  }, [loading, canUndo, undo]);

  // Dispatcher: agent (build) vs plan (discussion)
  const handlePanelSend = ({
    text,
    mode,
    attachments,
  }: {
    text: string;
    mode: string;
    attachments: { kind: string; name: string; mime?: string; content: string; size?: number }[];
  }) => {
    const summary =
      attachments.length === 0
        ? ""
        : "\n\n---\n**Attachments (" +
          attachments.length +
          "):** " +
          attachments.map((a) => (a.kind === "image" ? `🖼 ${a.name}` : `📎 ${a.name}`)).join(", ");
    const fullText = (text || "(see attachments)") + summary;

    if (mode === "plan") {
      void handlePlanSend(fullText);
      return;
    }

    const structured = attachments.map((a) => ({
      name: a.name,
      kind: a.kind === "image" ? ("image" as const) : ("file" as const),
      content: a.content,
      mime: a.mime,
      size: a.size,
    }));
    agent.handleAgent(fullText, false, false, structured);
  };

  if (!project) {
    return <WorkspaceLoader label={authLoading ? "Checking access…" : "Loading workspace…"} />;
  }

  const normalizePath = (p: string) => p.replace(/^\.?\//, "");
  const activeFile = project.files.find((f) => normalizePath(f.path) === normalizePath(activePath)) ?? null;
  const hasProjectFiles = project.files.length > 0;
  const previewNode = hasProjectFiles ? (
    <Suspense fallback={<PreviewFallback filesReady />}>
      <LazyPreviewPanel
        files={project.files}
        appDescription={project.description || project.name}
        onAutoFix={(prompt) => void handleSend(prompt)}
      />
    </Suspense>
  ) : (
    <PreviewFallback />
  );

  const chatProps: BuilderChatPanelProps = {
    messages: project.messages,
    onSend: handlePanelSend,
    loading,
    onStop: handleStop,
    onRegenerate: handleRegenerate,
    onDeleteMessage: handleDeleteMessage,
    onBranchMessage: handleBranchMessage,
    onNewChat: handleNewChat,
    onUndo: handleUndo,
    canUndo,
    existingPaths: new Set(project.files.map((f) => f.path)),
    activePath,
    onOpenFile: (path) => {
      setActivePath(path);
      if (isMobile) setMobileView("code");
      else setRightView("code");
    },
    projectFiles: project.files,
    lastFailed,
    onRetry: handleRetry,
    onResumeBuild: handleResumeBuild,
    agentSteps: agent.agentSteps,
    agentQuestion: agent.agentQuestion,
    onAgentAnswer: agent.handleAgentAnswer,
    agentAnswerError: agent.agentAnswerError,
    onRetryAgentAnswer: agent.handleRetryAgentAnswer,
    agentIteration: agent.agentIteration,
    agentProgress: agent.agentProgress,
    chatMode,
    onChatModeChange: handleChatModeChange,
  };

  return (
    <div className="flex flex-col bg-background overflow-hidden" style={{ height: "var(--app-height, 100dvh)" }}>
      <NetworkStatusBanner queuedCount={queue.length} />
      <BuilderHeader
        project={project}
        rightView={rightView}
        setRightView={setRightView}
        loading={loading}
        buildDialogOpen={buildDialogOpen}
        setBuildDialogOpen={setBuildDialogOpen}
        activeBuildId={activeBuildId}
        onBuildIdChange={(id) => {
          setActiveBuildId(id);
          if (id) setBadgeDismissed(false);
        }}
      />

      <BuildLiveBadge
        buildId={activeBuildId}
        visible={!buildDialogOpen && !badgeDismissed}
        onClick={() => setBuildDialogOpen(true)}
        onDismiss={() => setBadgeDismissed(true)}
      />

      {isMobile ? (
        <BuilderMobileShell
          mobileView={mobileView}
          setMobileView={setMobileView}
          chatProps={chatProps}
          project={project}
          activeFile={activeFile}
          onActiveFileChange={setActivePath}
          onFileChange={handleFileChange}
          onFileAction={handleFileAction}
          previewNode={previewNode}
          previewPillTrigger={previewPillTrigger}
        />
      ) : (
        <BuilderDesktopShell
          rightView={rightView}
          setRightView={setRightView}
          chatProps={chatProps}
          project={project}
          activeFile={activeFile}
          onActiveFileChange={setActivePath}
          onFileChange={handleFileChange}
          onFileAction={handleFileAction}
          previewNode={previewNode}
        />
      )}

      <BuilderFileCrudDialogs
        files={project.files}
        fileDialog={fileDialog}
        setFileDialog={setFileDialog}
        applyFileOp={applyFileOp}
      />
    </div>
  );
};

export default Builder;
