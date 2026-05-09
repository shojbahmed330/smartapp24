import { m, AnimatePresence } from "framer-motion";
import { ChatPanel } from "@/components/builder/ChatPanel";
import { CodeEditor } from "@/components/builder/CodeEditor";
import { FileTree } from "@/components/builder/FileTree";
import { SupabaseCloudPanel } from "@/components/builder/SupabaseCloudPanel";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import type { Project, ProjectFile } from "@/lib/store";
import type { BuilderChatPanelProps } from "./builderChatPanelProps";

type RightView = "preview" | "code" | "cloud";

interface Props {
  rightView: RightView;
  setRightView: (v: RightView) => void;
  chatProps: BuilderChatPanelProps;
  project: Project;
  activeFile: ProjectFile | null;
  onActiveFileChange: (path: string) => void;
  onFileChange: (content: string) => void;
  onFileAction: (...args: any[]) => void;
  previewNode: React.ReactNode;
}

/** Desktop Builder layout: resizable Chat / (Code|Preview|Cloud) split. */
export const BuilderDesktopShell = ({
  rightView,
  setRightView,
  chatProps,
  project,
  activeFile,
  onActiveFileChange,
  onFileChange,
  onFileAction,
  previewNode,
}: Props) => (
  <ResizablePanelGroup direction="horizontal" className="flex-1 min-h-0">
    <ResizablePanel defaultSize={38} minSize={28} maxSize={55}>
      <ChatPanel {...chatProps} />
    </ResizablePanel>

    <ResizableHandle withHandle />

    <ResizablePanel defaultSize={62} minSize={40}>
      <AnimatePresence mode="wait">
        <m.div
          key={rightView}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="h-full"
        >
          {rightView === "code" ? (
            <ResizablePanelGroup direction="horizontal">
              <ResizablePanel defaultSize={22} minSize={12} maxSize={40} collapsible>
                <div className="h-full bg-[hsl(var(--bg-subtle))] border-r border-[hsl(0_0%_100%/0.06)]">
                  <FileTree
                    files={project.files}
                    activePath={chatProps.activePath}
                    onSelect={(path) => {
                      onActiveFileChange(path);
                      setRightView("code");
                    }}
                    onAction={onFileAction}
                  />
                </div>
              </ResizablePanel>
              <ResizableHandle />
              <ResizablePanel defaultSize={78}>
                <CodeEditor file={activeFile} onChange={onFileChange} allFiles={project.files} projectName={project.name} />
              </ResizablePanel>
            </ResizablePanelGroup>
          ) : rightView === "cloud" ? (
            <div className="h-full overflow-y-auto bg-[hsl(var(--bg-subtle))]">
              <SupabaseCloudPanel projectId={project.id} />
            </div>
          ) : (
            previewNode
          )}
        </m.div>
      </AnimatePresence>
    </ResizablePanel>
  </ResizablePanelGroup>
);

export type { RightView };
