import type { AlignmentCounts } from "@/domain/alignment/build-tag";
import { type AlignedTimings, timingFingerprint } from "@/domain/alignment/fingerprint";
import { coversSpan, mergeRanges, type PlayedRange } from "@/domain/alignment/played-ranges";
import { effectiveBounds } from "insync/line-bounds";
import type { LyricLine } from "insync/line";
import { isLineTimed } from "insync/line-sync-progress";
import { isExportedLine } from "insync/ttml/line-keys";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

type AlignmentReviewTier = "untouched" | "mostly-untouched" | "reviewed";

interface AlignmentReview {
  tier: AlignmentReviewTier;
  untouchedCount: number;
  timedCount: number;
  firstUntouchedLineId: string | null;
}

interface AlignmentBreakdown {
  counts: AlignmentCounts;
  untouchedIds: Set<string>;
  /** One letter per exported line, in order: h timed by hand, f auto-aligned then changed, u untouched, p untouched and played. */
  lineStates: string;
}

// -- Constants ----------------------------------------------------------------

const MOSTLY_UNTOUCHED_SHARE = 0.75;

// -- Functions ----------------------------------------------------------------

function tierFor(untouchedCount: number, timedCount: number): AlignmentReviewTier {
  if (untouchedCount === 0) return "reviewed";
  if (untouchedCount === timedCount) return "untouched";
  return untouchedCount / timedCount >= MOSTLY_UNTOUCHED_SHARE ? "mostly-untouched" : "reviewed";
}

function isUntouched(line: LyricLine, alignedTimings: AlignedTimings): boolean {
  const aligned = alignedTimings[line.id];
  return aligned !== undefined && aligned === timingFingerprint(line);
}

function alignmentReview(lines: readonly LyricLine[], alignedTimings: AlignedTimings): AlignmentReview {
  let timedCount = 0;
  let untouchedCount = 0;
  let firstUntouchedLineId: string | null = null;
  for (const line of lines) {
    if (!isLineTimed(line, getSplitCharacter())) continue;
    timedCount++;
    if (!isUntouched(line, alignedTimings)) continue;
    untouchedCount++;
    firstUntouchedLineId ??= line.id;
  }
  return { tier: tierFor(untouchedCount, timedCount), untouchedCount, timedCount, firstUntouchedLineId };
}

function alignmentBreakdown(
  lines: readonly LyricLine[],
  alignedTimings: AlignedTimings,
  played: readonly PlayedRange[],
): AlignmentBreakdown {
  const counts: AlignmentCounts = { untouched: 0, played: 0, fixed: 0, handSynced: 0 };
  const untouchedIds = new Set<string>();
  const states: string[] = [];
  const playedRuns = mergeRanges(played);
  for (const line of lines) {
    if (!isExportedLine(line, getSplitCharacter())) continue;
    if (alignedTimings[line.id] === undefined) {
      counts.handSynced++;
      states.push("h");
    } else if (!isUntouched(line, alignedTimings)) {
      counts.fixed++;
      states.push("f");
    } else {
      counts.untouched++;
      untouchedIds.add(line.id);
      const bounds = effectiveBounds(line);
      const wasPlayed = bounds !== null && coversSpan(playedRuns, bounds.begin, bounds.end);
      if (wasPlayed) counts.played++;
      states.push(wasPlayed ? "p" : "u");
    }
  }
  return { counts, untouchedIds, lineStates: states.join("") };
}

// -- Exports ------------------------------------------------------------------

export type { AlignmentReview };
export { alignmentBreakdown, alignmentReview };
