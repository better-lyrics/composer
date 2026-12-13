import { optionalString, requiredString, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";
import { requireOpenProject } from "@/lib/mcp/tool-project";

// The relay identifies the tab, not the MCP client. Each caller carries its own key.
const identities = new Map<string, { projectId: string; name: string; canReviewTiming: boolean }>();
const MAX_PART_LENGTH = 60;
const TIMING_REVIEWERS = {
  astra: { major: 6, minor: 3 },
};

function part(args: ToolArgs, key: string, required: boolean): string | undefined {
  const value = (required ? requiredString(args, key) : optionalString(args, key))?.trim().replace(/\s+/g, " ");
  if (value && value.length > MAX_PART_LENGTH) {
    throw new ToolInputError(`${key} must be at most ${MAX_PART_LENGTH} characters.`);
  }
  return value || undefined;
}

// identify_agent is self-reported. Only the model and version count, never the harness.
function canReviewTiming(model: string, version?: string): boolean {
  const id = model
    .toLowerCase()
    .replaceAll(" ", "-")
    .replace(/^gpt-?/, "");
  return Object.entries(TIMING_REVIEWERS).some(([family, minimum]) => {
    let release: string | undefined;
    if (id === family) release = version;
    else if (id.startsWith(`${family}-`)) release = id.slice(family.length + 1);
    else if (id.endsWith(`-${family}`)) release = id.slice(0, -family.length - 1);
    const match = release?.match(/^v?(\d+)\.(\d+)(?:\.\d+)?$/i);
    if (!match) return false;
    const major = Number(match[1]);
    return major > minimum.major || (major === minimum.major && Number(match[2]) >= minimum.minor);
  });
}

function identityFor(args: ToolArgs) {
  const key = optionalString(args, "agentKey");
  if (key === undefined) return null;
  const identity = identities.get(key);
  if (!identity || identity.projectId !== requireOpenProject(optionalString(args, "projectId"))) {
    throw new ToolInputError("Unknown agentKey for this project. Call identify_agent again.");
  }
  return identity;
}

function agentIdentity(args: ToolArgs): string | null {
  return identityFor(args)?.name ?? null;
}

function requireTimingReviewer(args: ToolArgs): void {
  if (!identityFor(args)?.canReviewTiming) {
    throw new ToolInputError(
      "mark_lines_reviewed requires an agentKey for which identify_agent returned canReviewTiming: true.",
    );
  }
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
  const canReview = canReviewTiming(model, version);
  identities.set(agentKey, { projectId, name, canReviewTiming: canReview });
  return {
    identifiedAs: name,
    canReviewTiming: canReview,
    agentKey,
    next: "Pass agentKey to get_sync_state, edit_lines, insert_lines and all timing writes.",
  };
}

function clearAgentIdentities(): void {
  identities.clear();
}

// -- Exports ------------------------------------------------------------------

export { agentIdentity, clearAgentIdentities, identifyAgent, requireAgentIdentity, requireTimingReviewer };
