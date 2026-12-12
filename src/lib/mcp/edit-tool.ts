import { editBackgroundText, typeLyrics } from "@braccato/insync/commands/edit-text";
import { lineEditCommand } from "@braccato/insync/commands/line-edits";
import { isRefused } from "@braccato/insync/commands/outcome";
import { type ShownRow, shiftedRange, shownEditText, shownRow } from "@braccato/insync/edit-text-shown-row";
import type { LinkGroup } from "@braccato/insync/group";
import { instanceAnchors } from "@braccato/insync/group-template-copy";
import { isSlotLine } from "@braccato/insync/instance-predicates";
import type { LyricLine, LineUpdate } from "@braccato/insync/line";
import { songEndOrUnbounded } from "@braccato/insync/song-end";
import { decideEditTextAction } from "@/domain/edit-text/decide-edit-text-action";
import { lineView } from "@/domain/mcp/line-view";
import { lineIdChanges } from "@/domain/mcp/line-id-changes";
import { type EditedLineArg, editedLines, optionalString, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";
import { markAgentTimingChanges, undoStep } from "@/lib/mcp/agent-commit";
import { agentIdentity } from "@/lib/mcp/agent-identity";
import { linesById, requireEditableLines, requireOpenProject } from "@/lib/mcp/tool-project";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { docOfLines } from "@/stores/project/with-body";
import { getSplitCharacter } from "@/utils/split-character";

// -- Helpers ------------------------------------------------------------------

function groupLabels(lines: readonly LyricLine[], lineIds: readonly string[], groups: readonly LinkGroup[]): string[] {
  const linesById = new Map(lines.map((line) => [line.id, line]));
  const labelsById = new Map(groups.map((group) => [group.id, group.label]));
  const labels = lineIds.flatMap((id) => {
    const groupId = linesById.get(id)?.groupId;
    const label = groupId && labelsById.get(groupId);
    return label ? [label] : [];
  });
  return [...new Set(labels)];
}

// A retyped row keeps its background token after the new main text, as typing in the Edit tab would.
function retypedRow(line: LyricLine, main: string, splitCharacter: string): ShownRow {
  const shown = shownRow(line, splitCharacter);
  const first = shown.backgrounds[0];
  const last = shown.backgrounds.at(-1);
  if (!first || !last) return { text: main, backgrounds: shown.backgrounds };
  const token = shown.text.slice(first.start, last.end);
  const lead = main ? `${main} ` : "";
  const backgrounds = shown.backgrounds.map(({ withoutMain: _, ...range }) => {
    const moved = shiftedRange(range, lead.length - first.start);
    return main ? moved : { ...moved, withoutMain: true as const };
  });
  return { text: `${lead}${token}`, backgrounds };
}

// Linked copies of a line share their background vocals, so one call can't give two copies different ones. A copy
// that left its link (detached) keeps its own.
function refuseSplitLinkedBackgrounds(lines: readonly LyricLine[], input: readonly EditedLineArg[]): void {
  const byId = new Map(lines.map((line) => [line.id, line]));
  const asked = new Map<string, string>();
  for (const { lineId, backgroundText } of input) {
    const line = byId.get(lineId);
    if (backgroundText === undefined || !isSlotLine(line)) continue;
    const copy = `${line.groupId}:${line.templateLineIdx}`;
    const text = backgroundText.trim();
    if (asked.has(copy) && asked.get(copy) !== text) {
      throw new ToolInputError(
        `${lineId} is a linked copy of another line in this call, and linked copies share background vocals. Give them the same backgroundText, or ask the user to unlink one in Composer.`,
      );
    }
    asked.set(copy, text);
  }
}

// Run the existing row operation on each targeted line, then fold the updates together so linked copies
// follow the batch once. Background text reconciliation needs only the target line.
function editBackgrounds(edits: Map<string, string>) {
  return lineEditCommand({ command: "edit background text", args: [...edits.keys()] }, (root, ctx) => {
    const updates: LineUpdate[] = [];
    for (const line of root.lines) {
      const text = edits.get(line.id);
      if (text === undefined) continue;
      const result = editBackgroundText(line.id, text).run({ ...root, lines: [line] }, ctx);
      if (isRefused(result)) return result;
      updates.push({ id: line.id, updates: { tracks: result.root.lines[0].tracks } });
    }
    return updates;
  });
}

// -- Functions ----------------------------------------------------------------

/**
 * Rewrites rows of the Edit tab's text and runs it through the same decision a
 * typed edit gets, so matching syllables keep their timing and changed ones are
 * reconciled exactly as they would be for a person. Rows are never added or
 * removed, and timing is never set directly. Background vocals given are then
 * set on the row, in the same undo step. `amend` joins the current undo step.
 */
function retypeLines(input: readonly EditedLineArg[], amend: boolean, agent: string): unknown {
  const lines = requireEditableLines();
  linesById(
    lines,
    input.map((line) => line.lineId),
  );
  refuseSplitLinkedBackgrounds(lines, input);
  const indexById = new Map(lines.map((line, index) => [line.id, index]));
  const splitCharacter = getSplitCharacter();
  const mainById = new Map(input.flatMap(({ lineId, text }) => (text === undefined ? [] : [[lineId, text.trim()]])));
  const edited = new Set(input.map(({ lineId }) => indexById.get(lineId) ?? -1));
  const store = useProjectStore.getState();
  const commit = undoStep(amend, agent);
  let detachedIds: readonly string[] = [];

  if (mainById.size > 0) {
    const shown = shownEditText(lines, splitCharacter, (line) => {
      const main = mainById.get(line.id);
      return main === undefined ? undefined : retypedRow(line, main, splitCharacter);
    });
    const action = decideEditTextAction({
      text: shown.text,
      ranges: shown.ranges,
      defaultAgentId: store.agents[0]?.id ?? "v1",
      lines,
      groups: store.groups,
      splitCharacter,
      anchors: instanceAnchors(docOfLines(lines)),
      songEnd: songEndOrUnbounded(useAudioStore.getState().duration),
    });
    if (action.kind === "apply") {
      if (action.structural && (action.detachedIds.length > 0 || action.removedIds.length > 0)) {
        const labels = groupLabels(lines, [...action.detachedIds, ...action.removedIds], store.groups);
        throw new ToolInputError(
          `This edit would detach ${labels.join(", ") || "linked instances"} from their link. Ask the user to make it in Composer's Edit tab.`,
        );
      }
      commit(typeLyrics(lines, action.finalLines));
      detachedIds = action.detachedIds;
    }
  }

  // Reconciling the text can hand a row's id to another row, so background vocals follow the row, not the id.
  const retyped = useProjectStore.getState().lines;
  const backgrounds = new Map<string, string>();
  for (const { lineId, backgroundText } of input) {
    const row = retyped[indexById.get(lineId) ?? -1];
    if (backgroundText === undefined || !row) continue;
    backgrounds.set(row.id, backgroundText.trim());
  }
  if (backgrounds.size) commit(editBackgrounds(backgrounds));

  markAgentTimingChanges(lines, agent);
  const after = useProjectStore.getState().lines;
  return {
    saved: edited.size,
    ...(detachedIds.length > 0 && { detachedLineIds: detachedIds }),
    ...lineIdChanges(
      lines,
      after,
      input.map(({ lineId }) => lineId),
    ),
    splitCharacter,
    lines: [...edited]
      .toSorted((a, b) => a - b)
      .flatMap((index) => (after[index] ? [lineView(after[index], index, splitCharacter)] : [])),
  };
}

// -- Tool ---------------------------------------------------------------------

function editLyricLines(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  return retypeLines(editedLines(args), false, agentIdentity(args) ?? "unidentified agent");
}

// -- Exports ------------------------------------------------------------------

export { editLyricLines, retypeLines };
