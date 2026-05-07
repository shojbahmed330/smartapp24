// Structural completeness validator for scratch builds.
//
// Vision-model (scoreVisualReview) catches design problems but cannot tell us
// whether the agent actually wrote a real app. This file does cheap text-level
// checks on the generated files and returns a list of human-readable failures
// + a polish prompt the heal loop can feed back to the agent.
//
// Triggers an extra heal turn when ANY of these are missing:
//   1. Component count  — at least 10 .tsx/.jsx files (incl. pages + components)
//   2. <img> usage      — at least one <img …/> tag OR an asset import
//   3. useState usage   — at least one React useState/useReducer call
//   4. Header/nav       — at least one <header>, <nav>, or component named
//                         Header/Navbar/BottomNav/TabBar/Sidebar
//
// Used only on scratch builds — edit runs touch a tiny surface and would
// always fail these checks.
//
// Keep this file dependency-free + under 200 lines.

export type CompletenessCheck = {
  id:
    | "componentCount"
    | "images"
    | "useState"
    | "headerNav"
    | "deadHandlers";
  label: string;
  passed: boolean;
  detail: string;
};

export type CompletenessResult = {
  passed: boolean;
  checks: CompletenessCheck[];
  failed: CompletenessCheck[];
  /** Prompt fragment to append to the heal turn when failed.length > 0. */
  healPrompt: string | null;
};

type FileLike = { path: string; content?: string };

const COMPONENT_EXT = /\.(tsx|jsx)$/i;
const HEADER_NAME =
  /\b(Header|NavBar|Navbar|TopBar|BottomNav|TabBar|Sidebar|AppBar|MobileNav)\b/;
const HEADER_TAG = /<\s*(header|nav)\b/i;
const IMG_TAG = /<\s*img\b/i;
const ASSET_IMPORT =
  /\bfrom\s+["'][^"']+\.(png|jpe?g|webp|svg|avif|gif)["']/i;
const USE_STATE = /\buseState\s*</; // generic call captures useState<...>(
const USE_STATE_ANY = /\buse(State|Reducer)\s*\(/;

export function checkCompleteness(files: FileLike[]): CompletenessResult {
  // Only consider source code files we generated.
  const codeFiles = files.filter(
    (f) => f.path?.startsWith("src/") && COMPONENT_EXT.test(f.path),
  );

  // 1. Component count — pages + components together.
  const componentCount = codeFiles.length;
  const componentCheck: CompletenessCheck = {
    id: "componentCount",
    label: "Component count",
    passed: componentCount >= 10,
    detail: `${componentCount} .tsx/.jsx files in src/ (need ≥ 10)`,
  };

  // 2. Images — at least one <img/> or asset import in any file.
  const imagesPresent = codeFiles.some(
    (f) => IMG_TAG.test(f.content ?? "") || ASSET_IMPORT.test(f.content ?? ""),
  );
  const imageCheck: CompletenessCheck = {
    id: "images",
    label: "Image usage",
    passed: imagesPresent,
    detail: imagesPresent
      ? "Found <img> tag or asset import"
      : "No <img> tag or image asset import found anywhere",
  };

  // 3. useState — at least one useState/useReducer call.
  const useStatePresent = codeFiles.some(
    (f) =>
      USE_STATE.test(f.content ?? "") || USE_STATE_ANY.test(f.content ?? ""),
  );
  const stateCheck: CompletenessCheck = {
    id: "useState",
    label: "Interactive state",
    passed: useStatePresent,
    detail: useStatePresent
      ? "Found useState/useReducer call"
      : "No useState or useReducer found — app appears static",
  };

  // 4. Header / nav — by tag OR by component name.
  const headerPresent = codeFiles.some((f) => {
    const c = f.content ?? "";
    return HEADER_TAG.test(c) || HEADER_NAME.test(c) || HEADER_NAME.test(f.path);
  });
  const headerCheck: CompletenessCheck = {
    id: "headerNav",
    label: "Header / navigation",
    passed: headerPresent,
    detail: headerPresent
      ? "Found <header>/<nav> or Header/Navbar/BottomNav component"
      : "No header, nav, or navigation component detected",
  };

  const checks = [componentCheck, imageCheck, stateCheck, headerCheck];
  const failed = checks.filter((c) => !c.passed);

  return {
    passed: failed.length === 0,
    checks,
    failed,
    healPrompt: failed.length === 0 ? null : buildHealPrompt(failed),
  };
}

function buildHealPrompt(failed: CompletenessCheck[]): string {
  const lines = failed.map((f, i) => `${i + 1}. ${f.label} — ${f.detail}`);
  return [
    "[COMPLETENESS HEAL — the scratch build is incomplete. Fix ALL of the issues below in this turn.]",
    "",
    "Failed checks:",
    ...lines,
    "",
    "Required fixes:",
    "- If component count is low: split large pages into smaller feature components under src/components/<feature>/ until you have at least 10 .tsx files.",
    "- If images are missing: add real images (use <img> with unsplash.com URLs or generate assets) in the hero, cards, avatars, or empty-states wherever it makes sense.",
    "- If useState is missing: wire up real interactivity — at minimum a working filter, modal, tab, cart, or form state.",
    "- If header/nav is missing: add a proper <Header/> (top bar) and/or <BottomNav/> (mobile) component used by the main page.",
    "",
    "Do NOT just rename files — actually add the missing capability.",
  ].join("\n");
}
