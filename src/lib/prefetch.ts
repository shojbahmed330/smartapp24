// Centralized lazy-route imports + prefetch helpers.
//
// Why this file exists:
// Heavy pages (Builder, Projects, Profile, Shop, Admin) are code-split via
// React.lazy(). By default their JS chunk only starts downloading when the
// user navigates — so the first click feels slow ("Loading…" for a beat).
//
// Here we:
//   1) Export the same dynamic import() factories used by App.tsx, so React
//      and the prefetcher share one promise (no duplicate downloads).
//   2) Provide `prefetchRoute(name)` to warm a chunk on hover/focus/touch.
//   3) Provide `prefetchLikelyRoutes()` to warm common destinations during
//      browser idle time after auth is ready.

// Stale-chunk recovery
// --------------------
// After a new deploy, the browser may still hold an old cached `index.html`
// that references chunk filenames (e.g. `Builder-adS8IWx7.js`) that no longer
// exist on the server. The dynamic import then rejects with
// "TypeError: error loading dynamically imported module" and React.lazy gets
// stuck in the Suspense fallback forever ("Preparing your workspace…").
//
// `withChunkRetry` wraps each importer so that:
//   1. If a chunk load fails, we retry once after a short delay (covers
//      transient network blips).
//   2. If it still fails, we mark the page stale in sessionStorage and trigger
//      a full reload (`location.reload()`) — but only ONCE per session, so we
//      never get into an infinite reload loop if the failure is real.
const STALE_KEY = "__lov_stale_chunk_reloaded__";

const isChunkLoadError = (err: unknown): boolean => {
  const msg = String((err as any)?.message ?? err ?? "");
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /ChunkLoadError/i.test(msg)
  );
};

const withChunkRetry = <T,>(loader: () => Promise<T>): (() => Promise<T>) => {
  return () =>
    loader().catch((err) => {
      if (!isChunkLoadError(err)) throw err;
      // Retry once after 400ms — handles transient network blips.
      return new Promise<T>((resolve, reject) => {
        setTimeout(() => {
          loader().then(resolve, (err2) => {
            if (!isChunkLoadError(err2)) return reject(err2);
            // Still failing: the deployed bundle has changed under us.
            // Force one full reload to fetch the fresh index.html.
            try {
              if (typeof sessionStorage !== "undefined") {
                if (sessionStorage.getItem(STALE_KEY)) {
                  // Already reloaded once this session — give up to avoid loops.
                  return reject(err2);
                }
                sessionStorage.setItem(STALE_KEY, "1");
              }
              if (typeof window !== "undefined") {
                window.location.reload();
              }
            } catch {
              // ignore storage errors — best effort
            }
            reject(err2);
          });
        }, 400);
      });
    });
};

export const routeImporters = {
  projects: withChunkRetry(() => import("@/pages/Dashboard.tsx")),
  builder: withChunkRetry(() => import("@/pages/Builder.tsx")),
  profile: withChunkRetry(() => import("@/pages/Profile.tsx")),
  shop: withChunkRetry(() => import("@/pages/Shop.tsx")),
  admin: withChunkRetry(() => import("@/pages/AdminShop.tsx")),
  adminActivity: withChunkRetry(() => import("@/pages/AdminActivity.tsx")),
  support: withChunkRetry(() => import("@/pages/Support.tsx")),
} as const;

export type RouteName = keyof typeof routeImporters;

const started = new Set<RouteName>();

/** Kick off a chunk download once. Safe to call repeatedly (hover spam OK). */
export const prefetchRoute = (name: RouteName) => {
  if (started.has(name)) return;
  started.add(name);
  // Errors are fine — the real navigation will surface them properly.
  routeImporters[name]().catch(() => started.delete(name));
};

/** Warm the most common signed-in destinations when the browser is idle. */
export const prefetchLikelyRoutes = () => {
  const run = () => {
    prefetchRoute("builder");
    prefetchRoute("projects");
    prefetchRoute("profile");
    prefetchRoute("shop");
  };
  const ric = (window as any).requestIdleCallback as
    | ((cb: () => void, opts?: { timeout: number }) => number)
    | undefined;
  if (ric) ric(run, { timeout: 2500 });
  else setTimeout(run, 1200);
};

/** Map a path prefix to a route name — used by generic <Link> hover prefetching. */
export const routeForPath = (path: string): RouteName | null => {
  if (path.startsWith("/dashboard")) return "builder";
  if (path.startsWith("/projects")) return "projects";
  if (path.startsWith("/profile")) return "profile";
  if (path.startsWith("/shop")) return "shop";
  if (path === "/admin/activity") return "adminActivity";
  if (path.startsWith("/admin")) return "admin";
  if (path.startsWith("/support")) return "support";
  return null;
};
