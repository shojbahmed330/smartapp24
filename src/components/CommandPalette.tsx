import { create } from "zustand";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  LayoutDashboard,
  ShoppingBag,
  User as UserIcon,
  MessageSquare,
  Sparkles,
  FolderKanban,
  Settings,
  Home,
  LogOut,
  ExternalLink,
} from "lucide-react";
import { listProjects, type Project } from "@/lib/store";
import { useAuth } from "@/hooks/useAuth";

type PaletteState = {
  open: boolean;
  setOpen: (v: boolean) => void;
};

/**
 * Global command palette store — any component can pop the palette via
 * `useCommandPalette().setOpen(true)`. The actual dialog is rendered once
 * by <CommandPalette /> mounted at the app root.
 */
export const useCommandPalette = create<PaletteState>((set) => ({
  open: false,
  setOpen: (v) => set({ open: v }),
}));

export const CommandPalette = () => {
  const { open, setOpen } = useCommandPalette();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);

  // ⌘K / Ctrl+K toggle anywhere in the app.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  // Lazy-load the user's projects the first time the palette opens.
  useEffect(() => {
    if (open && user && projects.length === 0) {
      listProjects().then(setProjects).catch(() => {});
    }
  }, [open, user, projects.length]);

  const go = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search projects, pages, actions…" />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>

        <CommandGroup heading="Navigation">
          <CommandItem onSelect={() => go("/")}>
            <Home className="mr-2 size-4" /> Home
          </CommandItem>
          <CommandItem onSelect={() => go("/dashboard")}>
            <LayoutDashboard className="mr-2 size-4" /> Dashboard
          </CommandItem>
          <CommandItem onSelect={() => go("/projects")}>
            <FolderKanban className="mr-2 size-4" /> All projects
          </CommandItem>
          <CommandItem onSelect={() => go("/shop")}>
            <ShoppingBag className="mr-2 size-4" /> Shop · Buy credits
          </CommandItem>
          <CommandItem onSelect={() => go("/profile")}>
            <UserIcon className="mr-2 size-4" /> Profile
          </CommandItem>
          <CommandItem onSelect={() => go("/profile?tab=settings")}>
            <Settings className="mr-2 size-4" /> Settings
          </CommandItem>
          <CommandItem onSelect={() => go("/support")}>
            <MessageSquare className="mr-2 size-4" /> Support
          </CommandItem>
        </CommandGroup>

        {projects.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Your projects">
              {projects.slice(0, 8).map((p) => (
                <CommandItem
                  key={p.id}
                  value={`project ${p.name} ${p.description}`}
                  onSelect={() => go(`/dashboard/${p.id}`)}
                >
                  <Sparkles className="mr-2 size-4 text-primary" />
                  <span className="truncate">{p.name}</span>
                  <ExternalLink className="ml-auto size-3 text-muted-foreground" />
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem onSelect={() => go("/dashboard")}>
            <Sparkles className="mr-2 size-4" /> New project
          </CommandItem>
          {user && (
            <CommandItem
              onSelect={async () => {
                setOpen(false);
                await signOut();
                navigate("/");
              }}
              className="text-destructive"
            >
              <LogOut className="mr-2 size-4" /> Sign out
            </CommandItem>
          )}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
};
