import { type AlignedTimings, timingFingerprint } from "@/domain/alignment/fingerprint";
import type { ProjectStore } from "@/stores/project/types";
import type { StateCreator } from "zustand";

// -- Types --------------------------------------------------------------------

interface AlignmentReviewState {
  alignedTimings: AlignedTimings;
  /** Every distinct aligner stamp (`alignerStamp`) that timed lines of this project, in order of first use. */
  alignedWith: string[];
  alignmentNoticeDismissed: boolean;
}

interface AlignmentReviewActions {
  recordAlignedTimings: (lineIds: readonly string[], aligner: string | null) => void;
  restoreAlignmentReview: (alignedTimings: AlignedTimings, dismissed: boolean, alignedWith: string[]) => void;
  dismissAlignmentNotice: () => void;
}

// -- Initial State ------------------------------------------------------------

function createAlignmentReviewInitialState(): AlignmentReviewState {
  return { alignedTimings: {}, alignedWith: [], alignmentNoticeDismissed: false };
}

// -- Slice --------------------------------------------------------------------

const createAlignmentReviewSlice: StateCreator<ProjectStore, [], [], AlignmentReviewState & AlignmentReviewActions> = (
  set,
) => ({
  ...createAlignmentReviewInitialState(),

  recordAlignedTimings: (lineIds, aligner) =>
    set((state) => {
      const linesById = new Map(state.lines.map((line) => [line.id, line]));
      const alignedTimings: AlignedTimings = { ...state.alignedTimings };
      for (const id of lineIds) {
        const line = linesById.get(id);
        if (line) alignedTimings[id] = timingFingerprint(line);
      }
      const known = aligner === null || state.alignedWith.includes(aligner);
      const alignedWith = known ? state.alignedWith : [...state.alignedWith, aligner];
      return { alignedTimings, alignedWith, alignmentNoticeDismissed: false, isDirty: true };
    }),

  restoreAlignmentReview: (alignedTimings, dismissed, alignedWith) =>
    set({ alignedTimings, alignedWith, alignmentNoticeDismissed: dismissed }),

  dismissAlignmentNotice: () => set({ alignmentNoticeDismissed: true, isDirty: true }),
});

// -- Exports ------------------------------------------------------------------

export { createAlignmentReviewInitialState, createAlignmentReviewSlice };
export type { AlignmentReviewActions, AlignmentReviewState };
