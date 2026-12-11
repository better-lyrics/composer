import type { LyricLine } from "@braccato/insync/line";
import { exportedBounds, isExportedLine } from "@braccato/insync/line-export";
import type { AlignmentCounts } from "@/domain/alignment/build-tag";
import { type AlignedTimings, timingFingerprint } from "@/domain/alignment/fingerprint";
import { coversSpan, mergeRanges, type PlayedRange } from "@/domain/alignment/played-ranges";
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
  /**
   * One letter per exported line, in order: h timed by hand, f auto-aligned then changed, u untouched, p untouched and
   * played, a last timed by an agent (`agentTimings`).
   */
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

/** Who gave a line its current timing. An agent's timing counts as unreviewed, like Auto-align's. */
type TimingSource = "agent" | "auto-aligned" | "auto-aligned-then-edited" | "by-hand";

function timingSource(line: LyricLine, alignedTimings: AlignedTimings, agentTimings: AlignedTimings): TimingSource {
  if (isUntouched(line, agentTimings)) return "agent";
  if (alignedTimings[line.id] === undefined) return "by-hand";
  return isUntouched(line, alignedTimings) ? "auto-aligned" : "auto-aligned-then-edited";
}

function isUnreviewed(source: TimingSource): boolean {
  return source === "agent" || source === "auto-aligned";
}

function alignmentReview(
  lines: readonly LyricLine[],
  alignedTimings: AlignedTimings,
  agentTimings: AlignedTimings = {},
): AlignmentReview {
  let timedCount = 0;
  let untouchedCount = 0;
  let firstUntouchedLineId: string | null = null;
  for (const line of lines) {
    if (!isExportedLine(line, getSplitCharacter())) continue;
    timedCount++;
    if (!isUnreviewed(timingSource(line, alignedTimings, agentTimings))) continue;
    untouchedCount++;
    firstUntouchedLineId ??= line.id;
  }
  return { tier: tierFor(untouchedCount, timedCount), untouchedCount, timedCount, firstUntouchedLineId };
}

function alignmentBreakdown(
  lines: readonly LyricLine[],
  alignedTimings: AlignedTimings,
  played: readonly PlayedRange[],
  agentTimings: AlignedTimings = {},
): AlignmentBreakdown {
  const counts: AlignmentCounts = { untouched: 0, played: 0, fixed: 0, handSynced: 0 };
  const untouchedIds = new Set<string>();
  const states: string[] = [];
  const playedRuns = mergeRanges(played);
  for (const line of lines) {
    const bounds = exportedBounds(line, getSplitCharacter());
    if (!bounds) continue;
    const source = timingSource(line, alignedTimings, agentTimings);
    if (source === "by-hand") {
      counts.handSynced++;
      states.push("h");
    } else if (source === "auto-aligned-then-edited") {
      counts.fixed++;
      states.push("f");
    } else if (source === "agent") {
      // Counted with untouched lines so the build tag's counts keep meaning "not reviewed by a person".
      counts.untouched++;
      untouchedIds.add(line.id);
      states.push("a");
    } else {
      counts.untouched++;
      untouchedIds.add(line.id);
      const wasPlayed = coversSpan(playedRuns, bounds.begin, bounds.end);
      if (wasPlayed) counts.played++;
      states.push(wasPlayed ? "p" : "u");
    }
  }
  return { counts, untouchedIds, lineStates: states.join("") };
}

// -- Exports ------------------------------------------------------------------

export type { AlignmentReview };
export { alignmentBreakdown, alignmentReview, timingSource };
