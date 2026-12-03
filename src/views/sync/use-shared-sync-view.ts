import type { LinkGroup } from "@braccato/insync/group";
import type { LyricLine } from "@braccato/insync/line";
import type { SyncCursor } from "@braccato/insync/sync-cursor";
import { foldedLineIds } from "@braccato/insync/sync-folded-lines";
import type { SkippedInstance } from "@braccato/insync/sync-skipped-instances";
import { useMemo } from "react";
import { getSplitCharacter } from "@/utils/split-character";
import { laneGroupTags, placingInstanceName } from "@/views/sync/shared-sync-tags";

// -- Hooks --------------------------------------------------------------------

function useSharedSyncView(
  lines: readonly LyricLine[],
  groups: readonly LinkGroup[],
  cursor: SyncCursor,
  skippedInstances: readonly SkippedInstance[],
) {
  const skippedLineIds = useMemo(
    () => new Set(skippedInstances.flatMap((instance) => instance.lineIds)),
    [skippedInstances],
  );
  const skippedByLastLineId = useMemo(
    () =>
      new Map<string, SkippedInstance>(
        skippedInstances.map((instance) => [lines[instance.lastLineIndex].id, instance]),
      ),
    [skippedInstances, lines],
  );
  const groupTags = useMemo(() => laneGroupTags(lines, groups, cursor), [lines, groups, cursor]);
  const placingName = useMemo(() => placingInstanceName(lines, groups, cursor), [lines, groups, cursor]);
  const folded = useMemo(() => foldedLineIds(lines, groups, cursor, getSplitCharacter()), [lines, groups, cursor]);
  return { skippedLineIds, skippedByLastLineId, groupTags, folded, placingName };
}

// -- Exports ------------------------------------------------------------------

export { useSharedSyncView };
