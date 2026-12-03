import type { LinkGroup } from "@braccato/insync/group";
import { instanceStart, instancesInLineOrder, keepsOwnTiming } from "@braccato/insync/group-shared-timing";
import { attachedLineIndices } from "@braccato/insync/instance-enumerate";
import { instanceName } from "@braccato/insync/instance-name";
import type { LyricLine } from "@braccato/insync/line";
import { isSyncableLine } from "@braccato/insync/line-sync-progress";
import type { SyncCursor } from "@braccato/insync/sync-cursor";
import { sharedAnchorAt } from "@braccato/insync/sync-shared-anchor";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

interface LaneGroupTag {
  label: string;
  color: string;
}

// -- Functions ----------------------------------------------------------------

function sharedSuffix(
  lines: readonly LyricLine[],
  groups: readonly LinkGroup[],
  group: LinkGroup,
  instanceIdx: number,
  anchorIndex: number,
  cursor: SyncCursor,
): string {
  if (keepsOwnTiming(group, instanceIdx)) return " · own timing";
  if (!sharedAnchorAt(lines, groups, { lineIndex: anchorIndex, wordIndex: 0 }, getSplitCharacter())) return "";
  if (instanceStart(lines, group.id, instanceIdx) !== null) return " · placed";
  return cursor.lineIndex === anchorIndex && cursor.wordIndex === 0 ? " · tap to place" : " · shared";
}

function laneGroupTags(
  lines: readonly LyricLine[],
  groups: readonly LinkGroup[],
  cursor: SyncCursor,
): Map<string, LaneGroupTag> {
  const tags = new Map<string, LaneGroupTag>();
  for (const group of groups) {
    for (const instanceIdx of instancesInLineOrder(lines, group.id)) {
      const indices = attachedLineIndices(lines, group.id, instanceIdx);
      const first = indices.find((index) => isSyncableLine(lines[index], getSplitCharacter())) ?? indices[0];
      if (first === undefined) continue;
      const suffix = group.sharesTiming ? sharedSuffix(lines, groups, group, instanceIdx, first, cursor) : "";
      tags.set(lines[first].id, { label: `${instanceName(lines, group, instanceIdx)}${suffix}`, color: group.color });
    }
  }
  return tags;
}

function placingInstanceName(lines: readonly LyricLine[], groups: readonly LinkGroup[], cursor: SyncCursor) {
  const anchor = sharedAnchorAt(lines, groups, cursor, getSplitCharacter());
  const group = anchor && groups.find((candidate) => candidate.id === anchor.groupId);
  return anchor && group ? instanceName(lines, group, anchor.instanceIdx) : null;
}

// -- Exports ------------------------------------------------------------------

export type { LaneGroupTag };
export { laneGroupTags, placingInstanceName };
