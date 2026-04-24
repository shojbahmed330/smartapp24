// Layer-3 deterministic fallbacks — when AI generation fails repeatedly,
// drop in a richer informative stub so the preview keeps working AND the
// user can see EXACTLY which screen needs a retry.

export const RESUME_REPAIR_BATCH_SIZE = 4;
export const ENABLE_BASELINE_STUBS = false;
// When true, failed AI generations get replaced with a "Coming soon"
// placeholder. User prefers AI to write real code instead, so we skip
// placeholders entirely.
export const ENABLE_SMART_FALLBACK = false;

export function escapeForDoubleQuotedString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ").trim();
}

export function toPascalCase(value: string): string {
  const cleaned = value.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9]+/g, " ").trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "GeneratedFile";
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
}

export function toCamelCase(value: string): string {
  const pascal = toPascalCase(value);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

// Uses the planner's "purpose" text to label the missing surface, and renders
// a friendly "Coming soon" card with retry hint.
export function buildDeterministicFallback(path: string, purpose: string): string | null {
  const normalized = path.toLowerCase();
  const baseName = path.split("/").pop() || "GeneratedFile.tsx";
  const componentName = toPascalCase(baseName);
  const variableName = toCamelCase(baseName);
  const humanTitle = componentName.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/Screen$|Page$|View$/, "").trim() || componentName;
  const safePurpose = escapeForDoubleQuotedString(purpose || `${humanTitle} screen — coming soon.`);
  const safeTitle = escapeForDoubleQuotedString(humanTitle);
  const safeFile = escapeForDoubleQuotedString(baseName);

  // App.tsx — minimal but functional shell so preview boots.
  if (normalized.endsWith("/src/app.tsx") || normalized.endsWith("/app.tsx")) {
    return `export default function App() {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-neutral-100 p-4">
      <div className="w-full max-w-[420px] h-[100dvh] bg-white overflow-hidden flex flex-col rounded-[28px] border border-neutral-200 shadow-sm">
        <header className="sticky top-0 z-30 bg-white border-b px-4 py-3">
          <h1 className="text-lg font-semibold text-neutral-900">App ready</h1>
        </header>
        <main className="flex-1 overflow-y-auto p-4">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-amber-700">Baseline shell</p>
            <p className="mt-2 text-sm leading-6 text-amber-900">Generator hit an error on App.tsx. Send "continue from where you stopped" to retry.</p>
          </div>
        </main>
      </div>
    </div>
  );
}
`;
  }

  if (normalized.includes("/screens/") || normalized.includes("/pages/")) {
    return `import { Sparkles, RefreshCw } from "lucide-react";

type ${componentName}Props = {
  title?: string;
};

export function ${componentName}({ title }: ${componentName}Props) {
  return (
    <div className="min-h-full flex flex-col items-center justify-center p-6 text-center">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-500 to-pink-500 flex items-center justify-center shadow-lg mb-4">
        <Sparkles className="w-8 h-8 text-white" />
      </div>
      <h2 className="text-2xl font-bold tracking-tight text-neutral-900">{title ?? "${safeTitle}"}</h2>
      <p className="mt-2 max-w-xs text-sm leading-6 text-neutral-600">${safePurpose}</p>
      <div className="mt-5 inline-flex items-center gap-2 rounded-full bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-600">
        <RefreshCw className="w-3.5 h-3.5" />
        Ask the AI to "fix ${safeFile}" to retry
      </div>
    </div>
  );
}

export default ${componentName};
`;
  }

  if (normalized.includes("/components/")) {
    return `type ${componentName}Props = {
  title?: string;
};

export function ${componentName}({ title }: ${componentName}Props) {
  return (
    <div className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-3 text-center">
      <p className="text-xs font-medium text-neutral-500">{title ?? "${safeTitle}"}</p>
      <p className="mt-1 text-[10px] text-neutral-400">placeholder · retry to generate</p>
    </div>
  );
}

export default ${componentName};
`;
  }

  if (normalized.includes("/data/") || normalized.endsWith(".ts")) {
    return `// Placeholder — generation failed for ${baseName}. Retry to populate.
export const ${variableName}: any[] = [];

export default ${variableName};
`;
  }

  return null;
}

export function isGeneratedFallbackContent(content: string | null | undefined): boolean {
  const text = String(content ?? "");
  return /Generator hit an error on App\.tsx|placeholder · retry to generate|Placeholder — generation failed|Ask the AI to "fix [^"]+" to retry|baseline shell/i.test(text);
}
