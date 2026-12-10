import { type AlignedRuns, type LineRuns, type RunResult, withAlignedRuns } from "@/domain/alignment/aligned-runs";
import { type AlignedTimings, timingFingerprint } from "@/domain/alignment/fingerprint";
import type { ProjectStore } from "@/stores/project/types";
import type { StateCreator } from "zustand";

// -- Types --------------------------------------------------------------------

interface AlignmentReviewState {
  alignedTimings: AlignedTimings;
  /** Every distinct aligner stamp (`alignerStamp`) that timed lines of this project, in order of first use. */
  alignedWith: string[];
  /** What the run behind each line's fingerprint was given, per track, for lines timed since runs were kept. */
  alignedRuns: AlignedRuns;
  alignmentNoticeDismissed: boolean;
}

interface AlignmentReviewActions {
  recordAlignedTimings: (
    lineIds: readonly string[],
    aligner: string | null,
    ran: ReadonlyMap<string, LineRuns<RunResult>>,
  ) => void;
  restoreAlignmentReview: (review: Omit<AlignmentReviewState, "alignmentNoticeDismissed">, dismissed: boolean) => void;
  dismissAlignmentNotice: () => void;
}

// -- Initial State ------------------------------------------------------------

function createAlignmentReviewInitialState(): AlignmentReviewState {
  return { alignedTimings: {}, alignedWith: [], alignedRuns: {}, alignmentNoticeDismissed: false };
}

// -- Slice --------------------------------------------------------------------

const createAlignmentReviewSlice: StateCreator<ProjectStore, [], [], AlignmentReviewState & AlignmentReviewActions> = (
  set,
) => ({
  ...createAlignmentReviewInitialState(),

  recordAlignedTimings: (lineIds, aligner, ran) =>
    set((state) => {
      const linesById = new Map(state.lines.map((line) => [line.id, line]));
      const alignedTimings: AlignedTimings = { ...state.alignedTimings };
      for (const id of lineIds) {
        const line = linesById.get(id);
        if (line) alignedTimings[id] = timingFingerprint(line);
      }
      const known = aligner === null || state.alignedWith.includes(aligner);
      const alignedWith = known ? state.alignedWith : [...state.alignedWith, aligner];
      const stamp = aligner === null ? null : alignedWith.indexOf(aligner);
      const alignedRuns = withAlignedRuns(state.alignedRuns, lineIds, ran, stamp);
      return { alignedTimings, alignedWith, alignedRuns, alignmentNoticeDismissed: false, isDirty: true };
    }),

  restoreAlignmentReview: ({ alignedTimings, alignedWith, alignedRuns }, dismissed) =>
    set({ alignedTimings, alignedWith, alignedRuns, alignmentNoticeDismissed: dismissed }),

  dismissAlignmentNotice: () => set({ alignmentNoticeDismissed: true, isDirty: true }),
});

// -- Exports ------------------------------------------------------------------

export { createAlignmentReviewInitialState, createAlignmentReviewSlice };
export type { AlignmentReviewActions, AlignmentReviewState };
