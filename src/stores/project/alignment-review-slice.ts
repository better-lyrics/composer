import type { LyricLine } from "@braccato/insync/line";
import type { StateCreator } from "zustand";
import { type AlignedRuns, type LineRuns, type RunResult, withAlignedRuns } from "@/domain/alignment/aligned-runs";
import { type AlignedTimings, timingFingerprint } from "@/domain/alignment/fingerprint";
import { commitReviewFlags, commitTimingReviews, recordTimingStep } from "@/stores/project/history-helpers";
import type { ProjectStore } from "@/stores/project/types";

// -- Types --------------------------------------------------------------------

interface AlignmentReviewState {
  alignedTimings: AlignedTimings;
  /** Every distinct aligner stamp (`alignerStamp`) that timed lines of this project, in order of first use. */
  alignedWith: string[];
  /** What the run behind each line's fingerprint was given, per track, for lines timed since runs were kept. */
  alignedRuns: AlignedRuns;
  /** The timing fingerprint each line had after an agent last changed it over MCP. */
  agentTimings: AlignedTimings;
  /** Every agent (model, version, harness) that timed lines of this project, in order of first use. */
  agentModels: string[];
  /** Lines an agent asked a person to check, with its note, until a person dismisses them. */
  reviewFlags: Record<string, string>;
  /** Fingerprints explicitly checked by an eligible agent, independent of timing authorship. */
  timingReviews: AlignedTimings;
}

interface AlignmentReviewActions {
  recordAlignedTimings: (
    lineIds: readonly string[],
    aligner: string | null,
    ran: ReadonlyMap<string, LineRuns<RunResult>>,
  ) => void;
  recordAgentTimings: (lineIds: readonly string[], agent: string) => void;
  /** Flags each line with its note; an empty note removes the flag. */
  setReviewFlags: (flags: ReadonlyArray<{ lineId: string; note: string }>) => void;
  markLinesReviewed: (reviews: AlignedTimings) => void;
  restoreAlignmentReview: (review: AlignmentReviewState) => void;
}

// -- Initial State ------------------------------------------------------------

function createAlignmentReviewInitialState(): AlignmentReviewState {
  return {
    alignedTimings: {},
    alignedWith: [],
    alignedRuns: {},
    agentTimings: {},
    agentModels: [],
    reviewFlags: {},
    timingReviews: {},
  };
}

function withFingerprints(previous: AlignedTimings, lines: readonly LyricLine[], ids: readonly string[]) {
  const timings = { ...previous };
  const wanted = new Set(ids);
  for (const line of lines) {
    if (wanted.has(line.id)) timings[line.id] = timingFingerprint(line);
  }
  return timings;
}

// -- Slice --------------------------------------------------------------------

const createAlignmentReviewSlice: StateCreator<ProjectStore, [], [], AlignmentReviewState & AlignmentReviewActions> = (
  set,
) => ({
  ...createAlignmentReviewInitialState(),

  recordAlignedTimings: (lineIds, aligner, ran) =>
    set((state) => {
      const alignedTimings = withFingerprints(state.alignedTimings, state.lines, lineIds);
      const known = aligner === null || state.alignedWith.includes(aligner);
      const alignedWith = known ? state.alignedWith : [...state.alignedWith, aligner];
      const stamp = aligner === null ? null : alignedWith.indexOf(aligner);
      const alignedRuns = withAlignedRuns(state.alignedRuns, lineIds, ran, stamp);
      return recordTimingStep(state, { alignedTimings, alignedRuns, alignedWith }, lineIds);
    }),

  recordAgentTimings: (lineIds, agent) =>
    set((state) => {
      const agentTimings = withFingerprints(state.agentTimings, state.lines, lineIds);
      const agentModels = state.agentModels.includes(agent) ? state.agentModels : [...state.agentModels, agent];
      return recordTimingStep(state, { agentTimings, agentModels }, lineIds);
    }),

  setReviewFlags: (flags) =>
    set((state) => {
      const reviewFlags = { ...state.reviewFlags };
      for (const { lineId, note } of flags) {
        if (note) reviewFlags[lineId] = note;
        else delete reviewFlags[lineId];
      }
      return commitReviewFlags(state, reviewFlags);
    }),

  markLinesReviewed: (reviews) => set((state) => commitTimingReviews(state, reviews)),

  restoreAlignmentReview: (review) => set(review),
});

// -- Exports ------------------------------------------------------------------

export type { AlignmentReviewActions, AlignmentReviewState };
export { createAlignmentReviewInitialState, createAlignmentReviewSlice };
