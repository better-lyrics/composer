import { optionalString, requiredString, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";
import { requireOpenProject } from "@/lib/mcp/tool-project";

// The relay identifies the tab, not the MCP client. Each caller carries its own key.
const identities = new Map<string, { projectId: string; name: string }>();
const MAX_PART_LENGTH = 60;

function part(args: ToolArgs, key: string, required: boolean): string | undefined {
  const value = (required ? requiredString(args, key) : optionalString(args, key))?.trim().replace(/\s+/g, " ");
  if (value && value.length > MAX_PART_LENGTH) {
    throw new ToolInputError(`${key} must be at most ${MAX_PART_LENGTH} characters.`);
  }
  return value || undefined;
}

function agentIdentity(args: ToolArgs): string | null {
  const key = optionalString(args, "agentKey");
  if (key === undefined) return null;
  const identity = identities.get(key);
  if (!identity || identity.projectId !== requireOpenProject(optionalString(args, "projectId"))) {
    throw new ToolInputError("Unknown agentKey for this project. Call identify_agent again.");
  }
  return identity.name;
}

function requireAgentIdentity(args: ToolArgs): string {
  const name = agentIdentity(args);
  if (name) return name;
  throw new ToolInputError("Call identify_agent first and pass its agentKey with each timing write.");
}

function identifyAgent(args: ToolArgs) {
  const projectId = requireOpenProject(optionalString(args, "projectId"));
  const model = part(args, "model", true)!;
  const version = part(args, "version", false);
  const harness = part(args, "harness", false);
  const name = [model, version, harness && `via ${harness}`].filter(Boolean).join(" ");
  const agentKey = crypto.randomUUID();
  identities.set(agentKey, { projectId, name });
  return {
    identifiedAs: name,
    agentKey,
    next: "Pass agentKey to get_sync_state, edit_lines, insert_lines and all timing writes.",
  };
}

function clearAgentIdentities(): void {
  identities.clear();
}

// -- Exports ------------------------------------------------------------------

export { agentIdentity, clearAgentIdentities, identifyAgent, requireAgentIdentity };
