import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, Camera, Loader2, LogOut, Mail, Save, Trash2, User as UserIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { useProfile } from "@/hooks/useProfile";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

const Profile = () => {
  const navigate = useNavigate();
  const { user, loading: authLoading, signOut } = useAuth();
  const { profile, loading, update, uploadAvatar, removeAvatar } = useProfile();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Redirect to /auth when not signed in.
  useEffect(() => {
    if (!authLoading && !user) navigate("/auth", { replace: true });
  }, [authLoading, user, navigate]);

  // Hydrate the form once the profile arrives.
  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name ?? "");
      setBio(profile.bio ?? "");
    }
  }, [profile]);

  const initial = (profile?.display_name?.[0] ?? user?.email?.[0] ?? "?").toUpperCase();
  const avatar = profile?.avatar_url;
  // Detect unsaved changes so we can disable the Save button when nothing changed.
  const dirty =
    profile != null &&
    (displayName.trim() !== (profile.display_name ?? "") ||
      bio.trim() !== (profile.bio ?? ""));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dirty || saving) return;
    setSaving(true);
    try {
      await update({
        display_name: displayName.trim() || null,
        bio: bio.trim() || null,
      });
      toast.success("Profile saved");
    } catch (err: any) {
      toast.error(err.message || "Couldn't save profile");
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarPick = () => fileInputRef.current?.click();

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // reset so the same file can be re-picked
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please pick an image file");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast.error("Image is too big — keep it under 2 MB");
      return;
    }
    setUploading(true);
    try {
      await uploadAvatar(file);
      toast.success("Avatar updated");
    } catch (err: any) {
      toast.error(err.message || "Couldn't upload avatar");
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    try {
      await removeAvatar();
      toast.success("Avatar removed");
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  if (authLoading || loading || !profile) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center text-[hsl(var(--foreground-muted))] gap-2 font-mono text-sm">
        <Loader2 className="size-4 animate-spin" />
        Loading profile…
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-background pb-24">
      {/* Header */}
      <header className="sticky top-0 z-10 glass-strong border-b border-border pt-safe">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              to="/dashboard"
              className="p-1.5 rounded-md text-[hsl(var(--foreground-muted))] hover:text-foreground hover:bg-[hsl(0_0%_100%/0.06)] transition-colors"
              aria-label="Back to dashboard"
            >
              <ArrowLeft size={18} />
            </Link>
            <h1 className="text-base font-semibold truncate">Profile</h1>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            className="text-destructive hover:text-destructive hover:bg-destructive/10"
          >
            <LogOut size={14} className="mr-1.5" />
            <span className="text-xs">Sign out</span>
          </Button>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
        {/* Avatar card */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="rounded-2xl border border-[hsl(0_0%_100%/0.08)] bg-[hsl(var(--bg-muted))] p-5 sm:p-6 flex flex-col sm:flex-row items-center gap-5"
        >
          <div className="relative shrink-0 group">
            <button
              type="button"
              onClick={handleAvatarPick}
              disabled={uploading}
              className={cn(
                "size-24 sm:size-28 rounded-full ring-2 ring-primary/30 flex items-center justify-center font-semibold text-background overflow-hidden transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-4",
                !avatar && "bg-gradient-primary",
              )}
              aria-label="Change avatar"
            >
              {avatar ? (
                <img src={avatar} alt={displayName || "avatar"} className="size-full object-cover" />
              ) : (
                <span className="text-3xl sm:text-4xl">{initial}</span>
              )}
              <span
                className={cn(
                  "absolute inset-0 rounded-full bg-black/55 backdrop-blur-[2px] flex items-center justify-center text-white text-[11px] font-medium gap-1 transition-opacity",
                  uploading ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                )}
              >
                {uploading ? <Loader2 className="size-5 animate-spin" /> : (
                  <>
                    <Camera size={16} />
                    Change
                  </>
                )}
              </span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              className="hidden"
            />
          </div>

          <div className="flex-1 text-center sm:text-left min-w-0">
            <div className="text-lg font-semibold text-foreground truncate">
              {profile.display_name || "Unnamed"}
            </div>
            <div className="flex items-center gap-1.5 justify-center sm:justify-start text-[13px] text-[hsl(var(--foreground-muted))] mt-0.5 min-w-0">
              <Mail size={12} className="shrink-0" />
              <span className="truncate">{user?.email}</span>
            </div>
            <div className="flex flex-wrap gap-2 mt-3 justify-center sm:justify-start">
              <Button type="button" size="sm" variant="secondary" onClick={handleAvatarPick} disabled={uploading}>
                <Camera size={13} className="mr-1.5" />
                {avatar ? "Replace photo" : "Upload photo"}
              </Button>
              {avatar && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleRemoveAvatar}
                  className="text-destructive hover:text-destructive hover:bg-destructive/10"
                >
                  <Trash2 size={13} className="mr-1.5" />
                  Remove
                </Button>
              )}
            </div>
            <p className="text-[11px] text-[hsl(var(--foreground-subtle))] mt-2">
              JPG, PNG or GIF · max 2 MB
            </p>
          </div>
        </motion.section>

        {/* Edit form */}
        <motion.form
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.05 }}
          onSubmit={handleSave}
          className="rounded-2xl border border-[hsl(0_0%_100%/0.08)] bg-[hsl(var(--bg-muted))] p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <UserIcon size={14} className="text-primary" />
            Account details
          </div>

          <div className="space-y-2">
            <Label htmlFor="display_name" className="text-[12.5px]">Display name</Label>
            <Input
              id="display_name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="How should we call you?"
              maxLength={48}
              className="h-11"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="bio" className="text-[12.5px]">Bio</Label>
            <Textarea
              id="bio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="A short description about you (optional)"
              rows={4}
              maxLength={280}
            />
            <div className="text-[11px] text-[hsl(var(--foreground-subtle))] text-right tabular-nums">
              {bio.length} / 280
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-[12.5px]">Email</Label>
            <Input value={user?.email ?? ""} disabled className="h-11 opacity-70" />
            <p className="text-[11px] text-[hsl(var(--foreground-subtle))]">
              Email is managed via your auth provider and can't be changed here.
            </p>
          </div>

          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={!dirty || saving} loading={saving} leftIcon={<Save size={14} />}>
              Save changes
            </Button>
          </div>
        </motion.form>

        {/* Danger zone */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.1 }}
          className="rounded-2xl border border-destructive/20 bg-destructive/5 p-5 sm:p-6"
        >
          <div className="text-sm font-semibold text-destructive mb-1">Sign out</div>
          <p className="text-[12.5px] text-[hsl(var(--foreground-muted))] mb-3">
            End your session on this device. You'll need to sign in again to access your projects.
          </p>
          <Button variant="destructive" size="sm" onClick={handleSignOut}>
            <LogOut size={14} className="mr-1.5" />
            Sign out
          </Button>
        </motion.section>
      </main>
    </div>
  );
};

export default Profile;
