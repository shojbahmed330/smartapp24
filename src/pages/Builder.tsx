import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, FileCode, Eye, Share2, Rocket, Save, MessageSquare, FolderOpen, Smartphone, Database } from "lucide-react";
import { BuildAPKDialog } from "@/components/builder/BuildAPKDialog";
import { SupabaseCloudPanel } from "@/components/builder/SupabaseCloudPanel";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { NetworkStatusBanner } from "@/components/NetworkStatusBanner";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { ChatPanel } from "@/components/builder/ChatPanel";
import { FileTree } from "@/components/builder/FileTree";
import { MobileFileTreeDrawer } from "@/components/builder/MobileFileTreeDrawer";
import { CodeEditor } from "@/components/builder/CodeEditor";
import { UserMenu } from "@/components/UserMenu";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
import {
  loadProject,
  addMessage,
  upsertFiles,
  updateFileContent,
  createProject,
  type ChatMode,
  type Project,
  type ChatMessage,
  type ProjectFile,
} from "@/lib/store";
import { streamAI, callAI } from "@/lib/ai";
import { runAgent, type AgentMessage } from "@/lib/aiAgent";
import type { TimelineStep } from "@/components/builder/AgentTimeline";
import {
  saveAgentSession,
  loadAgentSession,
  clearAgentSession,
  purgeExpiredAgentSessions,
} from "@/lib/agentSession";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { haptic } from "@/lib/haptics";

type RightView = "preview" | "code" | "cloud";
type MobileView = "chat" | "code" | "preview";

const MOBILE_TABS: MobileView[] = ["chat", "code", "preview"];
const LazyPreviewPanel = lazy(() =>
  import("@/components/builder/PreviewPanel").then((module) => ({ default: module.PreviewPanel })),
);

const WorkspaceLoader = ({ label }: { label: string }) => (
  <div className="min-h-[100dvh] flex items-center justify-center text-[hsl(var(--foreground-muted))] gap-2 font-mono text-sm">
    <div className="size-2 rounded-full bg-primary animate-pulse" />
    {label}
  </div>
);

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
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(false);
  const [activePath, setActivePath] = useState<string>("");
  const [rightView, setRightView] = useState<RightView>("preview");
  const [mobileView, setMobileView] = useState<MobileView>("chat");
  const [lastFailed, setLastFailed] = useState<string | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  // Agent mode state — separate from streamAI/build mode so the two can co-exist.
  const [agentSteps, setAgentSteps] = useState<TimelineStep[]>([]);
  const [agentQuestion, setAgentQuestion] = useState<{
    id: string;
    question: string;
    options: string[];
    allowOther?: boolean;
  } | null>(null);
  // Pre-filled retry state when an agent answer submission fails (network/server).
  const [agentAnswerError, setAgentAnswerError] = useState<{
    answer: string;
    message: string;
  } | null>(null);
  const agentHistoryRef = useRef<AgentMessage[]>([]);
  // Full OpenAI-format conversation echoed by the backend on `paused`.
  // Round-tripped verbatim on resume so tool_call_ids stay intact.
  const agentResumedHistoryRef = useRef<any[]>([]);
  // The original user message that started the current agent run — needed
  // so multi-question chains keep the same logical "task" thread.
  const agentOriginalMessageRef = useRef<string>("");
  // The pending question text — we wrap the user's answer with it so the
  // LLM clearly sees which question is being answered.
  const agentPendingQuestionRef = useRef<string>("");
  // Tracks which chat mode the pending question came from ("agent" | "build")
  // so submitAgentAnswer knows whether to call handleAgent or handleSend.
  const pendingQuestionModeRef = useRef<"agent" | "build">("agent");
  const agentRunningRef = useRef(false);
  const network = useNetworkStatus();
  const healAttemptsRef = useRef(0);
  const lastHealedErrorRef = useRef<string>("");
  const healHistoryRef = useRef<string[]>([]);
  const autoPromptFiredRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const projectRef = useRef<Project | null>(null);
  const lastBuildIntentRef = useRef("");
  const MAX_HEAL_ATTEMPTS = 3;
  const [buildDialogOpen, setBuildDialogOpen] = useState(false);

  const handleStop = () => {
    (window as any).__manualStop = true;
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    toast.info("Generation stopped. Type 'continue' to resume from where it left off.");
  };

  const isGeneratedFallbackContent = (content: string | null | undefined): boolean => {
    const text = String(content ?? "");
    return /Generator hit an error on App\.tsx|placeholder · retry to generate|Placeholder — generation failed|Ask the AI to "fix [^"]+" to retry|baseline shell|App ready/i.test(text);
  };

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  const normalizeResumePrompt = (
    text: string,
    snapshot: Project | null = project,
    recentGenerationLogOverride?: string,
  ): string => {
    if (!snapshot?.files.length) return text;
    const isResume = /\b(resume|continue|keep going|pick up where|where you stopped|finish|complete)\b|continue from where|next theke|start koro|suru koro|shuru koro|theke\s+(?:suru|shuru)\s+koro|(?:jei|je|jey|jekhane|jeikhane).*?(?:ses|shesh).*?(?:korcho|korecho|hoise|hoyeche)/i.test(text);
    if (!isResume) return text;

    const realFiles = snapshot.files.filter((file) => !isGeneratedFallbackContent(file.content)).map((file) => file.path);
    const placeholders = snapshot.files.filter((file) => isGeneratedFallbackContent(file.content)).map((file) => file.path);
    const recentGenerationLog =
      recentGenerationLogOverride?.slice(-3500) ||
      [...snapshot.messages]
        .reverse()
        .find((message) => message.role === "assistant" && /(Will create|Will patch|Writing|Patching|Chunk|Syntax error|Skipped|Generated)/i.test(message.content))
        ?.content
        .slice(-3500);

    return `${text}

---
**RESUME REQUEST**
Continue the SAME existing app. Do NOT create a new plan. Do NOT rewrite these completed files:
${realFiles.length ? realFiles.map((path) => `- ${path}`).join("\n") : "- (none yet)"}

Regenerate placeholder/broken files first, then add only truly missing files:
${placeholders.length ? placeholders.map((path) => `- ${path}`).join("\n") : "- (none detected)"}
${recentGenerationLog ? `\nRecent generation log — use this to continue from the exact last unfinished file, not to re-plan:\n\`\`\`\n${recentGenerationLog}\n\`\`\`` : ""}

