import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Eye, MessageSquare } from "lucide-react";
import { SupabaseCloudPanel } from "@/components/builder/SupabaseCloudPanel";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { NetworkStatusBanner } from "@/components/NetworkStatusBanner";
import { ChatPanel } from "@/components/builder/ChatPanel";
import { FileTree } from "@/components/builder/FileTree";
import { MobileFileTreeDrawer } from "@/components/builder/MobileFileTreeDrawer";
import { CodeEditor } from "@/components/builder/CodeEditor";
import { BuilderHeader } from "@/components/builder/BuilderHeader";
import { BuilderMobileNav, type MobileView } from "@/components/builder/BuilderMobileNav";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import {
  loadProject,
  addMessage,
  upsertFiles,
  createProject,
  type ChatMode,
  type Project,
  type ChatMessage,
  type ProjectFile,
  type BuildEvent,
} from "@/lib/store";
import {
  RenameFileDialog,
  DeleteFileDialog,
  NewFileDialog,
} from "@/components/builder/FileDialogs";
import { streamAI, callAI } from "@/lib/ai";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { haptic } from "@/lib/haptics";
import { useBuilderHeal } from "@/hooks/useBuilderHeal";
import {
  normalizeResumePrompt,
  buildAutoResumePrompt,
  mergeProjectSnapshot,
} from "@/hooks/useBuilderResume";
import { useBuilderAgent } from "@/hooks/useBuilderAgent";
import { buildResumeMarker } from "@/components/builder/ResumeBadge";
import { useBuilderFileOps } from "@/hooks/useBuilderFileOps";

type RightView = "preview" | "code" | "cloud";
const MOBILE_TABS: MobileView[] = ["chat", "code", "preview"];

const LazyPreviewPanel = lazy(() =>
  import("@/components/builder/PreviewPanel").then((module) => ({ default: module.PreviewPanel })),
);

const WorkspaceLoader = ({ label }: { label: string }) => {
  // After 12s without project data, show a soft "still loading" hint with a
  // retry option — so users never get stuck staring at a silent dot.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 12_000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center text-[hsl(var(--foreground-muted))] gap-3 font-mono text-sm px-6 text-center">
      <div className="flex items-center gap-2">
        <div className="size-2 rounded-full bg-primary animate-pulse" />
        {label}
      </div>
      {slow && (
        <div className="space-y-2 max-w-xs animate-fade-in">
          <p className="text-xs">Taking longer than usual…</p>
          <button
            onClick={() => window.location.reload()}
            className="text-xs px-3 py-1.5 rounded-md bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.08)] hover:bg-[hsl(var(--bg-subtle))] transition"
          >
            Reload workspace
          </button>
        </div>
      )}
    </div>
  );
};


const PreviewFallback = ({ filesReady = false }: { filesReady?: boolean }) => (
  <div className="h-full flex items-center justify-center bg-[hsl(var(--bg-subtle))] px-6">
    <div className="max-w-sm text-center space-y-3">
      <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-[hsl(var(--bg-elevated))] border border-[hsl(0_0%_100%/0.06)]">
        <Eye size={20} className="text-primary" />
      </div>
      <div>
        <h3 className="text-sm font-semibold text-foreground">
          {filesReady ? "Loading preview…" : "Preview will appear after files are generated"}
        </h3>
        <p className="mt-1 text-xs text-[hsl(var(--foreground-muted))]">
          {filesReady
            ? "Starting the live sandbox only when needed, so the workspace opens faster."
            : "Open chat and start building — the heavy live preview stays unloaded until your app has code to run."}
        </p>
      </div>
    </div>
  </div>
);

