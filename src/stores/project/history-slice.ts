import { isRefused } from "@braccato/insync/commands/outcome";
import type { StateCreator } from "zustand";
import { forgetPlayedLines } from "@/audio/playback-ranges";
import { fingerprintChanged } from "@/domain/alignment/fingerprint";
import { timingSource } from "@/domain/alignment/review-state";
import { notifyPlacementBlocked, notifySharedTimingCopied } from "@/lib/shared-timing-signals";
import { notifyTemplateSplit } from "@/lib/template-split-signals";
import { commitCommand } from "@/stores/project/commit";
import { canUndoFrom, commitPendingEdit, redoState, undoState } from "@/stores/project/history-helpers";
import type { HistoryActions, HistoryState } from "@/stores/project/history-types";
import { writingLyrics } from "@/stores/project/lyric-change-listeners";
import type { ProjectStore } from "@/stores/project/types";

// -- Initial State ------------------------------------------------------------

function createHistoryInitialState(): HistoryState {
  return {
    isDirty: false,
    history: [],
    historyIndex: -1,
    isDirtySinceHistory: false,
    pendingNote: null,
  };
}

// Invalidate playback before save subscribers capture the restored timings.
function restoreStep(state: ProjectStore, step: typeof undoState | typeof redoState) {
  const next = step(state);
  if (next.lines === state.lines) return next;
  const before = new Map(state.lines.map((line) => [line.id, line]));
  forgetPlayedLines(
    next.lines.filter((line) => {
      const previous = before.get(line.id);
      if (previous && !fingerprintChanged(previous, line)) return false;
      const source = timingSource(line, next.alignedTimings, next.agentTimings);
      return source === "agent" || source === "auto-aligned";
    }),
  );
  return next;
}

// -- Slice --------------------------------------------------------------------

const createHistorySlice: StateCreator<ProjectStore, [], [], HistoryState & HistoryActions> = (set, get) => ({
  ...createHistoryInitialState(),

  markDirty: () => set({ isDirty: true }),

  markClean: () => set({ isDirty: false }),

  commit: (command, mode = "step") => {
    const { patch, outcome, copiedGroupIds, splits } = commitCommand(get(), command, mode);
    if (patch) writingLyrics(get, "command", () => set(patch));
    if (copiedGroupIds.length) notifySharedTimingCopied(copiedGroupIds);
    if (splits.length) notifyTemplateSplit(splits.map((split) => split.instances));
    if (isRefused(outcome) && outcome.refused.reason === "placement-out-of-range") notifyPlacementBlocked();
    return outcome;
  },

  undo: () => writingLyrics(get, "undo", () => set(restoreStep(get(), undoState))),

  redo: () => writingLyrics(get, "redo", () => set(restoreStep(get(), redoState))),

  beginLyricBurst: () => {
    const { lines, parts, passthrough, reviewFlags, isDirtySinceHistory } = get();
    return { lines, parts, passthrough, reviewFlags, wasPending: isDirtySinceHistory };
  },

  closeLyricBurst: (burst) => set((state) => commitPendingEdit(state, burst)),

  isCurrentStep: (entry) => {
    const { history, historyIndex, isDirtySinceHistory } = get();
    return history[historyIndex] === entry && !isDirtySinceHistory;
  },

  canUndo: () => canUndoFrom(get()),

  canRedo: () => get().historyIndex < get().history.length - 1,

  clearHistory: () => set({ history: [], historyIndex: -1, isDirtySinceHistory: false, pendingNote: null }),
});

// -- Exports ------------------------------------------------------------------

export { createHistoryInitialState, createHistorySlice };
