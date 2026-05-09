import type { ChatMessage, ProjectFile } from "@/lib/store";

/**
 * Props bundle handed to the ChatPanel from the Builder mobile/desktop shells.
 * Both layouts mount ChatPanel identically — only the wrapping container differs.
 */
export interface BuilderChatPanelProps {
  messages: ChatMessage[];
  onSend: (p: { text: string; mode: string; attachments: any[] }) => void;
  loading: boolean;
  onStop: () => void;
  onRegenerate: (id: string) => void;
  onDeleteMessage: (id: string) => void;
  onBranchMessage: (id: string) => void;
  onNewChat: () => void;
  onUndo: () => void;
  canUndo: boolean;
  existingPaths: Set<string>;
  activePath: string;
  onOpenFile: (path: string) => void;
  projectFiles: ProjectFile[];
  lastFailed: string | null;
  onRetry: () => void;
  onResumeBuild: () => void;
  agentSteps: any;
  agentQuestion: any;
  onAgentAnswer: any;
  agentAnswerError: any;
  onRetryAgentAnswer: any;
  agentIteration: any;
  agentProgress: any;
  chatMode: "agent" | "plan";
  onChatModeChange: (m: "agent" | "plan") => void;
}
