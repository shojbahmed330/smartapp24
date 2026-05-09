import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Logo } from "@/components/Logo";
import { useAuth } from "@/hooks/useAuth";

/**
 * Splash — first-paint screen.
 * Routes after auth resolves:
 *   - signed-in → /projects
 *   - first-time visitor (no flag) → /onboarding
 *   - returning (flag set) → /auth
 */
export default function Splash() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    const seen = localStorage.getItem("onboarded");
    const t = setTimeout(() => {
      if (user) navigate("/projects", { replace: true });
      else if (seen) navigate("/auth", { replace: true });
      else navigate("/onboarding", { replace: true });
    }, 600);
    return () => clearTimeout(t);
  }, [user, loading, navigate]);

  return (
    <div className="min-h-[100dvh] grid place-items-center bg-gradient-to-b from-primary/10 via-background to-background">
      <div className="flex flex-col items-center gap-4 animate-in fade-in zoom-in-95 duration-500">
        <Logo size="lg" />
        <div className="h-1 w-24 rounded-full bg-muted overflow-hidden">
          <div className="h-full w-1/2 bg-primary animate-[shimmer_1.2s_linear_infinite]" />
        </div>
      </div>
    </div>
  );
}
