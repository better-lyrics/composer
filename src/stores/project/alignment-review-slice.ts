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
  /** The timing fingerprint each line had after an agent last changed it over MCP. */
  agentTimings: AlignedTimings;
  /** Every agent (model, version, harness) that timed lines of this project, in order of first use. */
  agentModels: string[];
  /** Lines an agent asked a person to check, with its note, until a person dismisses them. */
  reviewFlags: Record<string, string>;
  alignmentNoticeDismissed: boolean;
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
  restoreAlignmentReview: (review: Omit<AlignmentReviewState, "alignmentNoticeDismissed">, dismissed: boolean) => void;
  dismissAlignmentNotice: () => void;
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
    alignmentNoticeDismissed: false,
  };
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

  recordAgentTimings: (lineIds, agent) =>
    set((state) => {
      const linesById = new Map(state.lines.map((line) => [line.id, line]));
      const agentTimings: AlignedTimings = { ...state.agentTimings };
      for (const id of lineIds) {
        const line = linesById.get(id);
        if (line) agentTimings[id] = timingFingerprint(line);
      }
      const agentModels = state.agentModels.includes(agent) ? state.agentModels : [...state.agentModels, agent];
      return { agentTimings, agentModels, alignmentNoticeDismissed: false, isDirty: true };
    }),

  setReviewFlags: (flags) =>
    set((state) => {
      const reviewFlags = { ...state.reviewFlags };
      for (const { lineId, note } of flags) {
        if (note) reviewFlags[lineId] = note;
        else delete reviewFlags[lineId];
      }
      return { reviewFlags, isDirty: true };
    }),

  restoreAlignmentReview: (
    { alignedTimings, alignedWith, alignedRuns, agentTimings, agentModels, reviewFlags },
    dismissed,
  ) =>
    set({
      alignedTimings,
      alignedWith,
      alignedRuns,
      agentTimings,
      agentModels,
      reviewFlags,
      alignmentNoticeDismissed: dismissed,
    }),

  dismissAlignmentNotice: () => set({ alignmentNoticeDismissed: true, isDirty: true }),
});

// -- Exports ------------------------------------------------------------------

export { createAlignmentReviewInitialState, createAlignmentReviewSlice };
export type { AlignmentReviewActions, AlignmentReviewState };
