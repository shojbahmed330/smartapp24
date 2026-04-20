// Local-storage backed project store. Will be replaced with Supabase later.
export type ChatMode = "plan" | "generate" | "edit" | "chat";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode: ChatMode;
  createdAt: number;
};

export type ProjectFile = {
  path: string;
  content: string;
  updatedAt: number;
};

export type ProjectPlan = {
  appName: string;
  description: string;
  features: string[];
  screens: { name: string; description: string }[];
  dataModels: { name: string; fields: string[] }[];
  approved: boolean;
};

export type Project = {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  files: ProjectFile[];
  plan: ProjectPlan | null;
};

const KEY = "forge_projects";

export const loadProjects = (): Project[] => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const saveProjects = (projects: Project[]) => {
  localStorage.setItem(KEY, JSON.stringify(projects));
};

export const getProject = (id: string): Project | undefined => loadProjects().find((p) => p.id === id);

export const upsertProject = (project: Project) => {
  const all = loadProjects();
  const idx = all.findIndex((p) => p.id === project.id);
  project.updatedAt = Date.now();
  if (idx >= 0) all[idx] = project;
  else all.unshift(project);
  saveProjects(all);
};

export const deleteProject = (id: string) => {
  saveProjects(loadProjects().filter((p) => p.id !== id));
};

export const createProject = (name: string, description: string): Project => {
  const project: Project = {
    id: crypto.randomUUID(),
    name,
    description,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: [],
    files: [],
    plan: null,
  };
  upsertProject(project);
  return project;
};

export const STARTER_FILES: ProjectFile[] = [
  {
    path: "src/App.tsx",
    content: `export default function App() {
  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
      <h1 className="text-4xl font-bold">Hello from your new app!</h1>
    </div>
  );
}
`,
    updatedAt: Date.now(),
  },
];
