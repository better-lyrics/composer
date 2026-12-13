import { isExportedLine } from "@braccato/insync/line-export";
import { timingFingerprint } from "@/domain/alignment/fingerprint";
import { timingVersion } from "@/domain/mcp/line-view";
import {
  optionalString,
  records,
  requiredString,
  rowBatch,
  type ToolArgs,
  ToolInputError,
} from "@/domain/mcp/tool-args";
import { requireTimingReviewer } from "@/lib/mcp/agent-identity";
import { linesById, requireEditableLines, requireOpenProject } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";
import { getSplitCharacter } from "@/utils/split-character";

// -- Constants ----------------------------------------------------------------

const MAX_NOTE_LENGTH = 280;

// -- Tool ---------------------------------------------------------------------

/** Points a person at lines the agent couldn't settle: a flag in the Timeline's gutter, with the agent's note. */
function flagForReview(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const flags = records(args, "lines").map((line, index) => {
    const note = line.note;
    if (typeof note !== "string") throw new ToolInputError(`lines[${index}].note must be a string.`);
    if (note.length > MAX_NOTE_LENGTH) {
      throw new ToolInputError(`lines[${index}].note must be at most ${MAX_NOTE_LENGTH} characters.`);
    }
    return { lineId: requiredString(line, "lineId"), note: note.trim() };
  });
  const store = useProjectStore.getState();
  linesById(
    requireEditableLines(),
    flags.map((flag) => flag.lineId),
  );
  store.setReviewFlags(flags);
  const { lines, reviewFlags } = useProjectStore.getState();
  return { flaggedLines: lines.filter((line) => reviewFlags[line.id]).length };
}

function markLinesReviewed(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  requireTimingReviewer(args);
  const input = rowBatch(records(args, "lines"), "lines");
  const ids = input.map((item) => requiredString(item, "lineId"));
  const byId = linesById(requireEditableLines(), ids);
  const reviews = Object.fromEntries(
    input.map((item, index) => {
      const line = byId.get(ids[index])!;
      if (!isExportedLine(line, getSplitCharacter())) throw new ToolInputError(`${line.id} has no exportable timing.`);
      if (requiredString(item, "timingVersion") !== timingVersion(line)) {
        throw new ToolInputError(`Timing changed on ${line.id}. Read and check the line again before approving it.`);
      }
      return [line.id, timingFingerprint(line)];
    }),
  );
  useProjectStore.getState().markLinesReviewed(reviews);
  return { reviewedLineIds: Object.keys(reviews) };
}

// -- Exports ------------------------------------------------------------------

export { flagForReview, markLinesReviewed };