const Builder = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  const isMobile = useIsMobile();
  const network = useNetworkStatus();

  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(false);
  const [activePath, setActivePath] = useState<string>("");
  const [rightView, setRightView] = useState<RightView>("preview");
  const [mobileView, setMobileView] = useState<MobileView>("chat");
  const [lastFailed, setLastFailed] = useState<string | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const [buildDialogOpen, setBuildDialogOpen] = useState(false);

  const autoPromptFiredRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const projectRef = useRef<Project | null>(null);
  const lastBuildIntentRef = useRef("");
  const createProjectPromiseRef = useRef<Promise<Project> | null>(null);
  const sendInFlightKeyRef = useRef<string | null>(null);

  // Sync ref synchronously during render so the very first send (before any
  // useEffect has flushed) sees the latest project. Using useEffect here caused
  // the first prompt to silently no-op when handleSend ran before the effect.
  projectRef.current = project;

  // ─── Auth gate ───
  useEffect(() => {
    if (!authLoading && !user) navigate("/auth", { replace: true });
  }, [user, authLoading, navigate]);

  // ─── Bootstrap empty workspace when no project id ───
  useEffect(() => {
    if (id || !user) return;
    setProject((prev) =>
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

  // ─── Agent runtime (separate hook) ───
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

  // ─── Load project + restore agent session ───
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
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user, navigate]);


  // ─── Auto-prompt from navigation state ───
  // Wait until the project is fully loaded AND projectRef is in sync before firing.
  // Capture the prompt locally so a re-render that nukes location.state can't lose it.
  useEffect(() => {
    const state = location.state as { autoPrompt?: string } | null;
    const prompt = state?.autoPrompt;
    if (!prompt || !project || autoPromptFiredRef.current || project.messages.length > 0) return;
    // Ensure the ref is synced with the latest project before handleSend reads it.
    if (projectRef.current?.id !== project.id) return;
    autoPromptFiredRef.current = true;
    // Fire the agent run first, THEN clear the navigation state — otherwise
    // the re-render from navigate() can race with the project snapshot and
    // the very first send silently no-ops. Build mode is retired; landing-page
    // prompts now go through the Agent loop just like in-builder sends.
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

  // ─── Auto-heal preview crashes (separate hook) ───
  // Layer-2 healed callback: Claude rewrote a file directly via the
  // `heal-claude` edge function. Splice the new content into local state so
  // the preview reloads without a full re-generation.
  const handleClaudeHealed = useCallback((path: string, content: string) => {
    setProject((prev) => {
      if (!prev) return prev;
      const idx = prev.files.findIndex((f) => f.path === path);
      const updatedFile: ProjectFile = {
        path,
        content,
        updatedAt: Date.now(),
      };
      const files =
        idx === -1
          ? [...prev.files, updatedFile]
          : prev.files.map((f, i) => (i === idx ? updatedFile : f));
      return { ...prev, files, updatedAt: Date.now() };
    });
  }, []);

  const { resetHeal } = useBuilderHeal({
    project,
    loading,
    onHealPrompt: (prompt) => handleSend(prompt),
    onClaudeHealed: handleClaudeHealed,
  });

  // ─── File CRUD (separate hook) ───
  const {
    fileDialog,
    setFileDialog,
    handleFileChange,
    handleFileAction,
    applyFileOp,
  } = useBuilderFileOps({
    project,
    setProject,
    activePath,
    setActivePath,
    onAfterCreate: () => {
      if (isMobile) setMobileView("code");
      else setRightView("code");
    },
  });

  // ─── Chat mode (no file edits) ───
  const handleChat = async (text: string) => {
    const latestProject = mergeProjectSnapshot(projectRef.current ?? project);
    if (!latestProject) return;

    if (!network.online) {
      toast.warning("Offline — please reconnect to chat with the AI.");
      return;
    }

    let workingProject = latestProject;
    if (!workingProject.id) {
      try {
        const derivedName = text.trim().split("\n")[0].slice(0, 60) || "New chat";
        const created = await (createProjectPromiseRef.current ??= createProject(derivedName, ""));
        createProjectPromiseRef.current = null;
        workingProject = { ...created, messages: [], files: [], plan: null };
        setProject(workingProject);
        window.history.replaceState(window.history.state, "", `/dashboard/${created.id}`);
      } catch (err: any) {
        createProjectPromiseRef.current = null;
        toast.error(err?.message ?? "Could not create project");
        return;
      }
    }

    setLoading(true);
    try {
      const userMsg = await addMessage(workingProject.id, { role: "user", content: text, mode: "chat" });
      setProject((prev) => (prev ? { ...prev, messages: [...prev.messages, userMsg] } : prev));

      const ctx = mergeProjectSnapshot(projectRef.current ?? workingProject) ?? workingProject;
      const response = await callAI("chat", text, {
        plan: ctx.plan,
        files: ctx.files,
        projectId: workingProject.id,
      });

      const replyText = response.text || "…";
      const saved = await addMessage(workingProject.id, {
        role: "assistant",
        content: replyText,
        mode: "chat",
      });
      setProject((prev) => (prev ? { ...prev, messages: [...prev.messages, saved] } : prev));

      if (response.error) setLastFailed(text);
      else setLastFailed(null);
    } catch (err: any) {
      toast.error(err?.message ?? "Chat failed");
      setLastFailed(text);
    } finally {
      setLoading(false);
    }
  };

  // ─── Build / Edit mode (streaming file generation) ───
  // `text`             — what the USER originally typed (saved to chat history)
  // `opts.serverPrompt`— optional override for what we send to the AI; lets
  //                      auto-resume keep the original user message clean while
  //                      still passing the heavy structured "RESUME REQUEST"
  //                      blob to the backend.
  // `opts.displayText` — optional override for what's saved as the user
  //                      message (e.g. compact "▶︎RESUME:2/5:..." marker
  //                      instead of dumping the full structured prompt).
  const handleSend = async (
    text: string,
    opts: { serverPrompt?: string; displayText?: string } = {},
  ) => {
    const sendKey = `${opts.serverPrompt ?? text}::${opts.displayText ?? ""}`;
    if (sendInFlightKeyRef.current === sendKey) return;
    sendInFlightKeyRef.current = sendKey;

    const latestProject = mergeProjectSnapshot(projectRef.current ?? project);
    if (!latestProject) {
      // Project not ready yet — keep the user's text so they don't have to retype,
      // and let them know it'll go through once loading completes.
      toast.info("Workspace still loading — try again in a moment.");
      sendInFlightKeyRef.current = null;
      return;
    }
    if (!text.startsWith("The live preview crashed")) resetHeal();

    if (!network.online) {
      setQueue((q) => [...q, text]);
      const note: ChatMessage = {
        id: `queued-${Date.now()}`,
        role: "assistant",
        content: `📥 Queued — you're offline. I'll send "${text.slice(0, 60)}${text.length > 60 ? "…" : ""}" as soon as you're back online.`,
        mode: "chat",
        createdAt: Date.now(),
      };
      setProject((prev) =>
        prev
          ? {
              ...prev,
              messages: [
                ...prev.messages,
                { id: `user-${Date.now()}`, role: "user", content: text, mode: "chat", createdAt: Date.now() },
                note,
              ],
            }
          : prev,
      );
      toast.warning("Offline — message queued", {
        description: "It'll send automatically when your connection returns.",
      });
      sendInFlightKeyRef.current = null;
      return;
    }

    let workingProject = latestProject;
    if (!workingProject.id) {
      try {
        const derivedName = text.trim().split("\n")[0].slice(0, 60) || "New chat";
        const created = await (createProjectPromiseRef.current ??= createProject(derivedName, ""));
        createProjectPromiseRef.current = null;
        workingProject = { ...created, messages: [], files: [], plan: null };
        setProject(workingProject);
        window.history.replaceState(window.history.state, "", `/dashboard/${created.id}`);
      } catch (err: any) {
        createProjectPromiseRef.current = null;
        toast.error(err?.message ?? "Could not create project");
        sendInFlightKeyRef.current = null;
        return;
      }
    }

    const hasFiles = workingProject.files.length > 0;
    const mode: ChatMode = hasFiles ? "edit" : "generate";
    // Server prompt: caller-supplied override wins; otherwise normalize.
    const finalText = opts.serverPrompt ?? normalizeResumePrompt(text, workingProject);
    const isResume = finalText !== text;
    if (!isResume && !text.startsWith("The live preview crashed")) {
      lastBuildIntentRef.current = text;
    }
    // What we save in chat history: a compact resume badge marker, or the
    // user's original text. NEVER the giant structured prompt.
    const visibleContent = opts.displayText ?? text;

    setLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const newFiles: ProjectFile[] = [];
    let statusLog = "";

    try {
      const userMsg = await addMessage(workingProject.id, { role: "user", content: visibleContent, mode });
      setProject((prev) => (prev ? { ...prev, messages: [...prev.messages, userMsg] } : prev));

      setRightView("code");
      if (isMobile) setMobileView("code");

      const statusMsgId = `status-${Date.now()}`;
      const buildStartedAt = Date.now();
      const headlineContent = hasFiles
        ? (isResume ? "▶️ Resuming your build…" : "✏️ Updating your app…")
        : "🚀 Building your app…";
      const statusMsg: ChatMessage = {
        id: statusMsgId,
        role: "assistant",
        // Keep content empty/short — all the noisy per-step text now lives in
        // the BuildProgressCard rendered from `buildEvents`. The chat bubble
        // shows just a clean summary line.
        content: "",
        mode,
        createdAt: Date.now(),
        buildEvents: [],
        buildStatus: "running",
        buildStartedAt,
      };
      setProject((prev) => (prev ? { ...prev, messages: [...prev.messages, statusMsg] } : prev));

      // statusLog kept for the auto-resume prompt construction (server-side
      // context only — never rendered to the user any more).
      statusLog = headlineContent + "\n";

      // Classify a raw status string into a typed BuildEvent. The patterns
      // mirror the emoji prefixes the edge function uses — keep them in sync.
      const classify = (raw: string): { kind: BuildEvent["kind"]; path?: string; message: string } => {
        const m = raw.trim();
        const fileMatch = m.match(/`?\/?([\w./-]+\.[a-z0-9]{1,6})`?/i);
        const path = fileMatch?.[1];
        if (/^(✅|✓)/.test(m)) return { kind: "file", path, message: m.replace(/^[✅✓]\s*/, "") };
        if (/^(❌|✖|🛑)/.test(m)) return { kind: "error", path, message: m.replace(/^[❌✖🛑]\s*/, "") };
        if (/^(⚠️|⚠|⏱️|🔁|🔄|⏸️|♻️)/.test(m)) return { kind: "warn", path, message: m.replace(/^[⚠️⚠⏱️🔁🔄⏸️♻️]\s*/, "") };
        if (/^(🔧|🛠️|🛡️|🧹|🧠|🔍|🩹)/.test(m)) return { kind: "fix", path, message: m.replace(/^[🔧🛠️🛡️🧹🧠🔍🩹]\s*/, "") };
        if (/^(🚀|🎯|✨|🎉|📋|📦|🧠|▶️|🏁)/.test(m)) return { kind: "milestone", path, message: m.replace(/^[🚀🎯✨🎉📋📦🧠▶️🏁]\s*/, "") };
        if (/^(📝|📄|✏️|📂)/.test(m)) return { kind: "info", path, message: m.replace(/^[📝📄✏️📂]\s*/, "") };
        return { kind: "info", path, message: m };
      };

      const pushEvent = (raw: string) => {
        statusLog += raw + "\n";
        const { kind, path, message } = classify(raw);
        const ev: BuildEvent = {
          id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          kind,
          path,
          message,
          at: Date.now(),
        };
        setProject((prev) =>
          prev
            ? {
                ...prev,
                messages: prev.messages.map((msg) =>
                  msg.id === statusMsgId
                    ? { ...msg, buildEvents: [...(msg.buildEvents ?? []), ev] }
                    : msg,
                ),
              }
            : prev,
        );
      };

      const finalizeBuild = (
        finalContent: string,
        finalStatus: "done" | "error",
      ) => {
        const endedAt = Date.now();
        setProject((prev) =>
          prev
            ? {
                ...prev,
                messages: prev.messages.map((msg) =>
                  msg.id === statusMsgId
                    ? {
                        ...msg,
                        content: finalContent,
                        buildStatus: finalStatus,
                        buildEndedAt: endedAt,
                      }
                    : msg,
                ),
              }
            : prev,
        );
      };

      const streamContext = mergeProjectSnapshot(projectRef.current ?? workingProject) ?? workingProject;

      await streamAI(
        mode,
        finalText,
        { plan: streamContext.plan, files: streamContext.files, projectId: workingProject.id },
        (event) => {
          if (event.type === "status") {
            pushEvent(event.message);
          } else if (event.type === "debug") {
            // Internal noise (auto-fix details, semantic patches). Stored as
            // a "debug" build event — hidden by default in the UI behind a
            // "Show details" toggle inside BuildProgressCard.
            const ev: BuildEvent = {
              id: `dbg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              kind: "debug",
              path: event.path,
              message: event.message,
              at: Date.now(),
            };
            setProject((prev) =>
              prev
                ? {
                    ...prev,
                    messages: prev.messages.map((msg) =>
                      msg.id === statusMsgId
                        ? { ...msg, buildEvents: [...(msg.buildEvents ?? []), ev] }
                        : msg,
                    ),
                  }
                : prev,
            );
          } else if (event.type === "stub") {
            const file: ProjectFile = { path: event.path, content: event.content, updatedAt: Date.now() };
            setProject((prev) => {
              if (!prev) return prev;
              if (prev.files.some((f) => f.path === file.path)) return prev;
              return { ...prev, files: [...prev.files, file] };
            });
            upsertFiles(workingProject.id, [file]).catch((e) => console.error("save stub", e));
          } else if (event.type === "file") {
            const file: ProjectFile = { path: event.path, content: event.content, updatedAt: Date.now() };
            newFiles.push(file);
            pushEvent(`✅ \`${event.path}\``);
            setProject((prev) => {
              if (!prev) return prev;
              const others = prev.files.filter((f) => f.path !== file.path);
              return { ...prev, files: [...others, file] };
            });
            setActivePath(event.path);
            upsertFiles(workingProject.id, [file]).catch((e) => console.error("save file", e));
          } else if (event.type === "ask_user") {
            pushEvent(`❓ ${event.question}`);
            agent.setBuildModeQuestion(
              {
                id: event.id,
                question: event.question,
                options: event.options,
                allowOther: event.allow_other,
              },
              text,
            );
          } else if (event.type === "done") {
            (window as any).__autoContinueCount = 0;
            // Build clean summary that gets PERSISTED to chat_messages — short,
            // human-friendly. The full event log lives only in memory inside
            // the BuildProgressCard and is dropped on reload.
            statusLog = event.summary;
            finalizeBuild(event.summary, "done");
            // Persist the summary only (buildEvents are dropped — they are
            // transient by design and not part of the ChatMessage DB schema).
            addMessage(workingProject.id, { role: "assistant", content: event.summary, mode }).then((saved) => {
              setProject((prev) =>
                prev
                  ? {
                      ...prev,
                      messages: prev.messages.map((msg) =>
                        msg.id === statusMsgId
                          ? { ...saved, buildEvents: msg.buildEvents, buildStatus: "done", buildStartedAt: msg.buildStartedAt, buildEndedAt: msg.buildEndedAt }
                          : msg,
                      ),
                    }
                  : prev,
              );
            });
            if (newFiles.length > 0) {
              setRightView("preview");
              if (isMobile) setMobileView("preview");
            }
          } else if (event.type === "error") {
            pushEvent(`❌ ${event.message}`);
            const isResumable = /closed the connection|Connection dropped|Connection failed|network|timeout|fetch failed|AI request failed|rate limit|502|503|504|ECONN/i.test(event.message);
            const latestSnapshot = mergeProjectSnapshot(projectRef.current ?? workingProject, newFiles) ?? workingProject;
            const hasProgress = latestSnapshot.files.length > 0;
            const autoContinueCount = (window as any).__autoContinueCount ?? 0;
            if (isResumable && autoContinueCount < 5) {
              const nextAttempt = autoContinueCount + 1;
              (window as any).__autoContinueCount = nextAttempt;
              const baseIntent = lastBuildIntentRef.current || text;
              const serverPrompt = hasProgress
                ? buildAutoResumePrompt(text, statusLog, latestSnapshot, newFiles, lastBuildIntentRef.current)
                : text;
              const displayText = hasProgress
                ? buildResumeMarker(nextAttempt, 5, baseIntent)
                : text;
              pushEvent(`🔁 Auto-resuming (attempt ${nextAttempt}/5)…`);
              setTimeout(
                () => handleSend(text, { serverPrompt, displayText }),
                1500,
              );
            } else {
              (window as any).__autoContinueCount = 0;
              finalizeBuild(`❌ ${event.message}`, "error");
              toast.error(event.message);
              setLastFailed(text);
            }
          }
        },
        controller.signal,
      );
      setLastFailed(null);
    } catch (e: any) {
      if (e?.name === "AbortError" || /aborted/i.test(e?.message ?? "")) {
        const wasManualStop = (window as any).__manualStop === true;
        (window as any).__manualStop = false;
        const latestSnapshot = mergeProjectSnapshot(projectRef.current ?? workingProject, newFiles) ?? workingProject;
        const partialNote = `⏸️ Stopped${wasManualStop ? " by user" : ""}. ${latestSnapshot.files.length > 0 ? 'Type "continue" to resume from here.' : ""}`;
        try {
          await addMessage(workingProject.id, { role: "assistant", content: partialNote, mode });
          setProject((prev) =>
            prev
              ? {
                  ...prev,
                  messages: [
                    ...prev.messages,
                    {
                      id: `stopped-${Date.now()}`,
                      role: "assistant",
                      content: partialNote,
                      mode,
                      createdAt: Date.now(),
                    },
                  ],
                }
              : prev,
          );
        } catch {
          /* no-op */
        }
      } else if (!navigator.onLine) {
        setQueue((q) => [...q, text]);
        toast.warning("Connection lost — message re-queued for when you're back online.");
      } else {
        const autoContinueCount = (window as any).__autoContinueCount ?? 0;
        const latestSnapshot = mergeProjectSnapshot(projectRef.current ?? workingProject, newFiles) ?? workingProject;
        const hasProgress = latestSnapshot.files.length > 0;
        if (autoContinueCount < 5 && navigator.onLine) {
          const nextAttempt = autoContinueCount + 1;
          (window as any).__autoContinueCount = nextAttempt;
          const baseIntent = lastBuildIntentRef.current || text;
          const serverPrompt = hasProgress
            ? buildAutoResumePrompt(text, statusLog, latestSnapshot, newFiles, lastBuildIntentRef.current)
            : text;
          const displayText = hasProgress
            ? buildResumeMarker(nextAttempt, 5, baseIntent)
            : text;
          toast.info(`🔁 Auto-resuming (attempt ${nextAttempt}/5)…`);
          setTimeout(
            () => handleSend(text, { serverPrompt, displayText }),
            1500,
          );
        } else {
          (window as any).__autoContinueCount = 0;
          toast.error(e.message || "AI request failed", {
            action: { label: "Retry", onClick: () => handleSend(text) },
          });
          setLastFailed(text);
        }
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
      sendInFlightKeyRef.current = null;
    }
  };

  // ─── Drain queued offline messages ───
  useEffect(() => {
    if (!network.online || queue.length === 0 || loading || !project) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    toast.success(`Back online — sending ${rest.length + 1} queued message${rest.length ? "s" : ""}…`);
    handleSend(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, network.online, project, queue]);

  const handleRetry = useCallback(() => {
    if (!lastFailed) return;
    const text = lastFailed;
    setLastFailed(null);
    handleSend(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastFailed]);

  // One-click resume after an interrupted build. Sends a structured prompt
  // that triggers the server-side checkpoint resume path (pending_paths in
  // project_plans) instead of re-planning from scratch.
  const handleResumeBuild = useCallback(() => {
    if (loading) return;
    handleSend("continue from where you stopped");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // File CRUD handlers live in `useBuilderFileOps` (see hook init above).

  if (!project) {
    return <WorkspaceLoader label={authLoading ? "Checking access…" : "Loading workspace…"} />;
  }

  const normalizePath = (p: string) => p.replace(/^\.?\//, "");
  const activeFile = project.files.find((f) => normalizePath(f.path) === normalizePath(activePath)) ?? null;
  const hasProjectFiles = project.files.length > 0;
  const previewNode = hasProjectFiles ? (
    <Suspense fallback={<PreviewFallback filesReady />}>
      <LazyPreviewPanel files={project.files} />
    </Suspense>
  ) : (
    <PreviewFallback />
  );

  // ─── Chat panel send dispatcher: routes to chat / agent / build by mode ───
  const handlePanelSend = ({
    text,
    mode: chatMode,
    attachments,
  }: {
    text: string;
    mode: "chat" | "agent" | string;
    attachments: { kind: string; name: string; mime?: string; content: string }[];
  }) => {
    const attachBlock =
      attachments.length === 0
        ? ""
        : "\n\n---\n**Attachments:**\n" +
          attachments
            .map((a) =>
              a.kind === "image"
                ? `- 🖼 \`${a.name}\` (${a.mime || "image"})`
                : `- 📎 \`${a.name}\`\n\n\`\`\`\n${a.content.slice(0, 4000)}\n\`\`\``,
            )
            .join("\n");
    const fullText = (text || "(see attachments)") + attachBlock;
    if (chatMode === "chat") handleChat(fullText);
    else agent.handleAgent(fullText); // "agent" (default) — Build mode retired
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
      />

      {isMobile ? (
        <div className="flex-1 min-h-0 flex flex-col">
          <motion.div
            className="flex-1 min-h-0 relative touch-pan-y"
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.18}
            dragMomentum={false}
            onDragEnd={(_, info) => {
              const SWIPE_THRESHOLD = 60;
              const VELOCITY_THRESHOLD = 350;
              const dx = info.offset.x;
              const vx = info.velocity.x;
              const idx = MOBILE_TABS.indexOf(mobileView);
              if ((dx < -SWIPE_THRESHOLD || vx < -VELOCITY_THRESHOLD) && idx < MOBILE_TABS.length - 1) {
                haptic("selection");
                setMobileView(MOBILE_TABS[idx + 1]);
              } else if ((dx > SWIPE_THRESHOLD || vx > VELOCITY_THRESHOLD) && idx > 0) {
                haptic("selection");
                setMobileView(MOBILE_TABS[idx - 1]);
              }
            }}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={mobileView}
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.18 }}
                className="absolute inset-0 h-full"
              >
                {mobileView === "chat" && (
                  <ChatPanel
                    messages={project.messages}
                    onSend={handlePanelSend}
                    loading={loading}
                    onStop={handleStop}
                    existingPaths={new Set(project.files.map((f) => f.path))}
                    activePath={activePath}
                    onOpenFile={(path) => {
                      setActivePath(path);
                      setMobileView("code");
                    }}
                    projectFiles={project.files}
                    lastFailed={lastFailed}
                    onRetry={handleRetry}
                    onResumeBuild={handleResumeBuild}
                    agentSteps={agent.agentSteps}
                    agentQuestion={agent.agentQuestion}
                    onAgentAnswer={agent.handleAgentAnswer}
                    agentAnswerError={agent.agentAnswerError}
                    onRetryAgentAnswer={agent.handleRetryAgentAnswer}
                    agentIteration={agent.agentIteration}
                  />
                )}
                {mobileView === "code" && (
                  <div className="h-full flex flex-col bg-[hsl(var(--bg-subtle))]">
                    <MobileFileTreeDrawer
                      files={project.files}
                      activePath={activePath}
                      onSelect={setActivePath}
                      onAction={handleFileAction}
                    />
                    <div className="flex-1 min-h-0">
                      <CodeEditor file={activeFile} onChange={handleFileChange} allFiles={project.files} projectName={project.name} />
                    </div>
                  </div>
                )}
                {mobileView === "preview" && (
                  <div className="h-full relative">
                    {previewNode}
                    <motion.button
                      initial={{ opacity: 0, scale: 0.6, y: 20 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={{ type: "spring", stiffness: 380, damping: 24, delay: 0.15 }}
                      whileTap={{ scale: 0.92 }}
                      onClick={() => {
                        haptic("medium");
                        setMobileView("chat");
                      }}
                      className="absolute right-4 bottom-4 z-30 size-14 rounded-full bg-gradient-primary text-background shadow-[0_10px_28px_-8px_hsl(var(--primary)/0.7),0_0_0_1px_hsl(var(--primary)/0.3)] flex items-center justify-center active:scale-95"
                      style={{ marginBottom: "env(safe-area-inset-bottom)" }}
                      aria-label="Chat with AI"
                    >
                      <MessageSquare size={22} />
                      <span className="absolute -top-1 -right-1 size-3 rounded-full bg-success ring-2 ring-[hsl(var(--bg-subtle))]" />
                    </motion.button>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </motion.div>

          <BuilderMobileNav mobileView={mobileView} setMobileView={setMobileView} />
        </div>
      ) : (
        <ResizablePanelGroup direction="horizontal" className="flex-1 min-h-0">
          <ResizablePanel defaultSize={38} minSize={28} maxSize={55}>
            <ChatPanel
              messages={project.messages}
              onSend={handlePanelSend}
              loading={loading}
              onStop={handleStop}
              existingPaths={new Set(project.files.map((f) => f.path))}
              activePath={activePath}
              onOpenFile={(path) => {
                setActivePath(path);
                setRightView("code");
              }}
              projectFiles={project.files}
              lastFailed={lastFailed}
              onRetry={handleRetry}
              onResumeBuild={handleResumeBuild}
              agentSteps={agent.agentSteps}
              agentQuestion={agent.agentQuestion}
              onAgentAnswer={agent.handleAgentAnswer}
              agentAnswerError={agent.agentAnswerError}
              onRetryAgentAnswer={agent.handleRetryAgentAnswer}
              agentIteration={agent.agentIteration}
            />
          </ResizablePanel>

          <ResizableHandle withHandle />

          <ResizablePanel defaultSize={62} minSize={40}>
            <AnimatePresence mode="wait">
              <motion.div
                key={rightView}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="h-full"
              >
                {rightView === "code" ? (
                  <ResizablePanelGroup direction="horizontal">
                    <ResizablePanel defaultSize={22} minSize={12} maxSize={40} collapsible>
                      <div className="h-full bg-[hsl(var(--bg-subtle))] border-r border-[hsl(0_0%_100%/0.06)]">
                        <FileTree
                          files={project.files}
                          activePath={activePath}
                          onSelect={(path) => {
                            setActivePath(path);
                            setRightView("code");
                          }}
                          onAction={handleFileAction}
                        />
                      </div>
                    </ResizablePanel>
                    <ResizableHandle />
                    <ResizablePanel defaultSize={78}>
                      <CodeEditor file={activeFile} onChange={handleFileChange} allFiles={project.files} projectName={project.name} />
                    </ResizablePanel>
                  </ResizablePanelGroup>
                ) : rightView === "cloud" ? (
                  <div className="h-full overflow-y-auto bg-[hsl(var(--bg-subtle))]">
                    <SupabaseCloudPanel projectId={project.id} />
                  </div>
                ) : (
                  previewNode
                )}
              </motion.div>
            </AnimatePresence>
          </ResizablePanel>
        </ResizablePanelGroup>
      )}

      {/* File CRUD dialogs — controlled centrally so any tree (desktop or mobile) can trigger */}
      <RenameFileDialog
        open={fileDialog?.kind === "rename"}
        onOpenChange={(v) => !v && setFileDialog(null)}
        currentPath={fileDialog?.kind === "rename" ? fileDialog.path : ""}
        existingPaths={new Set(project.files.map((f) => f.path))}
        onConfirm={(np) =>
          fileDialog?.kind === "rename" && applyFileOp("rename", fileDialog.path, np)
        }
      />
      <DeleteFileDialog
        open={fileDialog?.kind === "delete"}
        onOpenChange={(v) => !v && setFileDialog(null)}
        path={fileDialog?.kind === "delete" ? fileDialog.path : ""}
        onConfirm={() =>
          fileDialog?.kind === "delete" && applyFileOp("delete", fileDialog.path)
        }
      />
      <NewFileDialog
        open={fileDialog?.kind === "new"}
        onOpenChange={(v) => !v && setFileDialog(null)}
        existingPaths={new Set(project.files.map((f) => f.path))}
        defaultDir={fileDialog?.kind === "new" ? fileDialog.path : "src/"}
        onConfirm={(p) => applyFileOp("create", p)}
      />
    </div>
  );
};

export default Builder;
