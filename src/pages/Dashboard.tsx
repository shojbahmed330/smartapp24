import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Plus, Trash2, FolderOpen, Sparkles, LogOut } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { createProject, deleteProject, loadProjects, type Project } from "@/lib/store";
import { toast } from "sonner";

const Dashboard = () => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const navigate = useNavigate();

  useEffect(() => setProjects(loadProjects()), []);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const p = createProject(name.trim(), desc.trim());
    setOpen(false);
    setName("");
    setDesc("");
    navigate(`/builder/${p.id}`);
  };

  const handleDelete = (id: string) => {
    deleteProject(id);
    setProjects(loadProjects());
    toast.success("Project deleted");
  };

  const signOut = () => {
    localStorage.removeItem("forge_demo_user");
    navigate("/");
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="glass-strong border-b border-border/50 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/"><Logo /></Link>
          <Button variant="ghost" size="sm" onClick={signOut}>
            <LogOut size={16} className="mr-2" /> Sign out
          </Button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-12">
        <div className="flex items-center justify-between mb-10">
          <div>
            <h1 className="text-4xl font-bold mb-2">Your <span className="text-gradient">projects</span></h1>
            <p className="text-muted-foreground">{projects.length} project{projects.length !== 1 && "s"}</p>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button className="bg-gradient-primary hover:opacity-90 text-primary-foreground font-semibold shadow-glow">
                <Plus size={18} className="mr-2" /> New project
              </Button>
            </DialogTrigger>
            <DialogContent className="glass-strong border-border">
              <DialogHeader>
                <DialogTitle>Create a new project</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreate} className="space-y-4 mt-2">
                <div>
                  <label className="text-xs text-muted-foreground mb-1.5 block">PROJECT NAME</label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="My awesome app" className="bg-input/50" required />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1.5 block">DESCRIPTION (OPTIONAL)</label>
                  <Textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What does it do?" className="bg-input/50 min-h-[80px]" />
                </div>
                <Button type="submit" className="w-full bg-gradient-primary hover:opacity-90 text-primary-foreground font-semibold">
                  Create & open builder
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        {projects.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="glass rounded-3xl p-16 text-center"
          >
            <div className="inline-flex p-4 rounded-2xl bg-gradient-primary/10 mb-4">
              <Sparkles size={40} className="text-primary" />
            </div>
            <h2 className="text-2xl font-bold mb-2">No projects yet</h2>
            <p className="text-muted-foreground mb-6">Create your first project and let AI build it with you.</p>
            <Button onClick={() => setOpen(true)} className="bg-gradient-primary hover:opacity-90 text-primary-foreground font-semibold shadow-glow">
              <Plus size={18} className="mr-2" /> Create project
            </Button>
          </motion.div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {projects.map((p, i) => (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
                className="glass rounded-2xl p-6 hover:border-primary/40 transition-all hover:-translate-y-1 group relative"
              >
                <button
                  onClick={() => handleDelete(p.id)}
                  className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive p-1.5 rounded-lg hover:bg-destructive/10"
                >
                  <Trash2 size={14} />
                </button>
                <Link to={`/builder/${p.id}`} className="block">
                  <div className="w-10 h-10 rounded-xl bg-gradient-primary p-2 mb-4">
                    <FolderOpen className="w-full h-full text-background" />
                  </div>
                  <h3 className="font-semibold text-lg mb-1 truncate">{p.name}</h3>
                  <p className="text-sm text-muted-foreground line-clamp-2 min-h-[2.5rem]">
                    {p.description || "No description"}
                  </p>
                  <div className="mt-4 pt-4 border-t border-border/50 flex items-center justify-between text-xs text-muted-foreground">
                    <span>{p.files.length} files</span>
                    <span>{new Date(p.updatedAt).toLocaleDateString()}</span>
                  </div>
                </Link>
              </motion.div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

export default Dashboard;
