import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// ─── Chunk-load recovery ───
// When the published HTML references a JS chunk hash that no longer exists
// (e.g. user has the old page open, we shipped a new build → 404 / wrong MIME),
// the browser throws "Loading chunk failed" / "error loading dynamically
// imported module". We catch that ONCE per session and force a hard reload so
// the user gets the fresh HTML + matching chunk hashes instead of a black screen.
// Track which chunk URLs we've already tried to recover, so a single bad
// chunk can't loop, but a *different* stale chunk later still triggers reload.
const RELOADED_CHUNKS_KEY = "__chunk_reload_urls__";
const isChunkLoadError = (msg: string): boolean =>
  /Loading chunk \d+ failed|error loading dynamically imported module|Failed to fetch dynamically imported module|Importing a module script failed|disallowed MIME type/i.test(
    msg,
  );

const extractChunkUrl = (msg: string): string => {
  const m = msg.match(/https?:\/\/[^\s"')]+\.js/);
  return m ? m[0] : "__generic__";
};

const MAX_RELOADS = 3;
const tryHardReload = (reason: string) => {
  const url = extractChunkUrl(reason);
  let tried: string[] = [];
  try { tried = JSON.parse(sessionStorage.getItem(RELOADED_CHUNKS_KEY) || "[]"); } catch {}
  // Allow up to MAX_RELOADS attempts per chunk — CDN/edge caches sometimes
  // need a couple of bypass requests before they serve fresh HTML.
  const count = tried.filter((u) => u === url).length;
  if (count >= MAX_RELOADS) {
    console.error("[chunk-recovery] Max reloads reached, showing fallback.", reason);
    showFallback(reason);
    return;
  }
  tried.push(url);
  sessionStorage.setItem(RELOADED_CHUNKS_KEY, JSON.stringify(tried));
  console.warn(`[chunk-recovery] Stale chunk detected — hard-reloading (attempt ${count + 1}).`, reason);
  // Clear caches so the next request fetches fresh HTML + chunks.
  try {
    if ("caches" in window) {
      caches.keys().then((keys) => keys.forEach((k) => caches.delete(k)));
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));
    }
  } catch {}
  const next = new URL(window.location.href);
  next.searchParams.set("_r", Date.now().toString());
  // Replace then force a cache-bypassing reload as a belt-and-suspenders move.
  window.location.replace(next.toString());
};

const showFallback = (reason: string) => {
  const root = document.getElementById("root");
  if (!root) return;
  root.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0a0a0a;color:#fafafa;font-family:system-ui,sans-serif;padding:24px;">
      <div style="max-width:480px;text-align:center;">
        <h1 style="font-size:20px;margin:0 0 12px;">Couldn't load the latest version</h1>
        <p style="font-size:14px;opacity:0.7;margin:0 0 20px;">A new build was deployed but your browser is still serving a cached page. Please clear the cache or open in a private window.</p>
        <button id="__retry" style="padding:10px 20px;background:#fafafa;color:#0a0a0a;border:0;border-radius:6px;cursor:pointer;font-weight:600;">Retry</button>
        <pre style="margin-top:16px;font-size:11px;opacity:0.5;text-align:left;overflow:auto;">${reason.replace(/</g, "&lt;")}</pre>
      </div>
    </div>`;
  document.getElementById("__retry")?.addEventListener("click", () => {
    sessionStorage.removeItem(RELOADED_CHUNKS_KEY);
    window.location.reload();
  });
};

window.addEventListener("error", (e) => {
  if (isChunkLoadError(e.message || "")) tryHardReload(e.message);
});
window.addEventListener("unhandledrejection", (e) => {
  const msg = String(e.reason?.message ?? e.reason ?? "");
  if (isChunkLoadError(msg)) tryHardReload(msg);
});
// Clear the recovery list once the page successfully renders.
window.addEventListener("load", () => {
  setTimeout(() => sessionStorage.removeItem(RELOADED_CHUNKS_KEY), 4000);
});
// bfcache restore — ensure flag is fresh.
window.addEventListener("pageshow", (e) => {
  if ((e as PageTransitionEvent).persisted) sessionStorage.removeItem(RELOADED_CHUNKS_KEY);
});

createRoot(document.getElementById("root")!).render(<App />);
