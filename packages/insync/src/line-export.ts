import type { LyricLine } from "./line";
import { anyTrackBounds, effectiveBounds } from "./line-bounds";
import { isSyncableLine, type SyncProgress } from "./line-sync-progress";
import { backgroundText } from "./line-text";
import { memoBySplitCharacter } from "./memo-by-identity";
import type { Bounds } from "./word-bounds";

// -- Predicates ---------------------------------------------------------------

function isExportedLine(line: LyricLine, splitChar: string): boolean {
  if (isSyncableLine(line, splitChar)) return anyTrackBounds(line) !== null;
  return effectiveBounds(line) !== null && !!backgroundText(line, splitChar)?.trim();
}

function exportedBounds(line: LyricLine, splitChar: string): Bounds | null {
  return isExportedLine(line, splitChar) ? anyTrackBounds(line) : null;
}

// -- Aggregates ---------------------------------------------------------------

function countExported(lines: readonly LyricLine[], splitChar: string): SyncProgress {
  let done = 0;
  let total = 0;
  for (const line of lines) {
    if (!isSyncableLine(line, splitChar)) continue;
    total += 1;
    if (isExportedLine(line, splitChar)) done += 1;
  }
  return { done, total };
}

const exportProgress = memoBySplitCharacter(countExported);

// -- Exports ------------------------------------------------------------------

export { exportedBounds, exportProgress, isExportedLine };
