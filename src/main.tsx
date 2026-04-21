import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// ─── Chunk-load recovery ───
// When the published HTML references a JS chunk hash that no longer exists
// (e.g. user has the old page open, we shipped a new build → 404 / wrong MIME),
// the browser throws "Loading chunk failed" / "error loading dynamically
// imported module". We catch that ONCE per session and force a hard reload so
// the user gets the fresh HTML + matching chunk hashes instead of a black screen.
const CHUNK_RELOAD_KEY = "__chunk_reload_attempted__";
const isChunkLoadError = (msg: string): boolean =>
  /Loading chunk \d+ failed|error loading dynamically imported module|Failed to fetch dynamically imported module|Importing a module script failed|disallowed MIME type/i.test(
    msg,
  );

const tryHardReload = (reason: string) => {
  if (sessionStorage.getItem(CHUNK_RELOAD_KEY)) {
    // Already tried once this session — don't loop. Let the error surface.
    console.error("[chunk-recovery] Reload already attempted, giving up.", reason);
    return;
  }
  sessionStorage.setItem(CHUNK_RELOAD_KEY, "1");
  console.warn("[chunk-recovery] Stale chunk detected — hard-reloading.", reason);
  // Bust caches: append a timestamp so SW / CDN serve fresh HTML.
  const url = new URL(window.location.href);
  url.searchParams.set("_r", Date.now().toString());
  window.location.replace(url.toString());
};

window.addEventListener("error", (e) => {
  if (isChunkLoadError(e.message || "")) tryHardReload(e.message);
});
window.addEventListener("unhandledrejection", (e) => {
  const msg = String(e.reason?.message ?? e.reason ?? "");
  if (isChunkLoadError(msg)) tryHardReload(msg);
});
// Clear the reload flag once the page successfully renders.
window.addEventListener("load", () => {
  // Small delay so a chunk-error during initial render still triggers reload.
  setTimeout(() => sessionStorage.removeItem(CHUNK_RELOAD_KEY), 4000);
});

createRoot(document.getElementById("root")!).render(<App />);
