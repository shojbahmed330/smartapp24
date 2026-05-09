import { NavLink, useLocation } from "react-router-dom";
import { LayoutGrid, FolderKanban, ShoppingBag, LifeBuoy, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";

/**
 * App-wide BottomNav — Android Material 3 style.
 * 5 tabs, 64px height, icon + label, active uses primary tint + filled bg pill.
 * Hidden on /dashboard, /builder (those have their own builder nav).
 */
const TABS = [
  { to: "/", icon: LayoutGrid, label: "Home" },
  { to: "/projects", icon: FolderKanban, label: "Projects" },
  { to: "/shop", icon: ShoppingBag, label: "Shop" },
  { to: "/support", icon: LifeBuoy, label: "Support" },
  { to: "/profile", icon: User, label: "Profile" },
] as const;

const HIDE_PREFIXES = ["/dashboard", "/builder", "/auth", "/admin"];

export function BottomNav() {
  const { pathname } = useLocation();
  if (HIDE_PREFIXES.some((p) => pathname.startsWith(p))) return null;

  return (
    <nav className="h-16 grid grid-cols-5" role="navigation" aria-label="Primary">
      {TABS.map(({ to, icon: Icon, label }) => (
        <NavLink
          key={to}
          to={to}
          end={to === "/"}
          onClick={() => haptic("selection")}
          className={({ isActive }) =>
            cn(
              "flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
              "active:scale-95 transition-transform",
              isActive ? "text-primary" : "text-muted-foreground",
            )
          }
        >
          {({ isActive }) => (
            <>
              <span
                className={cn(
                  "flex items-center justify-center h-7 w-12 rounded-full transition-colors",
                  isActive && "bg-primary/15",
                )}
              >
                <Icon className="h-5 w-5" strokeWidth={isActive ? 2.4 : 1.8} />
              </span>
              <span>{label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
