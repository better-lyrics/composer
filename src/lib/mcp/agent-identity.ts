import { optionalString, requiredString, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";

// Which agent is timing lyrics through this tab: its model, version and
// harness. Projects it times keep the name, and exports and shared timing
// carry it, so it stays known where models sync lyrics.

// -- Constants ----------------------------------------------------------------

const MAX_PART_LENGTH = 60;

// -- State --------------------------------------------------------------------

let identity: string | null = null;

// -- Functions ----------------------------------------------------------------

function part(args: ToolArgs, key: string, required: boolean): string | undefined {
  const value = (required ? requiredString(args, key) : optionalString(args, key))?.trim().replace(/\s+/g, " ");
  if (value && value.length > MAX_PART_LENGTH) {
    throw new ToolInputError(`${key} must be at most ${MAX_PART_LENGTH} characters.`);
  }
  return value || undefined;
}

function agentIdentity(): string | null {
  return identity;
}

/** For tools that don't need an identity, such as text edits: the agent, or a plain mark when it never said. */
function agentIdentityOrUnknown(): string {
  return identity ?? "unidentified agent";
}

/** The identifying agent's name, or a refusal that tells it to identify first. */
function requireAgentIdentity(): string {
  if (identity) return identity;
  throw new ToolInputError(
    "Call identify_agent first with your model name, its version and the harness you run in. Composer records which agent timed the lyrics.",
  );
}

// -- Tool ---------------------------------------------------------------------

function identifyAgent(args: ToolArgs): unknown {
  const model = part(args, "model", true)!;
  const version = part(args, "version", false);
  const harness = part(args, "harness", false);
  identity = [model, version, harness && `via ${harness}`].filter(Boolean).join(" ");
  return { identifiedAs: identity };
}

// -- Exports ------------------------------------------------------------------

export { agentIdentity, agentIdentityOrUnknown, identifyAgent, requireAgentIdentity };
