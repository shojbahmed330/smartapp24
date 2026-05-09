import { m, AnimatePresence } from "framer-motion";
import { MessageSquare } from "lucide-react";
import { ChatPanel } from "@/components/builder/ChatPanel";
import { CodeEditor } from "@/components/builder/CodeEditor";
import { MobileFileTreeDrawer } from "@/components/builder/MobileFileTreeDrawer";
import { BuilderMobileNav, type MobileView } from "@/components/builder/BuilderMobileNav";
import { MobilePreviewPill } from "@/components/builder/MobilePreviewPill";
import { haptic } from "@/lib/haptics";
import type { Project, ProjectFile } from "@/lib/store";
import type { BuilderChatPanelProps } from "./builderChatPanelProps";

const MOBILE_TABS: MobileView[] = ["chat", "code", "preview"];

interface Props {
  mobileView: MobileView;
  setMobileView: (v: MobileView) => void;
  chatProps: BuilderChatPanelProps;
  project: Project;
  activeFile: ProjectFile | null;
  onActiveFileChange: (path: string) => void;
  onFileChange: (content: string) => void;
  onFileAction: (...args: any[]) => void;
  previewNode: React.ReactNode;
  previewPillTrigger: number;
}

/** Mobile-only Builder layout: swipe-tabbed chat / code / preview + bottom nav. */
export const BuilderMobileShell = ({
  mobileView,
  setMobileView,
  chatProps,
  project,
  activeFile,
  onActiveFileChange,
  onFileChange,
  onFileAction,
  previewNode,
  previewPillTrigger,
}: Props) => (
  <div className="flex-1 min-h-0 flex flex-col">
    <m.div
      className="flex-1 min-h-0 relative touch-pan-y"
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.18}
      dragMomentum={false}
      onDragEnd={(_, info) => {
        const SWIPE_THRESHOLD = 60;
        const VELOCITY_THRESHOLD = 350;
        const dx = info.offset.x;
        const vx = info.velocity.x;
        const idx = MOBILE_TABS.indexOf(mobileView);
        if ((dx < -SWIPE_THRESHOLD || vx < -VELOCITY_THRESHOLD) && idx < MOBILE_TABS.length - 1) {
          haptic("selection");
          setMobileView(MOBILE_TABS[idx + 1]);
        } else if ((dx > SWIPE_THRESHOLD || vx > VELOCITY_THRESHOLD) && idx > 0) {
          haptic("selection");
          setMobileView(MOBILE_TABS[idx - 1]);
        }
      }}
    >
      <AnimatePresence mode="wait">
        <m.div
          key={mobileView}
          initial={{ opacity: 0, x: 8 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -8 }}
          transition={{ duration: 0.18 }}
          className="absolute inset-0 h-full"
        >
          {mobileView === "chat" && <ChatPanel {...chatProps} />}
          {mobileView === "code" && (
            <div className="h-full flex flex-col bg-[hsl(var(--bg-subtle))]">
              <MobileFileTreeDrawer
                files={project.files}
                activePath={chatProps.activePath}
                onSelect={onActiveFileChange}
                onAction={onFileAction}
              />
              <div className="flex-1 min-h-0">
                <CodeEditor file={activeFile} onChange={onFileChange} allFiles={project.files} projectName={project.name} />
              </div>
            </div>
          )}
          {mobileView === "preview" && (
            <div className="h-full relative">
              {previewNode}
              <m.button
                initial={{ opacity: 0, scale: 0.6, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 24, delay: 0.15 }}
                whileTap={{ scale: 0.92 }}
                onClick={() => {
                  haptic("medium");
                  setMobileView("chat");
                }}
                className="absolute right-4 bottom-4 z-30 size-14 rounded-full bg-gradient-primary text-background shadow-[0_10px_28px_-8px_hsl(var(--primary)/0.7),0_0_0_1px_hsl(var(--primary)/0.3)] flex items-center justify-center active:scale-95"
                style={{ marginBottom: "env(safe-area-inset-bottom)" }}
                aria-label="Chat with AI"
              >
                <MessageSquare size={22} />
                <span className="absolute -top-1 -right-1 size-3 rounded-full bg-success ring-2 ring-[hsl(var(--bg-subtle))]" />
              </m.button>
            </div>
          )}
        </m.div>
      </AnimatePresence>
    </m.div>

    <BuilderMobileNav mobileView={mobileView} setMobileView={setMobileView} />
    <MobilePreviewPill
      visible={mobileView === "chat" && previewPillTrigger > 0}
      trigger={previewPillTrigger}
      onOpen={() => {
        haptic("medium");
        setMobileView("preview");
      }}
    />
  </div>
);
