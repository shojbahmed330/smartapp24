// Mock AI service. Replace with real OpenRouter call via edge function once backend is connected.
import type { ChatMode, ProjectPlan, ProjectFile } from "./store";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type AIResponse = {
  text: string;
  plan?: ProjectPlan;
  files?: ProjectFile[];
};

export async function callAI(
  mode: ChatMode,
  userMessage: string,
  context: { plan?: ProjectPlan | null; files?: ProjectFile[] } = {}
): Promise<AIResponse> {
  await sleep(800);

  if (mode === "plan") {
    const appName = userMessage.slice(0, 40).replace(/[^a-zA-Z0-9 ]/g, "") || "My App";
    const plan: ProjectPlan = {
      appName,
      description: userMessage,
      features: [
        "User authentication",
        "Main dashboard with list view",
        "Create / edit / delete items",
        "Search and filtering",
        "Responsive mobile-friendly UI",
      ],
      screens: [
        { name: "Login", description: "Email + password authentication screen" },
        { name: "Dashboard", description: "Main list of user items with actions" },
        { name: "Detail", description: "View and edit a single item" },
        { name: "Settings", description: "User profile and preferences" },
      ],
      dataModels: [
        { name: "User", fields: ["id", "email", "name", "createdAt"] },
        { name: "Item", fields: ["id", "userId", "title", "content", "tags", "createdAt"] },
      ],
      approved: false,
    };
    return {
      text: `I've drafted a plan for **${appName}**. Review the features, screens and data models on the right. When you're happy, click **Approve plan** and I'll generate the full codebase.`,
      plan,
    };
  }

  if (mode === "generate") {
    const files: ProjectFile[] = [
      {
        path: "src/App.tsx",
        content: `import { BrowserRouter, Routes, Route } from "react-router-dom";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/login" element={<Login />} />
      </Routes>
    </BrowserRouter>
  );
}
`,
        updatedAt: Date.now(),
      },
      {
        path: "src/pages/Dashboard.tsx",
        content: `export default function Dashboard() {
  return (
    <div className="min-h-screen bg-slate-950 text-white p-8">
      <h1 className="text-3xl font-bold mb-4">Dashboard</h1>
      <p className="text-slate-400">Your generated app lives here.</p>
    </div>
  );
}
`,
        updatedAt: Date.now(),
      },
      {
        path: "src/pages/Login.tsx",
        content: `export default function Login() {
  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
      <form className="space-y-4 w-80">
        <h1 className="text-2xl font-bold">Sign in</h1>
        <input className="w-full p-2 bg-slate-800 rounded" placeholder="Email" />
        <input className="w-full p-2 bg-slate-800 rounded" type="password" placeholder="Password" />
        <button className="w-full p-2 bg-cyan-500 text-slate-950 rounded font-semibold">Sign in</button>
      </form>
    </div>
  );
}
`,
        updatedAt: Date.now(),
      },
      {
        path: "src/components/ItemCard.tsx",
        content: `export function ItemCard({ title }: { title: string }) {
  return (
    <div className="p-4 bg-slate-900 rounded-lg border border-slate-800">
      <h3 className="font-semibold">{title}</h3>
    </div>
  );
}
`,
        updatedAt: Date.now(),
      },
    ];
    return {
      text: `Generated **${files.length} files** based on your approved plan. Open any file in the tree to review. Switch to **Edit mode** to make targeted changes.`,
      files,
    };
  }

  if (mode === "edit") {
    return {
      text: `I would apply a targeted edit here. Connect OpenRouter to enable real diff-based editing — I'd analyse the selected file, produce a minimal patch, and update only the relevant lines.`,
    };
  }

  // chat
  return {
    text: `**Chat mode**\n\nThis is a mock response. Once you connect Supabase + OpenRouter, I'll be able to:\n\n- Reason over your full project\n- Suggest architectural improvements\n- Debug errors with full context\n- Explain any file or pattern\n\nYou said: *"${userMessage}"*`,
  };
}
