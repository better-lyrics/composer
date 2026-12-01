import { typeLyrics } from "insync/commands/edit-text";
import { linesToEditText } from "insync/edit-text";
import type { LinkGroup } from "insync/group";
import { instanceAnchors } from "insync/group-template-copy";
import type { LyricLine } from "insync/line";
import { songEndOrUnbounded } from "insync/song-end";
import { decideEditTextAction } from "@/domain/edit-text/decide-edit-text-action";
import { lineView } from "@/domain/mcp/line-view";
import { type ToolArgs, ToolInputError, editedLines, optionalString } from "@/domain/mcp/tool-args";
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
  const rows = linesToEditText(lines, splitCharacter).split("\n");
  const edited = new Set<number>();
  for (const { lineId, text } of input) {
    const index = indexById.get(lineId) ?? -1;
    rows[index] = text.trim();
    edited.add(index);
  }

  const { groups, agents } = useProjectStore.getState();
  const action = decideEditTextAction({
    text: rows.join("\n"),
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
