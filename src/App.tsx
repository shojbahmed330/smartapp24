import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useParams } from "react-router-dom";
import { lazy, Suspense } from "react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
// Landing + Auth load eagerly — they're tiny and the first thing users see.
import Index from "./pages/Index.tsx";
import Auth from "./pages/Auth.tsx";
import { AuthProvider } from "./hooks/useAuth";
import { PageTransition } from "./components/motion/PageTransition";
import { useViewportHeight } from "./hooks/useViewportHeight";
import { BuilderSkeleton } from "./components/builder/Skeletons";
import { MaintenanceGate } from "./components/MaintenanceGate";
import { Logo } from "./components/Logo";

// Heavy pages get lazy-loaded — Builder ships Monaco, framer animations, etc.
const Projects = lazy(() => import("./pages/Dashboard.tsx")); // formerly /dashboard, now /projects
const Builder = lazy(() => import("./pages/Builder.tsx")); // mounted at /dashboard
const Profile = lazy(() => import("./pages/Profile.tsx"));
const Shop = lazy(() => import("./pages/Shop.tsx"));
const Admin = lazy(() => import("./pages/AdminShop.tsx")); // mounted at /admin
const AdminActivity = lazy(() => import("./pages/AdminActivity.tsx"));
const Support = lazy(() => import("./pages/Support.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));

const queryClient = new QueryClient();

const ViewportSetup = ({ children }: { children: React.ReactNode }) => {
  useViewportHeight();
  return <>{children}</>;
};

const RouteLoading = () => (
  <div className="min-h-[100dvh] grid place-items-center bg-background">
    <BuilderSkeleton />
  </div>
);

// Legacy redirect: /builder/:id → /dashboard/:id (and /builder → /dashboard).
const BuilderRedirect = () => {
  const { id } = useParams();
  return <Navigate to={id ? `/dashboard/${id}` : "/dashboard"} replace />;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <ViewportSetup>
          <PageTransition>
            <MaintenanceGate>
            <Suspense fallback={<RouteLoading />}>
              <Routes>
                <Route path="/" element={<Index />} />
                <Route path="/auth" element={<Auth />} />

                {/* Dashboard = the AI chat workspace (formerly /builder) */}
                <Route path="/dashboard" element={<Builder />} />
                <Route path="/dashboard/:id" element={<Builder />} />

                {/* Projects = the project list (formerly /dashboard) */}
                <Route path="/projects" element={<Projects />} />

                <Route path="/profile" element={<Profile />} />
                <Route path="/shop" element={<Shop />} />

                {/* Admin = main admin control center (formerly /admin/shop) */}
                <Route path="/admin" element={<Admin />} />
                <Route path="/admin/activity" element={<AdminActivity />} />

                <Route path="/support" element={<Support />} />

                {/* ── Legacy redirects (keep old links/bookmarks/notifications working) ── */}
                <Route path="/builder" element={<BuilderRedirect />} />
                <Route path="/builder/:id" element={<BuilderRedirect />} />
                <Route path="/admin/shop" element={<Navigate to="/admin" replace />} />

                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
            </MaintenanceGate>
          </PageTransition>
          </ViewportSetup>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