Keep the original app idea and continue from the next unfinished file.`;
  };

  const buildAutoResumePrompt = (originalText: string, statusLog: string, newFiles: ProjectFile[] = []) => {
    const latestProject = projectRef.current;
    if (!latestProject) return originalText;
    const baseIntent = /^(continue|resume|keep going|finish|complete)$/i.test(originalText.trim())
      ? lastBuildIntentRef.current || originalText
      : originalText;

    const mergedFiles = new Map<string, ProjectFile>();
    for (const file of latestProject.files) mergedFiles.set(file.path, file);
    for (const file of newFiles) mergedFiles.set(file.path, file);

    const snapshot: Project = {
      ...latestProject,
      files: Array.from(mergedFiles.values()),
    };

    return normalizeResumePrompt(
      `${baseIntent}\n\nContinue from where you stopped. Do NOT start over, switch app domain, or create a different file plan.`,
      snapshot,
      statusLog,
    );
  };

  const extractCulprit = (
    text: string,
    files: ProjectFile[],
  ): { path: string | null; line: number | null; column: number | null } => {
    if (!text) return { path: null, line: null, column: null };
    const paths = files.map((f) => f.path);
    let bestMatch: { path: string; line: number | null; column: number | null } | null = null;
    for (const p of paths) {
      const needle = p.replace(/^\//, "");
      const idx = text.indexOf(needle);
      if (idx === -1) continue;
      const tail = text.slice(idx + needle.length, idx + needle.length + 32);
      const m = tail.match(/^:(\d+)(?::(\d+))?/);
      const line = m ? parseInt(m[1], 10) : null;
      const column = m && m[2] ? parseInt(m[2], 10) : null;
      bestMatch = { path: p, line, column };
    }
    const compStackRe = /\(at\s+([^\s:)]+):(\d+)(?::(\d+))?\)/g;
    let m: RegExpExecArray | null;
    while ((m = compStackRe.exec(text))) {
      const fileName = m[1];
      const matchPath = paths.find((p) => p.endsWith(fileName) || p.endsWith("/" + fileName));
      if (matchPath) {
        bestMatch = { path: matchPath, line: parseInt(m[2], 10), column: m[3] ? parseInt(m[3], 10) : null };
      }
    }
    return bestMatch ?? { path: null, line: null, column: null };
  };

  const buildCodeWindow = (file: ProjectFile, line: number | null): string => {
    if (!line) return "";
    const lines = file.content.split("\n");
    const start = Math.max(1, line - 6);
    const end = Math.min(lines.length, line + 6);
    return lines
      .slice(start - 1, end)
      .map((ln, i) => {
        const n = start + i;
        const marker = n === line ? ">>" : "  ";
        return `${marker} ${String(n).padStart(4)} | ${ln}`;
      })
      .join("\n");
  };

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth", { replace: true });
  }, [user, authLoading, navigate]);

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

  useEffect(() => {
    if (!id || !user) return;
    loadProject(id).then((p) => {
      if (!p) {
        toast.error("Project not found");
        navigate("/projects", { replace: true });
        return;
      }
      setProject(p);
      if (p.files.length > 0) setActivePath(p.files[0].path);

      // Restore any pending agent session for this project (within 1h TTL).
      // This brings back the QuestionCard + timeline + conversation history
      // so the loop can continue exactly where the user left off.
      const session = loadAgentSession(p.id);
      if (session) {
        console.log("[agent] restored session:", {
          steps: session.agentSteps.length,
          history: session.conversationHistory.length,
          hasQuestion: !!session.pendingQuestion,
        });
        if (session.agentSteps.length) setAgentSteps(session.agentSteps);
        if (session.pendingQuestion) setAgentQuestion(session.pendingQuestion);
        agentResumedHistoryRef.current = session.conversationHistory ?? [];
        agentPendingQuestionRef.current = session.pendingQuestionText ?? "";
        agentOriginalMessageRef.current = session.originalMessage ?? "";
        if (session.pendingQuestion) {
          toast.info("Restored your pending agent question.");
        }
      }
    });
  }, [id, user, navigate]);

  // Sweep expired sessions across all projects once on mount.
  useEffect(() => {
    purgeExpiredAgentSessions();
  }, []);

  // Persist agent session whenever its parts change (only while a run is
  // pending — i.e. there's a question or active timeline). Done events
  // explicitly clear the session below.
  useEffect(() => {
    const projectId = project?.id;
    if (!projectId) return;
    if (!agentQuestion && agentSteps.length === 0) return;
    saveAgentSession(projectId, {
      pendingQuestion: agentQuestion,
      agentSteps,
      conversationHistory: agentResumedHistoryRef.current,
      originalMessage: agentOriginalMessageRef.current,
      pendingQuestionText: agentPendingQuestionRef.current,
    });
  }, [project?.id, agentQuestion, agentSteps]);


  useEffect(() => {
    const state = location.state as { autoPrompt?: string } | null;
    if (!state?.autoPrompt || !project || autoPromptFiredRef.current || project.messages.length > 0) return;
    autoPromptFiredRef.current = true;
    navigate(location.pathname, { replace: true, state: null });
    setTimeout(() => {
      handleSend(state.autoPrompt!);
    }, 50);
  }, [location.pathname, location.state, navigate, project]);

  useEffect(() => {
    const handler = async (event: Event) => {
      const raw = (event as CustomEvent<any>).detail;
      const message = typeof raw === "string" ? raw : String(raw?.message ?? "");
      const stack = typeof raw === "string" ? raw : String(raw?.stack ?? "");
      const componentStack = typeof raw === "string" ? "" : String(raw?.componentStack ?? "");
      const detailKey = `${message}|${stack.slice(0, 200)}`;
      if (!message && !stack) return;
      if (!project || loading) return;
      if (detailKey === lastHealedErrorRef.current) return;

      if (healAttemptsRef.current >= MAX_HEAL_ATTEMPTS) {
        const culprit = extractCulprit(stack + "\n" + componentStack, project.files);
        toast.error(
          culprit.path
            ? `Auto-heal stopped after ${MAX_HEAL_ATTEMPTS} attempts — kept ${culprit.path.split("/").pop()} unchanged.`
            : `Auto-heal stopped after ${MAX_HEAL_ATTEMPTS} attempts — kept existing files unchanged.`,
        );
        lastHealedErrorRef.current = detailKey;
        return;
      }

      lastHealedErrorRef.current = detailKey;
      healAttemptsRef.current += 1;
      healHistoryRef.current.push(message);

      const culprit = extractCulprit(stack + "\n" + componentStack, project.files);
      const culpritFile = culprit.path ? project.files.find((f) => f.path === culprit.path) : null;
      const codeWindow = culpritFile ? buildCodeWindow(culpritFile, culprit.line) : "";
      const previousAttempts =
        healHistoryRef.current.length > 1
          ? `\n\n═══ PREVIOUS HEAL ATTEMPTS (do NOT repeat the same fix) ═══\n${healHistoryRef.current
              .slice(0, -1)
              .map((msg, i) => `Attempt ${i + 1}: ${msg}`)
              .join("\n")}`
          : "";

      const trimmedStack = stack.length > 1500 ? stack.slice(0, 1500) + "…" : stack;
      const trimmedCompStack = componentStack.length > 800 ? componentStack.slice(0, 800) + "…" : componentStack;
      const targetBlock = culprit.path
        ? `\n\n═══ SUSPECTED CULPRIT ═══\nFile: ${culprit.path}\nLine: ${culprit.line ?? "?"} (col ${culprit.column ?? "?"})\n${codeWindow ? `\nCode window (>> marks the suspected line):\n${codeWindow}` : ""}\n\nFix ONLY this file. Do NOT touch any other file. Do NOT re-plan the project.`
        : `\n\n(Could not pinpoint the culprit file from the stack — fix the most likely file based on the error message.)`;

      toast.info(
        `Auto-fixing preview error (attempt ${healAttemptsRef.current}/${MAX_HEAL_ATTEMPTS})${
          culprit.path ? ` — ${culprit.path.split("/").pop()}` : ""
        }…`,
      );

      const prompt = `The live preview crashed with a runtime error. Apply a SURGICAL fix to the suspected file only.\n\n═══ ERROR MESSAGE ═══\n${message || "(no message)"}\n\n═══ STACK TRACE ═══\n${trimmedStack || "(no stack)"}${trimmedCompStack ? `\n\n═══ REACT COMPONENT STACK ═══\n${trimmedCompStack}` : ""}${targetBlock}${previousAttempts}\n\nRules:\n- Edit ONLY the suspected file (or at most one closely-related file).\n- Add optional chaining / default values to fix the runtime crash.\n- Do NOT change unrelated logic or styling.\n- Do NOT re-plan the project.`;

      await handleSend(prompt);
    };

    window.addEventListener("preview-error", handler as EventListener);
    return () => window.removeEventListener("preview-error", handler as EventListener);
  }, [loading, project]);

  const resetHeal = () => {
    healAttemptsRef.current = 0;
    lastHealedErrorRef.current = "";
    healHistoryRef.current = [];
  };

  const mergeProjectSnapshot = (snapshot: Project | null | undefined, extraFiles: ProjectFile[] = []) => {
    if (!snapshot) return null;
    if (extraFiles.length === 0) return snapshot;

    const mergedFiles = new Map(snapshot.files.map((file) => [file.path, file]));
    for (const file of extraFiles) mergedFiles.set(file.path, file);

    return {
      ...snapshot,
      files: Array.from(mergedFiles.values()),
    };
  };

  // Chat mode — discuss without modifying any files. Non-streaming, fast reply.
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
        const created = await createProject(derivedName, "");
        workingProject = { ...created, messages: [], files: [], plan: null };
        setProject(workingProject);
        navigate(`/dashboard/${created.id}`, { replace: true });
      } catch (err: any) {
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

  // ─────────────────────────────────────────────────────────────────────────
  // Agent mode — multi-step autonomous loop. The edge function (`ai-agent`)
  // calls tools (read_file, write_file, ask_user, run_typecheck…) and streams
  // back structured events that we render as a live timeline.
  // ─────────────────────────────────────────────────────────────────────────
  const handleAgent = async (text: string, isResumeAnswer = false) => {
    const latestProject = mergeProjectSnapshot(projectRef.current ?? project);
    if (!latestProject) return;
    if (!network.online) {
      toast.warning("Offline — agent needs an internet connection.");
      return;
    }

    let workingProject = latestProject;
    if (!workingProject.id) {
      try {
        const derivedName = text.trim().split("\n")[0].slice(0, 60) || "Agent run";
        const created = await createProject(derivedName, "");
        workingProject = { ...created, messages: [], files: [], plan: null };
        setProject(workingProject);
        navigate(`/dashboard/${created.id}`, { replace: true });
      } catch (err: any) {
        toast.error(err?.message ?? "Could not create project");
        return;
      }
    }

    // ─── Build the message we send to the agent ───
    // FRESH turn: send the user's text as-is, reset all resume state.
    // RESUME after ask_user: wrap the answer so the LLM unambiguously sees
    // which question it's answering, and replay the prior conversation
    // (with all tool_call_ids intact) via resumedHistory.
    let agentMessage = text;
    let resumedHistory: any[] = [];

    if (!isResumeAnswer) {
      console.log("[agent] FRESH start —", text.slice(0, 80));
      agentOriginalMessageRef.current = text;
      agentPendingQuestionRef.current = "";
      agentResumedHistoryRef.current = [];
      agentHistoryRef.current = [];
      setAgentSteps([]);
      try {
        const userMsg = await addMessage(workingProject.id, {
          role: "user",
          content: text,
          mode: "chat",
        });
        setProject((prev) =>
          prev ? { ...prev, messages: [...prev.messages, userMsg] } : prev,
        );
      } catch {
        /* persistence failure shouldn't block the agent */
      }
    } else {
      const q = agentPendingQuestionRef.current || "previous question";
      agentMessage = `[Answer to "${q}"]: ${text}`;
      resumedHistory = agentResumedHistoryRef.current;
      console.log(
        `[agent] RESUME with answer="${text}" (replaying ${resumedHistory.length} msgs)`,
      );
      // Persist a friendly version of the user's answer in chat history.
      try {
        const userMsg = await addMessage(workingProject.id, {
          role: "user",
          content: text,
          mode: "chat",
        });
        setProject((prev) =>
          prev ? { ...prev, messages: [...prev.messages, userMsg] } : prev,
        );
      } catch {
        /* ignore */
      }
    }

    setAgentQuestion(null);
    setLoading(true);
    agentRunningRef.current = true;

    const controller = new AbortController();
    abortRef.current = controller;

    const toolIndex = new Map<string, number>();
    const filesTouched = new Set<string>();

    try {
      await runAgent(
        {
          projectId: workingProject.id,
          message: agentMessage,
          history: agentHistoryRef.current,
          resumedHistory,
        },
        (event) => {
          if (event.type === "thinking" && event.text) {
            console.log("[agent] thinking:", event.text.slice(0, 120));
            setAgentSteps((prev) => [
              ...prev,
              { kind: "thinking", id: `t-${prev.length}`, text: event.text },
            ]);
          } else if (event.type === "tool_call") {
            console.log("[agent] tool_call:", event.name, event.args);
            setAgentSteps((prev) => {
              toolIndex.set(event.id, prev.length);
              return [
                ...prev,
                { kind: "tool", id: event.id, name: event.name, args: event.args, status: "running" },
              ];
            });
          } else if (event.type === "tool_result") {
            const idx = toolIndex.get(event.id);
            if (idx === undefined) return;
            const ok = !(event.result && event.result.error);
            console.log("[agent] tool_result:", event.name, ok ? "ok" : "ERROR", event.result);
            setAgentSteps((prev) => {
              const next = [...prev];
              const step = next[idx];
              if (step?.kind === "tool") {
                next[idx] = { ...step, status: ok ? "ok" : "error", result: event.result };
              }
              return next;
            });
          } else if (event.type === "file_changed") {
            console.log("[agent] file_changed:", event.action, event.path);
            filesTouched.add(event.path);
            loadProject(workingProject.id).then((p) => {
              if (!p) return;
              setProject(p);
              setActivePath(event.path);
              setRightView("code");
              if (isMobile) setMobileView("code");
            });
          } else if (event.type === "ask_user") {
            console.log("[agent] ask_user:", event.question, event.options);
            agentPendingQuestionRef.current = event.question;
            pendingQuestionModeRef.current = "agent";
            setAgentQuestion({
              id: event.id,
              question: event.question,
              options: event.options,
              allowOther: event.allow_other,
            });
          } else if (event.type === "paused") {
            // Capture the full history echo so the next resume call can
            // round-trip it verbatim. Without this the LLM loses memory of
            // its own tool_calls and starts over.
            console.log(
              `[agent] paused — captured ${event.history?.length ?? 0} msgs for resume`,
            );
            agentResumedHistoryRef.current = event.history ?? [];
          } else if (event.type === "done") {
            console.log("[agent] done. files:", Array.from(filesTouched));
            const summary = event.summary || "Done.";
            addMessage(workingProject.id, { role: "assistant", content: summary, mode: "chat" })
              .then((saved) => {
                setProject((prev) => (prev ? { ...prev, messages: [...prev.messages, saved] } : prev));
              })
              .catch(() => {
                /* ignore */
              });
            if (filesTouched.size > 0) {
              loadProject(workingProject.id).then((p) => {
                if (p) setProject(p);
              });
              setRightView("preview");
              if (isMobile) setMobileView("preview");
            }
            // Clear all agent run state — next message starts fresh.
            setAgentSteps([]);
            agentHistoryRef.current = [];
            agentResumedHistoryRef.current = [];
            agentPendingQuestionRef.current = "";
            agentOriginalMessageRef.current = "";
            // Persistent session no longer needed.
            clearAgentSession(workingProject.id);
          } else if (event.type === "error") {
            console.error("[agent] error:", event.message);
            toast.error(event.message);
            setAgentSteps((prev) => [
              ...prev,
              { kind: "thinking", id: `err-${prev.length}`, text: `❌ ${event.message}` },
            ]);
          }
        },
        controller.signal,
      );
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        toast.error(err?.message ?? "Agent run failed");
      }
    } finally {
      abortRef.current = null;
      agentRunningRef.current = false;
      setLoading(false);
    }
  };

  // Last submitted answer — kept so we can retry on failure without losing context.
  const lastAgentAnswerRef = useRef<{ answer: string; question: typeof agentQuestion } | null>(null);

  const submitAgentAnswer = async (answer: string, question: typeof agentQuestion) => {
    setAgentAnswerError(null);
    // Snapshot Q→A into the timeline (idempotent — same id won't dupe React keys).
    const questionText =
      question?.question || agentPendingQuestionRef.current || "previous question";
    setAgentSteps((prev) => {
      // Avoid duplicate answered_question rows on retry.
      const last = prev[prev.length - 1];
      if (
        last?.kind === "answered_question" &&
        last.question === questionText &&
        last.answer === answer
      ) {
        return prev;
      }
      return [
        ...prev,
        {
          kind: "answered_question",
          id: `answered-${Date.now()}`,
          question: questionText,
          answer,
        },
      ];
    });
    setAgentQuestion(null);
    try {
      if (pendingQuestionModeRef.current === "build") {
        // Build mode: re-invoke handleSend with the answer wrapped so the
        // backend planner sees both the original ask + the user's choice.
        const original = agentOriginalMessageRef.current || "";
        const wrapped = original
          ? `${original}\n\n[Answer to '${questionText}']: ${answer}`
          : `[Answer to '${questionText}']: ${answer}`;
        await handleSend(wrapped);
      } else {
        await handleAgent(answer, true);
      }
    } catch (err: any) {
      const message = err?.message || "Network error — please retry.";
      setAgentAnswerError({ answer, message });
      // Re-show the question so the retry banner inside QuestionCard appears.
      setAgentQuestion(question);
    }
  };

  const handleAgentAnswer = (answer: string) => {
    lastAgentAnswerRef.current = { answer, question: agentQuestion };
    submitAgentAnswer(answer, agentQuestion);
  };

  const handleRetryAgentAnswer = () => {
    const last = lastAgentAnswerRef.current;
    if (!last) return;
    submitAgentAnswer(last.answer, last.question);
  };

  const handleSend = async (text: string) => {
    const latestProject = mergeProjectSnapshot(projectRef.current ?? project);
    if (!latestProject) return;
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
      return;
    }

    let workingProject = latestProject;
    if (!workingProject.id) {
      try {
        const derivedName = text.trim().split("\n")[0].slice(0, 60) || "New chat";
        const created = await createProject(derivedName, "");
        workingProject = { ...created, messages: [], files: [], plan: null };
        setProject(workingProject);
        navigate(`/dashboard/${created.id}`, { replace: true });
      } catch (err: any) {
        toast.error(err?.message ?? "Could not create project");
        return;
      }
    }

    const hasFiles = workingProject.files.length > 0;
    const mode: ChatMode = hasFiles ? "edit" : "generate";
    const finalText = normalizeResumePrompt(text);
    const isResume = finalText !== text;
    if (!isResume && !text.startsWith("The live preview crashed")) {
      lastBuildIntentRef.current = text;
    }

    setLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const newFiles: ProjectFile[] = [];
    let statusLog = "";

    try {
      const userMsg = await addMessage(workingProject.id, { role: "user", content: text, mode });
      setProject((prev) => (prev ? { ...prev, messages: [...prev.messages, userMsg] } : prev));

      setRightView("code");
      if (isMobile) setMobileView("code");

      const statusMsgId = `status-${Date.now()}`;
      const statusMsg: ChatMessage = {
        id: statusMsgId,
        role: "assistant",
        content: hasFiles ? (isResume ? "▶️ Resuming from where we stopped..." : "✏️ Updating your app...") : "🚀 Building your app...",
        mode,
        createdAt: Date.now(),
      };
      setProject((prev) => (prev ? { ...prev, messages: [...prev.messages, statusMsg] } : prev));

      statusLog = statusMsg.content + "\n\n";
      const updateStatus = (line: string) => {
        statusLog += line + "\n";
        setProject((prev) =>
          prev
            ? {
                ...prev,
                messages: prev.messages.map((msg) =>
                  msg.id === statusMsgId ? { ...msg, content: statusLog } : msg,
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
            updateStatus(event.message);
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
            updateStatus(`✅ \`${event.path}\``);
            setProject((prev) => {
              if (!prev) return prev;
              const others = prev.files.filter((f) => f.path !== file.path);
              return { ...prev, files: [...others, file] };
            });
            setActivePath(event.path);
            upsertFiles(workingProject.id, [file]).catch((e) => console.error("save file", e));
          } else if (event.type === "ask_user") {
            // Build mode clarifying question — surface the same QuestionCard
            // used by Agent mode. The submit handler routes back to handleSend.
            console.log("[build] ask_user:", event.question, event.options);
            agentPendingQuestionRef.current = event.question;
            agentOriginalMessageRef.current = text;
            pendingQuestionModeRef.current = "build";
            updateStatus(`❓ ${event.question}`);
            setAgentQuestion({
              id: event.id,
              question: event.question,
              options: event.options,
              allowOther: event.allow_other,
            });
          } else if (event.type === "done") {
            (window as any).__autoContinueCount = 0;
            statusLog = event.summary;
            setProject((prev) =>
              prev
                ? {
                    ...prev,
                    messages: prev.messages.map((msg) =>
                      msg.id === statusMsgId ? { ...msg, content: event.summary } : msg,
                    ),
                  }
                : prev,
            );
            addMessage(workingProject.id, { role: "assistant", content: event.summary, mode }).then((saved) => {
              setProject((prev) =>
                prev
                  ? {
                      ...prev,
                      messages: prev.messages.map((msg) => (msg.id === statusMsgId ? saved : msg)),
                    }
                  : prev,
              );
            });
            if (newFiles.length > 0) {
              setRightView("preview");
              if (isMobile) setMobileView("preview");
            }
          } else if (event.type === "error") {
            updateStatus(`❌ ${event.message}`);
            // Auto-continue on mid-stream disconnects (up to 5 times) so the user
            // doesn't have to type "continue" every time the edge function closes early.
            // Broadened pattern: also catches rate-limit, 5xx, timeouts, network errors.
            const isResumable = /closed the connection|Connection dropped|Connection failed|network|timeout|fetch failed|AI request failed|rate limit|502|503|504|ECONN/i.test(event.message);
            const latestSnapshot = mergeProjectSnapshot(projectRef.current ?? workingProject, newFiles) ?? workingProject;
            const hasProgress = latestSnapshot.files.length > 0;
            const autoContinueCount = (window as any).__autoContinueCount ?? 0;
            if (isResumable && autoContinueCount < 5) {
              (window as any).__autoContinueCount = autoContinueCount + 1;
              const resumeMsg = hasProgress ? buildAutoResumePrompt(text, statusLog, newFiles) : text;
              updateStatus(`🔁 Auto-resuming (attempt ${autoContinueCount + 1}/5)…`);
              setTimeout(() => handleSend(resumeMsg), 1500);
            } else {
              (window as any).__autoContinueCount = 0;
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
        // User-initiated stop — DON'T auto-continue here. User explicitly stopped.
        // (Auto-continue only kicks in for *server-side* drops, handled in the
        // "error" event branch above.)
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
          // no-op
        }
      } else if (!navigator.onLine) {
        setQueue((q) => [...q, text]);
        toast.warning("Connection lost — message re-queued for when you're back online.");
      } else {
        // Network/edge function error caught at fetch level (not via SSE event).
        // Try auto-continue if we have any progress + haven't exceeded the limit.
        const autoContinueCount = (window as any).__autoContinueCount ?? 0;
        const latestSnapshot = mergeProjectSnapshot(projectRef.current ?? workingProject, newFiles) ?? workingProject;
        const hasProgress = latestSnapshot.files.length > 0;
        if (autoContinueCount < 5 && navigator.onLine) {
          (window as any).__autoContinueCount = autoContinueCount + 1;
          toast.info(`🔁 Auto-resuming (attempt ${autoContinueCount + 1}/5)…`);
          setTimeout(() => handleSend(hasProgress ? buildAutoResumePrompt(text, statusLog, newFiles) : text), 1500);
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
    }
  };

  useEffect(() => {
    if (!network.online || queue.length === 0 || loading || !project) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    toast.success(`Back online — sending ${rest.length + 1} queued message${rest.length ? "s" : ""}…`);
    handleSend(next);
  }, [loading, network.online, project, queue]);

  const handleRetry = useCallback(() => {
    if (!lastFailed) return;
    const text = lastFailed;
    setLastFailed(null);
    handleSend(text);
  }, [lastFailed]);

  const handleFileChange = async (content: string) => {
    if (!project || !activePath) return;
    setProject({
      ...project,
      files: project.files.map((f) => (f.path === activePath ? { ...f, content } : f)),
    });
    try {
      await updateFileContent(project.id, activePath, content);
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const handleFileAction = (action: "rename" | "delete" | "copy" | "new", path: string) => {
    if (action === "copy" && path) {
      navigator.clipboard.writeText(path).then(() => toast.success("Path copied"));
    } else {
      toast.info(`${action[0].toUpperCase() + action.slice(1)} — coming soon`);
    }
  };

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

  return (
    <div className="flex flex-col bg-background overflow-hidden" style={{ height: "var(--app-height, 100dvh)" }}>
      <NetworkStatusBanner queuedCount={queue.length} />
      <header
        className="glass-nav h-12 md:h-12 flex items-center justify-between px-2 md:px-3 shrink-0 z-20 gap-2 pt-safe"
        style={{
          paddingLeft: "max(0.5rem, env(safe-area-inset-left))",
          paddingRight: "max(0.5rem, env(safe-area-inset-right))",
        }}
      >
        <div className="flex items-center gap-1.5 md:gap-2 min-w-0 flex-1">
          <Link
            to="/projects"
            className="text-[hsl(var(--foreground-muted))] hover:text-foreground p-1.5 rounded-md hover:bg-[hsl(0_0%_100%/0.06)] transition-colors shrink-0"
            aria-label="Back to projects"
            title="Back to all projects"
          >
            <ArrowLeft size={16} />
          </Link>
          <div className="hidden md:flex items-center gap-2 min-w-0">
            <Logo size="sm" />
            <div className="h-4 w-px bg-[hsl(0_0%_100%/0.08)] mx-1" />
          </div>
          <Link
            to="/projects"
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] transition-colors shrink-0 text-[12px] font-medium"
            aria-label="All projects"
            title="All projects"
          >
            <FolderOpen size={14} />
            <span className="hidden sm:inline">Projects</span>
          </Link>
          <div className="text-[13px] md:text-sm font-medium truncate flex-1 md:max-w-[200px] md:flex-initial text-foreground">
            {project.name}
          </div>
          <span className="text-[10px] font-mono text-[hsl(var(--foreground-subtle))] hidden md:inline ml-2">
            {project.files.length} files
          </span>
        </div>

        <div className="hidden md:flex items-center gap-0.5 p-0.5 bg-[hsl(var(--bg-muted))] border border-[hsl(0_0%_100%/0.06)] rounded-md">
          <button
            onClick={() => setRightView("code")}
            className={`px-2.5 py-1 text-xs font-medium rounded flex items-center gap-1.5 transition-colors duration-150 ${
              rightView === "code"
                ? "bg-[hsl(var(--bg-elevated))] text-foreground shadow-xs"
                : "text-[hsl(var(--foreground-muted))] hover:text-foreground"
            }`}
          >
            <FileCode size={11} /> Code
          </button>
          <button
            onClick={() => setRightView("preview")}
            className={`px-2.5 py-1 text-xs font-medium rounded flex items-center gap-1.5 transition-colors duration-150 ${
              rightView === "preview"
                ? "bg-[hsl(var(--bg-elevated))] text-foreground shadow-xs"
                : "text-[hsl(var(--foreground-muted))] hover:text-foreground"
            }`}
          >
            <Eye size={11} /> Preview
          </button>
          <button
            onClick={() => setRightView("cloud")}
            className={`px-2.5 py-1 text-xs font-medium rounded flex items-center gap-1.5 transition-colors duration-150 ${
              rightView === "cloud"
                ? "bg-[hsl(var(--bg-elevated))] text-foreground shadow-xs"
                : "text-[hsl(var(--foreground-muted))] hover:text-foreground"
            }`}
          >
            <Database size={11} /> Cloud
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<Save size={13} />}
            className="hidden lg:inline-flex h-8"
            disabled={loading || !project}
            onClick={() => {
              if (loading) return;
              toast.success("All changes saved", {
                description: "Your project is auto-saved as you build.",
              });
            }}
            title={loading ? "Saving…" : "All changes saved automatically"}
          >
            <span className="text-xs">{loading ? "Saving…" : "Saved"}</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="h-8 px-2 md:px-3"
            disabled={!project}
            onClick={async () => {
              if (!project) return;
              const url = `${window.location.origin}/dashboard/${project.id}`;
              try {
                if (navigator.share) {
                  await navigator.share({ title: project.name || "My project", url });
                } else {
                  await navigator.clipboard.writeText(url);
                  toast.success("Project link copied", { description: url });
                }
              } catch (err: any) {
                if (err?.name !== "AbortError") {
                  try {
                    await navigator.clipboard.writeText(url);
                    toast.success("Project link copied", { description: url });
                  } catch {
                    toast.error("Could not share link");
                  }
                }
              }
            }}
            title="Share project link"
          >
            <Share2 size={13} />
            <span className="hidden md:inline text-xs ml-1.5">Share</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="h-8 px-2 md:px-3"
            disabled={!project}
            onClick={() => setBuildDialogOpen(true)}
            title="Build Android APK"
          >
            <Smartphone size={13} />
            <span className="hidden md:inline text-xs ml-1.5">Build APK</span>
          </Button>
          <Button
            size="sm"
            variant="primary"
            className="h-8 px-2 md:px-3"
            disabled={!project || project.files.length === 0}
            onClick={() => {
              toast.info("Publish your app", {
                description:
                  "Click the Publish button at the top-right of the editor to deploy your app to a live URL.",
                duration: 6000,
              });
            }}
            title="Publish to a live URL"
          >
            <Rocket size={13} />
            <span className="hidden md:inline text-xs ml-1.5">Publish</span>
          </Button>
          <UserMenu variant="compact" />
          {project && (
            <BuildAPKDialog
              open={buildDialogOpen}
              onOpenChange={setBuildDialogOpen}
              projectId={project.id}
            />
          )}
        </div>
      </header>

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
                    onSend={({ text, mode: chatMode, attachments }) => {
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
                      else if (chatMode === "agent") handleAgent(fullText);
                      else handleSend(fullText);
                    }}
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
                    agentSteps={agentSteps}
                    agentQuestion={agentQuestion}
                    onAgentAnswer={handleAgentAnswer}
                    agentAnswerError={agentAnswerError}
                    onRetryAgentAnswer={handleRetryAgentAnswer}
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

          <nav
            className="shrink-0 grid grid-cols-3 bg-[hsl(var(--bg-elevated))] border-t border-[hsl(0_0%_100%/0.08)] backdrop-blur-xl"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          >
            {(
              [
                { key: "chat", icon: MessageSquare, label: "Chat" },
                { key: "code", icon: FileCode, label: "Code" },
                { key: "preview", icon: Eye, label: "Preview" },
              ] as const
            ).map(({ key, icon: Icon, label }) => {
              const active = mobileView === key;
              return (
                <button
                  key={key}
                  onClick={() => {
                    if (mobileView !== key) haptic("light");
                    setMobileView(key);
                  }}
                  className="relative flex flex-col items-center justify-center gap-0.5 py-2.5 min-h-[52px] transition-colors active:scale-95"
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                >
                  {active && (
                    <motion.span
                      layoutId="mobile-tab-indicator"
                      className="absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-10 rounded-full bg-gradient-primary"
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    />
                  )}
                  {active && (
                    <motion.span
                      layoutId="mobile-tab-glow"
                      className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-[60%] size-12 rounded-full pointer-events-none"
                      style={{
                        background: "radial-gradient(circle, hsl(var(--primary) / 0.22) 0%, transparent 70%)",
                      }}
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                      aria-hidden
                    />
                  )}
                  <motion.span
                    animate={{ scale: active ? 1.22 : 1, y: active ? -1 : 0 }}
                    transition={{ type: "spring", stiffness: 420, damping: 18 }}
                    className="relative"
                  >
                    <Icon
                      size={18}
                      className={active ? "text-primary drop-shadow-[0_0_6px_hsl(var(--primary)/0.6)]" : "text-[hsl(var(--foreground-muted))]"}
                    />
                  </motion.span>
                  <motion.span
                    animate={{ opacity: active ? 1 : 0.7, scale: active ? 1 : 0.96 }}
                    transition={{ duration: 0.15 }}
                    className={`text-[10px] font-medium ${active ? "text-foreground" : "text-[hsl(var(--foreground-muted))]"}`}
                  >
                    {label}
                  </motion.span>
                </button>
              );
            })}
          </nav>
        </div>
      ) : (
        <ResizablePanelGroup direction="horizontal" className="flex-1 min-h-0">
          <ResizablePanel defaultSize={38} minSize={28} maxSize={55}>
            <ChatPanel
              messages={project.messages}
              onSend={({ text, mode: chatMode, attachments }) => {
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
                else if (chatMode === "agent") handleAgent(fullText);
                else handleSend(fullText);
              }}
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
              agentSteps={agentSteps}
              agentQuestion={agentQuestion}
              onAgentAnswer={handleAgentAnswer}
              agentAnswerError={agentAnswerError}
              onRetryAgentAnswer={handleRetryAgentAnswer}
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
    </div>
  );
};

export default Builder;
