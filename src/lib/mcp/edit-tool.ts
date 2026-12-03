import { typeLyrics } from "@braccato/insync/commands/edit-text";
import { type ShownRow, shiftedRange, shownEditText, shownRow } from "@braccato/insync/edit-text-shown-row";
import type { LinkGroup } from "@braccato/insync/group";
import { instanceAnchors } from "@braccato/insync/group-template-copy";
import type { LyricLine } from "@braccato/insync/line";
import { songEndOrUnbounded } from "@braccato/insync/song-end";
import { decideEditTextAction } from "@/domain/edit-text/decide-edit-text-action";
import { lineView } from "@/domain/mcp/line-view";
import { editedLines, optionalString, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";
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

// -- Tool ---------------------------------------------------------------------

/**
 * Rewrites rows of the Edit tab's text and runs it through the same decision a
 * typed edit gets, so matching syllables keep their timing and changed ones are
 * reconciled exactly as they would be for a person. Rows are never added or
 * removed, and timing is never set directly.
 */
function editLyricLines(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const lines = requireEditableLines();
  const input = editedLines(args);
  linesById(
    lines,
    input.map((line) => line.lineId),
  );
  const indexById = new Map(lines.map((line, index) => [line.id, index]));
  const splitCharacter = getSplitCharacter();
  const mainById = new Map(input.map(({ lineId, text }) => [lineId, text.trim()]));
  const edited = new Set(input.map(({ lineId }) => indexById.get(lineId) ?? -1));
  const shown = shownEditText(lines, splitCharacter, (line) => {
    const main = mainById.get(line.id);
    return main === undefined ? undefined : retypedRow(line, main, splitCharacter);
  });

  const { groups, agents } = useProjectStore.getState();
  const action = decideEditTextAction({
    text: shown.text,
    ranges: shown.ranges,
    defaultAgentId: agents[0]?.id ?? "v1",
    lines,
    groups,
    splitCharacter,
    anchors: instanceAnchors(docOfLines(lines)),
    songEnd: songEndOrUnbounded(useAudioStore.getState().duration),
  });
  if (action.kind !== "apply") return { saved: 0, lines: [] };
  if (action.structural && (action.detachedIds.length > 0 || action.removedIds.length > 0)) {
    const labels = groupLabels(lines, [...action.detachedIds, ...action.removedIds], groups);
    throw new ToolInputError(
      `This edit would detach ${labels.join(", ") || "linked instances"} from their link. Ask the user to make it in Composer's Edit tab.`,
    );
  }

  useProjectStore.getState().commit(typeLyrics(lines, action.finalLines));
  const after = useProjectStore.getState().lines;
  return {
    saved: edited.size,
    ...(action.detachedIds.length > 0 && { detachedLineIds: action.detachedIds }),
    splitCharacter,
    lines: [...edited]
      .toSorted((a, b) => a - b)
      .flatMap((index) => (after[index] ? [lineView(after[index], index, splitCharacter)] : [])),
  };
}

// -- Exports ------------------------------------------------------------------

export { editLyricLines };
