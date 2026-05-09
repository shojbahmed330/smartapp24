import { Tool, ToolHeader, ToolContent, ToolInput, ToolOutput } from "@/components/ai-elements/tool";

type AnyToolPart = {
  type: string; // "tool-<name>"
  state: "input-streaming" | "input-available" | "output-available" | "output-error";
  input?: any;
  output?: any;
  errorText?: string;
};

const ICONS: Record<string, string> = {
  write_file: "✏️",
  read_file: "👁",
  delete_file: "🗑",
  list_dir: "📁",
  run_command: "⚡",
  install_dep: "📦",
  start_dev_server: "🚀",
  get_preview_url: "🔗",
};

function describe(name: string, input: any): string {
  if (!input) return name;
  switch (name) {
    case "write_file":
      return `Edit ${input.path ?? ""}`;
    case "read_file":
      return `Read ${input.path ?? ""}`;
    case "delete_file":
      return `Delete ${input.path ?? ""}`;
    case "list_dir":
      return `List ${input.path ?? "."}`;
    case "run_command":
      return `Run: ${(input.command ?? "").slice(0, 60)}`;
    case "install_dep":
      return `Install ${(input.packages ?? []).join(", ")}`;
    case "start_dev_server":
      return "Start dev server";
    case "get_preview_url":
      return "Get preview URL";
    default:
      return name;
  }
}

export const AgentToolPart = ({ part }: { part: AnyToolPart }) => {
  const name = part.type.replace(/^tool-/, "");
  const title = `${ICONS[name] ?? "🔧"}  ${describe(name, part.input)}`;
  return (
    <Tool defaultOpen={false}>
      <ToolHeader type={`tool-${name}`} state={part.state} title={title} />
      <ToolContent>
        <ToolInput input={part.input} />
        <ToolOutput output={part.output as any} errorText={part.errorText} />
      </ToolContent>
    </Tool>
  );
};
