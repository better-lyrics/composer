import { deleteLine } from "@braccato/insync/commands/instance-rows";
import { insertEmptyLine } from "@braccato/insync/commands/line-edits";
import { isRefused } from "@braccato/insync/commands/outcome";
import { isLinked } from "@braccato/insync/instance-predicates";
import type { LyricLine } from "@braccato/insync/line";
import { lineIdChanges } from "@/domain/mcp/line-id-changes";
import {
  optionalString,
  records,
  requiredString,
  rowBatch,
  rowText,
  stringList,
  type ToolArgs,
  ToolInputError,
} from "@/domain/mcp/tool-args";
import { agentIdentity } from "@/lib/mcp/agent-identity";
import { retypeLines } from "@/lib/mcp/edit-tool";
import { linesById, requireEditableLines, requireOpenProject } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";

// The Edit tab's row operations: Insert line and Delete line. Rows of a linked
// instance are refused, since changing one copy's rows changes the link.

// -- Functions ----------------------------------------------------------------

function refuseLinked(lines: readonly LyricLine[], verb: string): void {
  const linked = lines.filter(isLinked);
  if (linked.length === 0) return;
  throw new ToolInputError(
    `${linked.map((line) => line.id).join(", ")} belong to a linked section (a repeated chorus, say), so ${verb} would change every copy. Ask the user to do it in Composer.`,
  );
}

// -- Tools --------------------------------------------------------------------

/** Inserts rows next to a line, then types their lyrics, as one undo step. */
function insertLines(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const before = requireEditableLines();
  const agent = agentIdentity(args) ?? "unidentified agent";
  const anchorLineId = requiredString(args, "anchorLineId");
  const anchor = linesById(before, [anchorLineId]).get(anchorLineId)!;
  const position = args.position ?? "below";
  if (position !== "above" && position !== "below") throw new ToolInputError("position must be above or below.");
  refuseLinked([anchor], "inserting next to them");
  const rows = rowBatch(records(args, "lines"), "lines").map((line, index) => rowText(line, `lines[${index}]`, true));

  const newIds: string[] = [];
  for (let index = 0; index < rows.length; index++) {
    const known = new Set(useProjectStore.getState().lines.map((line) => line.id));
    const command =
      index === 0
        ? insertEmptyLine({ anchorLineId, position })
        : insertEmptyLine({ anchorLineId: newIds[index - 1], position: "below" });
    if (isRefused(useProjectStore.getState().commit(command, index === 0 ? "step" : "amend"))) {
      throw new ToolInputError(`Composer could not insert a line next to ${anchorLineId}.`);
    }
    const added = useProjectStore.getState().lines.find((line) => !known.has(line.id));
    if (added) newIds.push(added.id);
  }
  retypeLines(
    newIds.map((lineId, index) => ({ lineId, ...rows[index] })),
    true,
    agent,
  );
  const after = useProjectStore.getState().lines;
  return { ...lineIdChanges(before, after, []), inserted: rows.length };
}

/** Deletes rows, as one undo step. */
function deleteLines(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const before = requireEditableLines();
  const lineIds = rowBatch(stringList(args.lineIds, "lineIds"), "lineIds");
  if (lineIds.length === 0) throw new ToolInputError("lineIds must name at least one line.");
  const byId = linesById(before, lineIds);
  refuseLinked(
    lineIds.map((lineId) => byId.get(lineId)!),
    "deleting them",
  );
  for (const [index, lineId] of lineIds.entries()) {
    const outcome = useProjectStore.getState().commit(deleteLine(lineId), index === 0 ? "step" : "amend");
    if (isRefused(outcome)) throw new ToolInputError(`Could not delete ${lineId}: ${outcome.refused.reason}.`);
  }
  return lineIdChanges(before, useProjectStore.getState().lines, []);
}

// -- Exports ------------------------------------------------------------------

export { deleteLines, insertLines };
