import type { LyricLine } from "./line";
import { anyTrackBounds, effectiveBounds } from "./line-bounds";
import { isSyncableLine, type SyncProgress } from "./line-sync-progress";
import { backgroundText } from "./line-text";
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

let lastProgress: { lines: readonly LyricLine[]; splitChar: string; progress: SyncProgress } | null = null;

// Store selectors call this on every update, so an unchanged lines array returns the last count.
function exportProgress(lines: readonly LyricLine[], splitChar: string): SyncProgress {
  if (lastProgress?.lines === lines && lastProgress.splitChar === splitChar) return lastProgress.progress;
  const progress = countExported(lines, splitChar);
  lastProgress = { lines, splitChar, progress };
  return progress;
}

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

// -- Exports ------------------------------------------------------------------

export { exportedBounds, exportProgress, isExportedLine };
