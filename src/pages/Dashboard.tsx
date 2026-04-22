import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Plus, Sparkles, ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";
import { Logo } from "@/components/Logo";
import { UserMenu } from "@/components/UserMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { createProject, deleteProject, listProjects, updateProject, type Project } from "@/lib/store";
import { TEMPLATES, type Template } from "@/lib/templates";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { ProjectCard } from "@/components/ProjectCard";
import { haptic } from "@/lib/haptics";

const Dashboard = () => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);
  const [editing, setEditing] = useState<Project | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const navigate = useNavigate();
  const { user, loading, signOut } = useAuth();

  // Show a fresh, randomized subset of templates every page load.
  const featuredTemplates = useMemo(() => {
    const shuffled = [...TEMPLATES].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, 4);
  }, []);

  useEffect(() => {
    if (!loading && !user) navigate("/auth", { replace: true });
  }, [user, loading, navigate]);

  useEffect(() => {
    if (user) listProjects().then(setProjects).catch((e) => toast.error(e.message));
  }, [user]);

  const openWithTemplate = (tpl: Template | null) => {
    setSelectedTemplate(tpl);
    setName(tpl?.defaultName ?? "");
    setDesc(tpl?.defaultDescription ?? "");
    setOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const p = await createProject(name.trim(), desc.trim());
      setOpen(false);
      const prompt = selectedTemplate?.starterPrompt;
      setSelectedTemplate(null);
      setName("");
      setDesc("");
      // If a template was picked, auto-send its starter prompt in the workspace via URL state.
      navigate(`/dashboard/${p.id}`, prompt ? { state: { autoPrompt: prompt } } : undefined);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteProject(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
      toast.success("Project deleted");
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const openEdit = (p: Project) => {
    setEditing(p);
    setEditName(p.name);
    setEditDesc(p.description ?? "");
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editName.trim()) return;
    setEditBusy(true);
    try {
      await updateProject(editing.id, {
        name: editName.trim(),
        description: editDesc.trim(),
      });
      setProjects((prev) =>
        prev.map((p) =>
          p.id === editing.id
            ? { ...p, name: editName.trim(), description: editDesc.trim() }
            : p
        )
      );
      toast.success("Project updated");
      setEditing(null);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setEditBusy(false);
    }
  };

  const onSignOut = async () => {
    await signOut();
    navigate("/");
  };

  if (loading) return <div className="min-h-[100dvh] flex items-center justify-center text-muted-foreground">Loading...</div>;

  return (
    <div className="min-h-[100dvh]">
      <header className="sticky top-0 z-10 glass-strong border-b border-border">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground px-2 py-1.5 -ml-2 rounded-md hover:bg-muted transition"
              aria-label="Back to dashboard"
            >
              <ArrowLeft size={16} />
              <span className="hidden sm:inline">Dashboard</span>
            </Link>
            <div className="h-5 w-px bg-border hidden sm:block" />
            <Logo size="sm" />
          </div>
          <UserMenu />
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 pb-20">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6 sm:mb-8">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold mb-1">Your projects</h1>
            <p className="text-sm sm:text-base text-muted-foreground">Open an existing project or start a new one.</p>
          </div>
          <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setSelectedTemplate(null); }}>
            <DialogTrigger asChild>
              <Button onClick={() => openWithTemplate(null)} className="w-full sm:w-auto h-11 sm:h-10 bg-gradient-primary text-primary-foreground shadow-glow">
                <Plus size={16} className="mr-2" /> New project
              </Button>
            </DialogTrigger>
            <DialogContent className="glass-strong w-[calc(100vw-2rem)] sm:max-w-md rounded-2xl">
              <DialogHeader>
                <DialogTitle>
                  {selectedTemplate ? (
                    <span className="flex items-center gap-2">
                      <span className="text-2xl">{selectedTemplate.emoji}</span>
                      Create {selectedTemplate.name} app
                    </span>
                  ) : (
                    "Create new project"
                  )}
                </DialogTitle>
              </DialogHeader>
              {selectedTemplate && (
                <div className={`rounded-xl p-3 bg-gradient-to-r ${selectedTemplate.gradient} text-white text-sm`}>
                  <div className="font-semibold mb-1">{selectedTemplate.tagline}</div>
                  <div className="text-white/80 text-xs line-clamp-2">{selectedTemplate.starterPrompt}</div>
                </div>
              )}
              <form onSubmit={handleCreate} className="space-y-4 mt-2">
                <Input placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} required className="h-11" />
                <Textarea placeholder="What are you building? (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} />
                <Button type="submit" disabled={busy} className="w-full h-11 bg-gradient-primary text-primary-foreground">
                  {busy ? "Creating..." : selectedTemplate ? `Create & auto-build ${selectedTemplate.name}` : "Create & open builder"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        {/* Template gallery */}
        <div className="mb-10">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
              Start from a template
            </h2>
            <span className="text-xs text-muted-foreground">Click to auto-build</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {featuredTemplates.map((tpl, i) => (
              <motion.button
                key={tpl.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.04 }}
                onClick={() => openWithTemplate(tpl)}
                className="group relative overflow-hidden rounded-2xl p-4 text-left bg-card/50 border border-border/50 hover:border-primary/50 hover:scale-[1.02] transition-all"
              >
                <div className={`absolute inset-0 bg-gradient-to-br ${tpl.gradient} opacity-0 group-hover:opacity-100 transition-opacity`} />
                <div className="relative">
                  <div className="text-3xl mb-2">{tpl.emoji}</div>
                  <div className="font-semibold text-sm group-hover:text-white transition-colors">{tpl.name}</div>
                  <div className="text-xs text-muted-foreground group-hover:text-white/80 transition-colors line-clamp-2 mt-0.5">
                    {tpl.tagline}
                  </div>
                </div>
              </motion.button>
            ))}
          </div>
        </div>

        {projects.length === 0 ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="glass rounded-2xl p-12 text-center">
            <Sparkles className="mx-auto mb-4 text-primary" size={48} />
            <h2 className="text-xl font-semibold mb-2">No projects yet</h2>
            <p className="text-muted-foreground mb-6">Create your first AI-powered app to get started.</p>
            <Button onClick={() => setOpen(true)} className="bg-gradient-primary text-primary-foreground">
              <Plus size={16} className="mr-2" /> Create project
            </Button>
          </motion.div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((p, i) => (
              <ProjectCard
                key={p.id}
                project={p}
                index={i}
                onOpen={() => navigate(`/dashboard/${p.id}`)}
                onDelete={() => handleDelete(p.id)}
                onEdit={() => openEdit(p)}
                onCopyLink={() => {
                  navigator.clipboard.writeText(`${window.location.origin}/dashboard/${p.id}`);
                  haptic("success");
                  toast.success("Link copied");
                }}
              />
            ))}
          </div>
        )}
      </main>

      {/* Edit project dialog — rename + update description */}
      <Dialog open={!!editing} onOpenChange={(v) => { if (!v) setEditing(null); }}>
        <DialogContent className="glass-strong w-[calc(100vw-2rem)] sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Edit project</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEditSave} className="space-y-4 mt-2">
            <Input
              placeholder="Project name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
              className="h-11"
            />
            <Textarea
              placeholder="Description (optional)"
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              rows={3}
            />
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEditing(null)}
                className="flex-1 h-11"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={editBusy}
                className="flex-1 h-11 bg-gradient-primary text-primary-foreground"
              >
                {editBusy ? "Saving..." : "Save changes"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Dashboard;
