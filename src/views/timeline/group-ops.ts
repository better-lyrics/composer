import type { LinkGroup } from "@braccato/insync/group";
import { GROUP_COLORS, pickNextGroupColor } from "@braccato/insync/group-colors";
import { initialGroupSharing } from "@braccato/insync/group-initial-sharing";
import { type LineTemplate, languagesToTemplate, wordsToTemplate } from "@braccato/insync/group-template";
import { templateSlotSources } from "@braccato/insync/group-template-source";
import { instanceBounds } from "@braccato/insync/instance-bounds";
import { trackPieces } from "@braccato/insync/language-pieces";
import type { LyricLine } from "@braccato/insync/line";
import { mainBounds } from "@braccato/insync/line-bounds";
import { drawnSyllables } from "@braccato/insync/line-drawn-track";
import { linePassthroughOf } from "@braccato/insync/line-passthrough";
import { backgroundText, lineText } from "@braccato/insync/line-text";
import { backgroundTrack, isSpanTimed, mainTrack, roleWords } from "@braccato/insync/line-track";
import { songEndOrUnbounded } from "@braccato/insync/song-end";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types ---------------------------------------------------------------------

interface CreateGroupResult {
  group: LinkGroup;
  updatedLines: LyricLine[];
}

// -- Selection helpers --------------------------------------------------------

function lineIdsAreContiguous(lines: LyricLine[], selectedLineIds: ReadonlySet<string>): boolean {
  if (selectedLineIds.size === 0) return false;
  const indices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (selectedLineIds.has(lines[i].id)) indices.push(i);
  }
  if (indices.length !== selectedLineIds.size) return false;
  for (let i = 1; i < indices.length; i++) {
    if (indices[i] !== indices[i - 1] + 1) return false;
  }
  return true;
}

// Expand a selection to fill any gaps between min and max selected indices.
// Returns the expanded set, or null if any in-between line is already part of a group
// (which would make the resulting group invalid).
function fillSelectionGaps(
  lines: LyricLine[],
  selectedLineIds: ReadonlySet<string>,
): { expanded: Set<string>; addedCount: number } | null {
  if (selectedLineIds.size === 0) return null;
  const indices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (selectedLineIds.has(lines[i].id)) indices.push(i);
  }
  if (indices.length === 0) return null;
  const min = indices[0];
  const max = indices[indices.length - 1];
  const expanded = new Set<string>();
  let addedCount = 0;
  for (let i = min; i <= max; i++) {
    const line = lines[i];
    if (line.groupId !== undefined) return null; // any in-between is grouped → can't form coherent group
    if (!selectedLineIds.has(line.id)) addedCount++;
    expanded.add(line.id);
  }
  return { expanded, addedCount };
}

function selectionTouchesAnyGroup(lines: LyricLine[], selectedLineIds: ReadonlySet<string>): boolean {
  for (const line of lines) {
    if (selectedLineIds.has(line.id) && line.groupId !== undefined) return true;
  }
  return false;
}

// -- Create group --------------------------------------------------------------

function nextGroupId(existingGroups: LinkGroup[]): string {
  const used = new Set(existingGroups.map((g) => g.id));
  let i = 1;
  while (used.has(`g${i}`)) i++;
  return `g${i}`;
}

function createGroupFromSelection(
  lines: LyricLine[],
  selectedLineIds: ReadonlySet<string>,
  existingGroups: LinkGroup[],
  shareTimingInNewGroups: boolean,
  options: { label?: string; duration?: number } = {},
): CreateGroupResult | null {
  if (!lineIdsAreContiguous(lines, selectedLineIds)) return null;
  if (selectionTouchesAnyGroup(lines, selectedLineIds)) return null;

  const groupId = nextGroupId(existingGroups);
  const usedColors = existingGroups.map((g) => g.color);
  const color = pickNextGroupColor(usedColors.length > 0 ? usedColors : GROUP_COLORS.slice(0, 0));
  const label = options.label ?? `Group ${existingGroups.length + 1}`;

  let templateLineIdx = 0;
  const updatedLines = lines.map((line) => {
    if (!selectedLineIds.has(line.id)) return line;
    const updated: LyricLine = {
      ...line,
      groupId,
      instanceIdx: 0,
      templateLineIdx: templateLineIdx,
    };
    templateLineIdx++;
    return updated;
  });

  const shared = initialGroupSharing(
    updatedLines,
    { id: groupId, label, color, templateVersion: 1 },
    shareTimingInNewGroups,
    getSplitCharacter(),
    songEndOrUnbounded(options.duration ?? 0),
  );
  return { group: shared.group, updatedLines: shared.lines };
}

// -- Duplicate as linked -------------------------------------------------------

function instanceToTemplate(lines: LyricLine[], groupId: string, instanceIdx: number): LineTemplate[] {
  const sources = templateSlotSources(lines, groupId, instanceIdx);
  const startTime = Math.min(
    ...sources.flatMap(({ line, shift }) => {
      const bounds = instanceBounds([line]);
      return bounds && shift !== null ? [bounds.begin + shift] : [];
    }),
  );
  const instanceStart = Number.isFinite(startTime) ? startTime : 0;

  return sources.map(({ line, slot, shift }) => {
    const timed = shift !== null;
    const lineStart = instanceStart - (shift ?? 0);
    const mainWords = timed ? roleWords(line, "main") : undefined;
    const background = backgroundTrack(line);
    const drawnBackground = timed ? drawnSyllables(line, "bg", getSplitCharacter()) : [];
    const bgWords = drawnBackground.length > 0 ? drawnBackground : undefined;
    const tplWords = mainWords && wordsToTemplate(mainWords, lineStart, trackPieces(line, "main"));
    const tplBgWords = bgWords && wordsToTemplate(bgWords, lineStart, trackPieces(line, "bg"));

    const lineBounds = timed ? mainBounds(line) : undefined;
    const passthrough = linePassthroughOf(line);
    return {
      slot,
      text: lineText(line, getSplitCharacter()),
      agentId: mainTrack(line).agentId,
      relativeBegin: lineBounds ? lineBounds.begin - lineStart : undefined,
      relativeEnd: lineBounds ? lineBounds.end - lineStart : undefined,
      words: tplWords,
      backgroundText: backgroundText(line, getSplitCharacter()),
      backgroundWords: tplBgWords,
      backgroundTextSource: background?.source,
      ...(timed && background && isSpanTimed(background) && { backgroundLineSynced: true }),
      languages: languagesToTemplate(line.languages),
      ...(passthrough && { passthrough }),
    };
  });
}

// -- Exports -------------------------------------------------------------------

export {
  createGroupFromSelection,
  fillSelectionGaps,
  instanceToTemplate,
  lineIdsAreContiguous,
  selectionTouchesAnyGroup,
};
