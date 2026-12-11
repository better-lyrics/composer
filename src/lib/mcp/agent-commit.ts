import type { LyricCommand } from "@braccato/insync/commands/command";
import type { LyricLine } from "@braccato/insync/line";
import { isRefused } from "@braccato/insync/commands/outcome";
import { fingerprintChanged } from "@/domain/alignment/fingerprint";
import { ToolInputError } from "@/domain/mcp/tool-args";
import { requireAgentIdentity } from "@/lib/mcp/agent-identity";
import { timingVersion } from "@/domain/mcp/line-view";
import { useProjectStore } from "@/stores/project";

// -- Functions ----------------------------------------------------------------

/** Refuses the call when a line's timing changed after the agent read it. */
function requireTimingVersions(expected: ReadonlyMap<string, string>): void {
  const byId = new Map(useProjectStore.getState().lines.map((line) => [line.id, line]));
  const stale = [...expected].filter(([lineId, version]) => {
    const line = byId.get(lineId);
    return line !== undefined && timingVersion(line) !== version;
  });
  if (stale.length > 0) {
    throw new ToolInputError(
      `The timing of ${stale.map(([lineId]) => lineId).join(", ")} changed since you read it (someone may be editing in Composer). Read it again with get_lines.`,
    );
  }
}

/**
 * Marks every line whose timing changed since `before`, linked copies included, as timed by `agent`. A text edit
 * that re-spreads syllables changes timing too, so an agent's text tools mark lines as well.
 */
function markAgentTimingChanges(before: readonly LyricLine[], agent: string): string[] {
  const byId = new Map(before.map((line) => [line.id, line]));
  const after = useProjectStore.getState();
  const changed = after.lines.filter((line) => fingerprintChanged(byId.get(line.id), line)).map((line) => line.id);
  if (changed.length > 0) after.recordAgentTimings(changed, agent);
  return changed;
}

/** Commits the commands as one undo step and marks the lines whose timing they changed as timed by an agent. */
function commitAsAgent(commands: readonly LyricCommand[]): string[] {
  const agent = requireAgentIdentity();
  const before = useProjectStore.getState().lines;
  let first = true;
  for (const command of commands) {
    const outcome = useProjectStore.getState().commit(command, first ? "step" : "amend");
    if (isRefused(outcome)) {
      console.warn("[McpBridge]", "agent timing edit refused", outcome.refused);
      continue;
    }
    first = false;
  }
  return markAgentTimingChanges(before, agent);
}

// -- Exports ------------------------------------------------------------------

export { commitAsAgent, markAgentTimingChanges, requireTimingVersions };
