import { optionalString, records, requiredString, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";
import { linesById, requireEditableLines, requireOpenProject } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";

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

// -- Exports ------------------------------------------------------------------

export { flagForReview };
