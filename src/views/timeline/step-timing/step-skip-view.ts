import type { LinkGroup } from "@braccato/insync/group";
import { firstFullyTimedInstance, sharedInstancesInLineOrder } from "@braccato/insync/group-shared-timing";
import { instanceKey } from "@braccato/insync/instance-key";
import { instanceName } from "@braccato/insync/instance-name";
import type { LyricLine } from "@braccato/insync/line";
import { drawnLine } from "@braccato/insync/line-drawn-track";
import { skippedSharedInstances } from "@braccato/insync/sync-skipped-instances";
import { stepSkippedLineIds } from "@/domain/step-timing/step-skip";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

interface StepSkipView {
  skippedLineIds: Set<string>;
  // Keyed by instanceKey: the name of the copy a skipped shared repeat follows.
  follows: Map<string, string>;
}

// -- Functions ----------------------------------------------------------------

function stepSkipView(
  storedLines: readonly LyricLine[],
  groups: readonly LinkGroup[],
  collapsedInstances: Readonly<Record<string, boolean>>,
  cursorLine: LyricLine | null,
): StepSkipView {
  const lines = storedLines.map((value) => drawnLine(value, getSplitCharacter()));
  const isCollapsed = (groupId: string, instanceIdx: number) =>
    collapsedInstances[instanceKey(groupId, instanceIdx)] ?? false;
  const skippedLineIds = stepSkippedLineIds(lines, groups, isCollapsed, cursorLine, getSplitCharacter());
  const follows = new Map<string, string>();
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  for (const skipped of skippedSharedInstances(lines, groups, getSplitCharacter())) {
    const group = groupsById.get(skipped.groupId);
    if (!group || !skipped.lineIds.some((id) => skippedLineIds.has(id))) continue;
    const source = firstFullyTimedInstance(
      lines,
      group.id,
      sharedInstancesInLineOrder(lines, group),
      getSplitCharacter(),
    );
    if (source !== undefined)
      follows.set(instanceKey(group.id, skipped.instanceIdx), instanceName(lines, group, source));
  }
  return { skippedLineIds, follows };
}

// -- Exports ------------------------------------------------------------------

export type { StepSkipView };
export { stepSkipView };
