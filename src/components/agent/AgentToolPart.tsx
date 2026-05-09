import { Tool, ToolHeader, ToolContent, ToolInput, ToolOutput } from "@/components/ai-elements/tool";

type AnyToolPart = {
  type: string; // "tool-<name>"
  state: "input-streaming" | "input-available" | "output-available" | "output-error";
  input?: unknown;
  output?: unknown;
  errorText?: string;
};

export const AgentToolPart = ({ part }: { part: AnyToolPart }) => {
  const name = part.type.replace(/^tool-/, "");
  return (
    <Tool defaultOpen={false}>
      <ToolHeader type={`tool-${name}`} state={part.state} />
      <ToolContent>
        <ToolInput input={part.input} />
        <ToolOutput output={part.output as any} errorText={part.errorText} />
      </ToolContent>
    </Tool>
  );
};
