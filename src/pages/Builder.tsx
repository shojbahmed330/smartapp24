import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, FileCode, Eye } from "lucide-react";
import { Logo } from "@/components/Logo";
import { ChatPanel } from "@/components/builder/ChatPanel";
import { FileTree } from "@/components/builder/FileTree";
import { CodeEditor } from "@/components/builder/CodeEditor";
import { PreviewPanel } from "@/components/builder/PreviewPanel";
import {
  loadProject,
  addMessage,
  upsertFiles,
  updateFileContent,
  type ChatMode,
  type Project,
  type ChatMessage,
  type ProjectFile,
} from "@/lib/store";
import { streamAI } from "@/lib/ai";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";

type RightView = "preview" | "code";

const Builder = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(false);
  const [activePath, setActivePath] = useState<string>("");
  const [rightView, setRightView] = useState<RightView>("preview");
  const healAttemptsRef = useRef(0);
  const lastHealedErrorRef = useRef<string>("");
  const autoPromptFiredRef = useRef(false);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth", { replace: true });
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!id || !user) return;
    loadProject(id).then((p) => {
      if (!p) {
        toast.error("Project not found");
        navigate("/dashboard");
        return;
      }
      setProject(p);
      if (p.files.length > 0) setActivePath(p.files[0].path);
    });
  }, [id, user, navigate]);

  // Auto-fire starter prompt when arriving from a template selection.
  useEffect(() => {
    const state = location.state as { autoPrompt?: string } | null;
    if (!state?.autoPrompt || !project || autoPromptFiredRef.current || project.messages.length > 0) return;
    autoPromptFiredRef.current = true;
    navigate(location.pathname, { replace: true, state: null });
    setTimeout(() => {
      handleSend(state.autoPrompt!);
    }, 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  // Auto-heal preview runtime errors
  useEffect(() => {
    const handler = async (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (!detail || !project || loading) return;
      if (detail === lastHealedErrorRef.current) return;
      if (healAttemptsRef.current >= 2) return;
      lastHealedErrorRef.current = detail;
      healAttemptsRef.current += 1;
      const trimmed = detail.length > 1200 ? detail.slice(0, 1200) + "…" : detail;
      toast.info(`Auto-fixing preview error (attempt ${healAttemptsRef.current}/2)…`);
      await handleSend(
        `The live preview crashed with this runtime error. Please fix only this error and keep all other behavior the same.\n\nError:\n${trimmed}`
      );
    };
    window.addEventListener("preview-error", handler as EventListener);
    return () => window.removeEventListener("preview-error", handler as EventListener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, loading]);

  const resetHeal = () => {
    healAttemptsRef.current = 0;
    lastHealedErrorRef.current = "";
  };

  const handleSend = async (text: string) => {
    if (!project) return;
    if (!text.startsWith("The live preview crashed")) resetHeal();

    // Backend decides: first message → generate, otherwise → edit.
    const hasFiles = project.files.length > 0;
    const mode: ChatMode = hasFiles ? "edit" : "generate";

    setLoading(true);
    try {
      const userMsg = await addMessage(project.id, { role: "user", content: text, mode });
      setProject((prev) => (prev ? { ...prev, messages: [...prev.messages, userMsg] } : prev));

      setRightView("code");
      const statusMsgId = `status-${Date.now()}`;
      const statusMsg: ChatMessage = {
        id: statusMsgId,
        role: "assistant",
        content: hasFiles ? "✏️ Updating your app..." : "🚀 Building your app...",
        mode,
        createdAt: Date.now(),
      };
      setProject((prev) => (prev ? { ...prev, messages: [...prev.messages, statusMsg] } : prev));

      const newFiles: ProjectFile[] = [];
      let statusLog = statusMsg.content + "\n\n";
      const updateStatus = (line: string) => {
        statusLog += line + "\n";
        setProject((prev) =>
          prev
            ? {
                ...prev,
                messages: prev.messages.map((m) =>
                  m.id === statusMsgId ? { ...m, content: statusLog } : m
                ),
              }
            : prev
        );
      };

      await streamAI(mode, text, { plan: project.plan, files: project.files }, (event) => {
        if (event.type === "status") {
          updateStatus(event.message);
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
          upsertFiles(project.id, [file]).catch((e) => console.error("save file", e));
        } else if (event.type === "done") {
          statusLog = event.summary;
          setProject((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    m.id === statusMsgId ? { ...m, content: event.summary } : m
                  ),
                }
              : prev
          );
          addMessage(project.id, { role: "assistant", content: event.summary, mode }).then((saved) => {
            setProject((prev) =>
              prev
                ? {
                    ...prev,
                    messages: prev.messages.map((m) => (m.id === statusMsgId ? saved : m)),
                  }
                : prev
            );
          });
          if (newFiles.length > 0) setRightView("preview");
        } else if (event.type === "error") {
          updateStatus(`❌ ${event.message}`);
          toast.error(event.message);
        }
      });
    } catch (e: any) {
      toast.error(e.message || "AI request failed");
    } finally {
      setLoading(false);
    }
  };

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

  if (!project) return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Loading...</div>;

  const activeFile = project.files.find((f) => f.path === activePath) ?? null;

  return (
    <div className="h-screen flex flex-col bg-background overflow-hidden">
      <header className="glass-strong border-b border-border/50 h-14 flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-3">
          <Link to="/dashboard" className="text-muted-foreground hover:text-foreground p-1.5 rounded hover:bg-card">
            <ArrowLeft size={18} />
          </Link>
          <Logo size="sm" />
          <div className="h-5 w-px bg-border mx-1" />
          <div className="text-sm font-medium truncate max-w-xs">{project.name}</div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-background/50 rounded-lg">
          <button onClick={() => setRightView("code")} className={`px-3 py-1.5 text-xs font-medium rounded flex items-center gap-1.5 ${rightView === "code" ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            <FileCode size={12} /> Code
          </button>
          <button onClick={() => setRightView("preview")} className={`px-3 py-1.5 text-xs font-medium rounded flex items-center gap-1.5 ${rightView === "preview" ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            <Eye size={12} /> Preview
          </button>
        </div>

        <div className="text-xs text-muted-foreground hidden md:block">
          {project.files.length} files · {project.messages.length} messages
        </div>
      </header>

      <div className="flex-1 grid grid-cols-12 min-h-0">
        <div className="col-span-12 md:col-span-4 lg:col-span-3 border-r border-border/50 min-h-0">
          <ChatPanel messages={project.messages} onSend={handleSend} loading={loading} />
        </div>

        <div className="col-span-12 md:col-span-8 lg:col-span-9 min-h-0">
          <motion.div key={rightView} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-full">
            {rightView === "code" ? (
              <div className="h-full grid grid-cols-12">
                <div className="col-span-3 border-r border-border/50 bg-card/30 min-h-0">
                  <FileTree files={project.files} activePath={activePath} onSelect={setActivePath} />
                </div>
                <div className="col-span-9 min-h-0">
                  <CodeEditor file={activeFile} onChange={handleFileChange} />
                </div>
              </div>
            ) : (
              <PreviewPanel files={project.files} />
            )}
          </motion.div>
        </div>
      </div>
    </div>
  );
};

export default Builder;
