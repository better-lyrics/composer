import type { LyricCommand } from "@braccato/insync/commands/command";
import { isRefused } from "@braccato/insync/commands/outcome";
import { fingerprintChanged } from "@/domain/alignment/fingerprint";
import { ToolInputError } from "@/domain/mcp/tool-args";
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
 * Commits the commands as one undo step and marks every line whose timing they
 * changed, linked copies included, as timed by an agent.
 */
function commitAsAgent(commands: readonly LyricCommand[]): string[] {
  const store = useProjectStore.getState();
  const before = new Map(store.lines.map((line) => [line.id, line]));
  let first = true;
  for (const command of commands) {
    const outcome = useProjectStore.getState().commit(command, first ? "step" : "amend");
    if (isRefused(outcome)) {
      console.warn("[McpBridge]", "agent timing edit refused", outcome.refused);
      continue;
    }
    first = false;
  }
  const after = useProjectStore.getState();
  const changed = after.lines.filter((line) => fingerprintChanged(before.get(line.id), line)).map((line) => line.id);
  if (changed.length > 0) after.recordAgentTimings(changed);
  return changed;
}

// -- Exports ------------------------------------------------------------------

export { commitAsAgent, requireTimingVersions };
