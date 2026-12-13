import type { Agent, AgentType } from "@braccato/insync/agent";
import { agentDisplayName } from "@braccato/insync/agent-display-name";
import { nextAgentId } from "@braccato/insync/agent-next-agent-id";
import type { LyricCommand } from "@braccato/insync/commands/command";
import { isRefused } from "@braccato/insync/commands/outcome";
import { assignSinger } from "@braccato/insync/commands/singer";
import { optionalString, stringList, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";
import { linesById, requireEditableLines, requireOpenProject } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";

// The Timeline gutter's singer picker, for an agent: who sings a line, from the
// project's singers or a new one added the way the picker adds it.

// -- Constants ----------------------------------------------------------------

const AGENT_TYPES: readonly AgentType[] = ["person", "character", "group", "organization", "other"];

// -- Functions ----------------------------------------------------------------

function singerView(agent: Agent): { id: string; name: string; type: AgentType } {
  return { id: agent.id, name: agentDisplayName(agent), type: agent.type };
}

function existingSinger(agents: readonly Agent[], singerId: string): Agent {
  const agent = agents.find((candidate) => candidate.id === singerId);
  if (agent) return agent;
  throw new ToolInputError(
    `Unknown singerId ${singerId}. The project's singers: ${agents.map((a) => `${a.id} (${agentDisplayName(a)})`).join(", ")}. Pass newSinger to add one.`,
  );
}

// A name the project already has (any case) is that singer, so an agent never adds a duplicate.
function namedSinger(agents: readonly Agent[], value: unknown): { agent: Agent; created: boolean } {
  if (typeof value !== "object" || value === null) throw new ToolInputError("newSinger must be an object.");
  const { name, type = "person" } = value as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim()) throw new ToolInputError("newSinger.name is required.");
  if (!AGENT_TYPES.includes(type as AgentType)) {
    throw new ToolInputError(`newSinger.type must be one of ${AGENT_TYPES.join(", ")}.`);
  }
  const wanted = name.trim().toLowerCase();
  const known = agents.find((agent) => agentDisplayName(agent).toLowerCase() === wanted);
  if (known) return { agent: known, created: false };
  return { agent: { id: nextAgentId([...agents]), type: type as AgentType, name: name.trim() }, created: true };
}

// The new singer joins the project inside the assignment's own step, so one undo takes back the whole call.
function withNewSinger(command: LyricCommand, agent: Agent): LyricCommand {
  return { ...command, run: (root, ctx) => command.run({ ...root, agents: [...root.agents, agent] }, ctx) };
}

// -- Tool ---------------------------------------------------------------------

/** Sets who sings lines, as one undo step. */
function setSinger(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const lines = requireEditableLines();
  const lineIds = stringList(args.lineIds, "lineIds");
  if (lineIds.length === 0) throw new ToolInputError("lineIds must name at least one line.");
  linesById(lines, lineIds);
  const singerId = optionalString(args, "singerId");
  if ((singerId === undefined) === (args.newSinger === undefined)) {
    throw new ToolInputError("Pass either singerId or newSinger.");
  }
  const store = useProjectStore.getState();
  const { agent, created } =
    singerId === undefined
      ? namedSinger(store.agents, args.newSinger)
      : { agent: existingSinger(store.agents, singerId), created: false };
  const assign = assignSinger(lineIds, agent.id);
  const outcome = store.commit(created ? withNewSinger(assign, agent) : assign);
  if (isRefused(outcome)) throw new ToolInputError(`Composer refused the change: ${JSON.stringify(outcome.refused)}.`);
  return { singer: singerView(agent), created, lineIds };
}

// -- Exports ------------------------------------------------------------------

export { setSinger, singerView };
