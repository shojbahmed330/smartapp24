import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { FileSnapshot } from "../types.ts";
import { pathMatchesAny } from "./glob.ts";

// Before a non-trivial step runs, snapshot the rows in `project_files`
// whose path matches one of the step's `touches` globs. If the step
// exhausts its retry budget, restore those rows verbatim (or delete
// rows the step created). File-level rollback without git semantics.

export async function snapshotStepFiles(opts: {
  admin: SupabaseClient;
  projectId: string | null;
  touches: string[];
}): Promise<FileSnapshot[]> {
  if (!opts.projectId || opts.touches.length === 0) return [];
  const { data, error } = await opts.admin
    .from("project_files")
    .select("path, content")
    .eq("project_id", opts.projectId);
  if (error || !data) return [];
  const matched = data.filter((row: any) => pathMatchesAny(row.path, opts.touches));
  return matched.map((r: any) => ({ path: r.path, content: r.content }));
}

// After a step runs, list every project file under the touches scope so
// we can detect rows the step CREATED (not in the snapshot) and roll
// those back too by deleting them on failure.
export async function listFilesUnderTouches(opts: {
  admin: SupabaseClient;
  projectId: string | null;
  touches: string[];
}): Promise<string[]> {
  if (!opts.projectId || opts.touches.length === 0) return [];
  const { data, error } = await opts.admin
    .from("project_files")
    .select("path")
    .eq("project_id", opts.projectId);
  if (error || !data) return [];
  return data
    .filter((row: any) => pathMatchesAny(row.path, opts.touches))
    .map((row: any) => row.path);
}

export async function restoreSnapshot(opts: {
  admin: SupabaseClient;
  projectId: string;
  userId: string;
  snapshot: FileSnapshot[];
  touches: string[];
}): Promise<{ restored: number; deleted: number }> {
  const snapshotPaths = new Set(opts.snapshot.map((s) => s.path));

  // 1. Restore every snapshotted row to its prior content.
  let restored = 0;
  for (const snap of opts.snapshot) {
    if (snap.content === null) continue; // didn't exist before — handled by delete below
    const { error } = await opts.admin
      .from("project_files")
      .upsert({
        project_id: opts.projectId,
        user_id: opts.userId,
        path: snap.path,
        content: snap.content,
        updated_at: new Date().toISOString(),
      }, { onConflict: "project_id,path" });
    if (!error) restored++;
  }

  // 2. Delete files the step CREATED inside the touches scope (they're
  //    in the current file list but were not in the snapshot).
  const currentPaths = await listFilesUnderTouches({
    admin: opts.admin,
    projectId: opts.projectId,
    touches: opts.touches,
  });
  const createdByStep = currentPaths.filter((p) => !snapshotPaths.has(p));
  let deleted = 0;
  if (createdByStep.length > 0) {
    const { error } = await opts.admin
      .from("project_files")
      .delete()
      .eq("project_id", opts.projectId)
      .in("path", createdByStep);
    if (!error) deleted = createdByStep.length;
  }
  return { restored, deleted };
}
