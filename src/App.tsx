import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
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

// Builder + Dashboard ship Monaco, framer animations, code-block libs etc.
// Splitting them dramatically shrinks the initial bundle (great for mobile data).
const Dashboard = lazy(() => import("./pages/Dashboard.tsx"));
const Builder = lazy(() => import("./pages/Builder.tsx"));
const Profile = lazy(() => import("./pages/Profile.tsx"));
const Shop = lazy(() => import("./pages/Shop.tsx"));
const AdminShop = lazy(() => import("./pages/AdminShop.tsx"));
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
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/profile" element={<Profile />} />
                {/* /builder (no id) → project picker; /builder/:id → workspace */}
                <Route path="/builder" element={<Builder />} />
                <Route path="/builder/:id" element={<Builder />} />
                <Route path="/shop" element={<Shop />} />
                <Route path="/admin/shop" element={<AdminShop />} />
                <Route path="/admin/activity" element={<AdminActivity />} />
                <Route path="/support" element={<Support />} />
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
