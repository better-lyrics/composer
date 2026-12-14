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
   * One letter per exported line, in order. Hand timing is h. Auto-align gives u (unplayed), p (played) or
   * f (retimed by a person). The corresponding states for agent timing are a, A and F.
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
    const hasAgentTiming = agentTimings[line.id] !== undefined;
    // Matching an older Auto-align result can itself be a person's correction to the agent's timing.
    if (source === "agent" || (source === "auto-aligned" && !hasAgentTiming)) {
      counts.untouched++;
      untouchedIds.add(line.id);
      const wasPlayed = heard(bounds.begin, bounds.end);
      if (wasPlayed) counts.played++;
      if (source === "agent") states.push(wasPlayed ? "A" : "a");
      else states.push(wasPlayed ? "p" : "u");
    } else if (hasAgentTiming || source === "auto-aligned-then-edited") {
      counts.fixed++;
      states.push(hasAgentTiming ? "F" : "f");
    } else {
      counts.handSynced++;
      states.push("h");
    }
  }
  return { counts, untouchedIds, lineStates: states.join("") };
}

// -- Exports ------------------------------------------------------------------

export type { AlignmentReview };
export { alignmentBreakdown, alignmentReview, timingSource };
