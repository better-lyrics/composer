import { isRefused } from "@braccato/insync/commands/outcome";
import type { StateCreator } from "zustand";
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

  undo: () => writingLyrics(get, "undo", () => set(undoState)),

  redo: () => writingLyrics(get, "redo", () => set(redoState)),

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
