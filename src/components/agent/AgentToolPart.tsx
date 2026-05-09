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
  edit_file: "🩹",
  read_file: "👁",
  delete_file: "🗑",
  move_file: "📦",
  list_dir: "📁",
  search_code: "🔎",
  glob_files: "🗂",
  run_command: "⚡",
  install_dep: "📥",
  start_dev_server: "🚀",
  read_dev_log: "📜",
  get_preview_url: "🔗",
  web_search: "🌐",
  web_fetch: "📡",
  generate_image: "🖼",
};

function describe(name: string, input: any): string {
  if (!input) return name;
  switch (name) {
    case "write_file":
      return `Write ${input.path ?? ""}`;
    case "edit_file":
      return `Edit ${input.path ?? ""}`;
    case "read_file":
      return `Read ${input.path ?? ""}`;
    case "delete_file":
      return `Delete ${input.path ?? ""}`;
    case "move_file":
      return `Move ${input.from ?? ""} → ${input.to ?? ""}`;
    case "list_dir":
      return `List ${input.path ?? "."}`;
    case "search_code":
      return `Search "${(input.query ?? "").slice(0, 40)}"`;
    case "glob_files":
      return `Glob ${input.pattern ?? ""}`;
    case "run_command":
      return `Run: ${(input.command ?? "").slice(0, 60)}`;
    case "install_dep":
      return `Install ${(input.packages ?? []).join(", ")}`;
    case "start_dev_server":
      return "Start dev server";
    case "read_dev_log":
      return "Read dev log";
    case "get_preview_url":
      return "Get preview URL";
    case "web_search":
      return `Web search: ${(input.query ?? "").slice(0, 50)}`;
    case "web_fetch":
      return `Fetch ${input.url ?? ""}`;
    case "generate_image":
      return `Generate image → ${input.path ?? ""}`;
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
