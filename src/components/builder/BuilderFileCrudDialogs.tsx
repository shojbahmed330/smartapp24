import { RenameFileDialog, DeleteFileDialog, NewFileDialog } from "@/components/builder/FileDialogs";
import type { ProjectFile } from "@/lib/store";

interface Props {
  files: ProjectFile[];
  fileDialog: { kind: "rename" | "delete" | "new"; path: string } | null;
  setFileDialog: (v: any) => void;
  applyFileOp: (op: "rename" | "delete" | "create", path: string, np?: string) => void;
}

/** Centralized file CRUD modals — triggered from any file tree (desktop/mobile). */
export const BuilderFileCrudDialogs = ({ files, fileDialog, setFileDialog, applyFileOp }: Props) => {
  const existing = new Set(files.map((f) => f.path));
  return (
    <>
      <RenameFileDialog
        open={fileDialog?.kind === "rename"}
        onOpenChange={(v) => !v && setFileDialog(null)}
        currentPath={fileDialog?.kind === "rename" ? fileDialog.path : ""}
        existingPaths={existing}
        onConfirm={(np) => fileDialog?.kind === "rename" && applyFileOp("rename", fileDialog.path, np)}
      />
      <DeleteFileDialog
        open={fileDialog?.kind === "delete"}
        onOpenChange={(v) => !v && setFileDialog(null)}
        path={fileDialog?.kind === "delete" ? fileDialog.path : ""}
        onConfirm={() => fileDialog?.kind === "delete" && applyFileOp("delete", fileDialog.path)}
      />
      <NewFileDialog
        open={fileDialog?.kind === "new"}
        onOpenChange={(v) => !v && setFileDialog(null)}
        existingPaths={existing}
        defaultDir={fileDialog?.kind === "new" ? fileDialog.path : "src/"}
        onConfirm={(p) => applyFileOp("create", p)}
      />
    </>
  );
};
