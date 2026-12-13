import type { LyricCommand } from "@braccato/insync/commands/command";
import { isRefused } from "@braccato/insync/commands/outcome";
import type { LyricLine } from "@braccato/insync/line";
import { anyTrackBounds } from "@braccato/insync/line-bounds";
import { forgetPlayedSpans } from "@/audio/playback-ranges";
import { fingerprintChanged } from "@/domain/alignment/fingerprint";
import { timingVersion } from "@/domain/mcp/line-view";
import { ToolInputError } from "@/domain/mcp/tool-args";
import { useProjectStore } from "@/stores/project";

// -- Functions ----------------------------------------------------------------

/**
 * Commits commands into one undo step: the first that changes the lyrics opens it (or, with `join`, joins the step
 * already open), and the rest amend it. A command that changes nothing never opens one, so nothing joins the user's
 * own last step by accident.
 */
function undoStep(join: boolean, agent: string): (command: LyricCommand) => void {
  const initial = useProjectStore.getState().lines;
  let open = join;
  return (command) => {
    const before = useProjectStore.getState().lines;
    const outcome = useProjectStore.getState().commit(command, open ? "amend" : "step");
    if (isRefused(outcome)) {
      const partial = before !== initial;
      if (partial) markAgentTimingChanges(initial, agent);
      throw new ToolInputError(
        `Composer refused ${command.note.command}: ${outcome.refused.reason}.${partial || join ? " Earlier edits were saved. Read the lines again." : ""}`,
      );
    }
    if (useProjectStore.getState().lines !== before) open = true;
  };
}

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
  const changed = after.lines.filter((line) => fingerprintChanged(byId.get(line.id), line));
  if (!changed.length) return [];
  forgetPlayedSpans(changed.flatMap((line) => anyTrackBounds(line) ?? []));
  const ids = changed.map((line) => line.id);
  after.recordAgentTimings(ids, agent);
  return ids;
}

/** Commits the commands as one undo step and marks the lines whose timing they changed as timed by an agent. */
function commitAsAgent(commands: readonly LyricCommand[], agent: string): string[] {
  const before = useProjectStore.getState().lines;
  const commit = undoStep(false, agent);
  for (const command of commands) commit(command);
  return markAgentTimingChanges(before, agent);
}

// -- Exports ------------------------------------------------------------------

export { commitAsAgent, markAgentTimingChanges, requireTimingVersions, undoStep };
