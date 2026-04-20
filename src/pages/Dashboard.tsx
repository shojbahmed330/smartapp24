import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Plus, Trash2, Sparkles, LogOut } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { createProject, deleteProject, listProjects, type Project } from "@/lib/store";
import { TEMPLATES, type Template } from "@/lib/templates";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";

const Dashboard = () => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);
  const navigate = useNavigate();
  const { user, loading, signOut } = useAuth();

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
      // If a template was picked, auto-send its starter prompt in the Builder via URL state.
      navigate(`/builder/${p.id}`, prompt ? { state: { autoPrompt: prompt, autoMode: "plan" } } : undefined);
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

  const onSignOut = async () => {
    await signOut();
    navigate("/");
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Loading...</div>;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 glass-strong border-b border-border">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <Logo />
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground hidden sm:block">{user?.email}</span>
            <Button variant="ghost" size="sm" onClick={onSignOut}>
              <LogOut size={16} className="mr-2" /> Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-12">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-bold mb-1">Your projects</h1>
            <p className="text-muted-foreground">Build, ship, iterate with AI.</p>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button className="bg-gradient-primary text-primary-foreground shadow-glow">
                <Plus size={16} className="mr-2" /> New project
              </Button>
            </DialogTrigger>
            <DialogContent className="glass-strong">
              <DialogHeader>
                <DialogTitle>Create new project</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreate} className="space-y-4 mt-2">
                <Input placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} required />
                <Textarea placeholder="What are you building? (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} />
                <Button type="submit" disabled={busy} className="w-full bg-gradient-primary text-primary-foreground">
                  {busy ? "Creating..." : "Create & open builder"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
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
              <motion.div
                key={p.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
                className="glass rounded-2xl p-5 hover:border-primary/50 border border-transparent transition cursor-pointer group"
                onClick={() => navigate(`/builder/${p.id}`)}
              >
                <div className="flex items-start justify-between mb-3">
                  <h3 className="font-semibold text-lg">{p.name}</h3>
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDelete(p.id); }}
                    className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <p className="text-sm text-muted-foreground line-clamp-2 mb-4 min-h-[2.5rem]">
                  {p.description || "No description"}
                </p>
                <div className="text-xs text-muted-foreground">
                  Updated {new Date(p.updatedAt).toLocaleDateString()}
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

export default Dashboard;
