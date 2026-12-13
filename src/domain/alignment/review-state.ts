import type { LyricLine } from "@braccato/insync/line";
import { exportedBounds } from "@braccato/insync/line-export";
import type { AlignmentCounts } from "@/domain/alignment/build-tag";
import { type AlignedTimings, timingFingerprint } from "@/domain/alignment/fingerprint";
import { type PlayedRange, playbackCoverage } from "@/domain/alignment/played-ranges";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

interface ReviewData {
  alignedTimings: AlignedTimings;
  agentTimings?: AlignedTimings;
  timingReviews?: AlignedTimings;
  reviewFlags?: Record<string, string>;
}

interface AlignmentReview {
  timedCount: number;
  playedCount: number | null;
  needsEdit: boolean;
  flaggedCount: number;
  nextLineId: string | null;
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

// -- Functions ----------------------------------------------------------------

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

function alignmentReview(
  lines: readonly LyricLine[],
  { alignedTimings, agentTimings = {}, timingReviews = {}, reviewFlags = {} }: ReviewData,
  played: readonly PlayedRange[],
): AlignmentReview {
  const split = getSplitCharacter();
  const heard = playbackCoverage(played);
  let timedCount = 0;
  let playedCount = 0;
  let flaggedCount = 0;
  let edited = false;
  let automated = false;
  let unheard: string | null = null;
  let flagged: string | null = null;
  let unapproved: string | null = null;
  for (const line of lines) {
    const bounds = exportedBounds(line, split);
    if (!bounds) continue;
    timedCount++;
    if (heard(bounds.begin, bounds.end)) playedCount++;
    else unheard ??= line.id;
    if (reviewFlags[line.id]) {
      flaggedCount++;
      flagged ??= line.id;
    }
    const aligned = alignedTimings[line.id];
    const agent = agentTimings[line.id];
    if (aligned === undefined && agent === undefined) continue;
    automated = true;
    const current = timingFingerprint(line);
    if (current !== aligned && current !== agent) edited = true;
    else if (timingReviews[line.id] !== current) unapproved ??= line.id;
  }
  const needsEdit = !edited && unapproved !== null;
  return {
    timedCount,
    playedCount: automated ? playedCount : null,
    needsEdit,
    flaggedCount,
    nextLineId: (automated ? unheard : null) ?? flagged ?? (needsEdit ? unapproved : null),
  };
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
  const heard = playbackCoverage(played);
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
      const wasPlayed = heard(bounds.begin, bounds.end);
      if (wasPlayed) counts.played++;
      states.push(wasPlayed ? "p" : "u");
    }
  }
  return { counts, untouchedIds, lineStates: states.join("") };
}

// -- Exports ------------------------------------------------------------------

export type { AlignmentReview };
export { alignmentBreakdown, alignmentReview, timingSource };
