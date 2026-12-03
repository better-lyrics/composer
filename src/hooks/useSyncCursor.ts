import type { LyricLine } from "@braccato/insync/line";
import type { SyncGranularity } from "@braccato/insync/line-sync-progress";
import { syncAddressPosition } from "@braccato/insync/sync-address";
import { storedSyncPosition } from "@braccato/insync/sync-anchor-gesture";
import type { SyncCursor } from "@braccato/insync/sync-cursor";
import { resolveSyncCursor } from "@braccato/insync/sync-cursor";
import {
  keptReRecording,
  reRecordingAt,
  type SkippedInstance,
  skippedSharedInstances,
  syncPositionPastSkipped,
} from "@braccato/insync/sync-skipped-instances";
import { useMemo } from "react";
import { useOpenProjectId } from "@/hooks/useOpenProjectId";
import { openProjectIdSnapshot } from "@/lib/open-project-session";
import { useProjectStore } from "@/stores/project";
import { getSplitCharacter } from "@/utils/split-character";
import type { SyncReRecording, SyncState } from "@/utils/sync-helpers";

// -- Re-recording -------------------------------------------------------------

// A re-record belongs to the project it started in, so a project switch never carries it over.
function syncReRecordingAt(
  skippedInstances: readonly SkippedInstance[],
  lines: readonly LyricLine[],
  lineIndex: number,
): SyncReRecording | undefined {
  const reRecording = reRecordingAt(skippedInstances, lines, lineIndex);
  return reRecording && { ...reRecording, projectId: openProjectIdSnapshot() };
}

function keptSyncReRecording(
  reRecording: SyncReRecording | undefined,
  lines: readonly LyricLine[],
  cursor: SyncCursor,
): SyncReRecording | undefined {
  return reRecording && keptReRecording(reRecording, lines, cursor) && reRecording;
}

// -- Hook ---------------------------------------------------------------------

function useSyncCursor(lines: readonly LyricLine[], syncState: SyncState, granularity: SyncGranularity) {
  const history = useProjectStore((s) => s.history);
  const historyIndex = useProjectStore((s) => s.historyIndex);
  const groups = useProjectStore((s) => s.groups);
  const skippedInstances = useMemo(() => skippedSharedInstances(lines, groups, getSplitCharacter()), [lines, groups]);
  const stored = storedSyncPosition(syncState, lines, { history, historyIndex });
  const openProjectId = useOpenProjectId();
  const reRecording = syncState.reRecording?.projectId === openProjectId ? syncState.reRecording : undefined;
  const { cursor, jumped } = useMemo(
    () =>
      syncPositionPastSkipped(
        lines,
        skippedInstances,
        resolveSyncCursor(
          lines,
          syncAddressPosition(lines, stored.position),
          stored.jumped,
          granularity,
          getSplitCharacter(),
        ),
        stored.jumped,
        getSplitCharacter(),
        reRecording,
      ),
    [lines, skippedInstances, stored.position, stored.jumped, granularity, reRecording],
  );
  return { cursor, jumped, skippedInstances };
}

// -- Exports ------------------------------------------------------------------

export { keptSyncReRecording, syncReRecordingAt, useSyncCursor };
