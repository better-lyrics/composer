import { withDefaultAgentNames } from "@braccato/insync/agent-default-names";
import { applyEditedLyrics, replaceLyrics } from "@braccato/insync/commands/lyrics-replace";
import {
  changedMetadata,
  importedKeysAfterWrite,
  metadataAfterImport,
} from "@braccato/insync/project-imported-metadata";
import { normalizeLoadedMetadata } from "@braccato/insync/project-normalize-metadata";
import { isStructurallyEqual } from "@braccato/insync/structural-equal";
import type { StateCreator } from "zustand";
import { createAgentsInitialState } from "@/stores/project/agents-slice";
import { createAlignmentReviewInitialState } from "@/stores/project/alignment-review-slice";
import { createBeatGridInitialState } from "@/stores/project/beat-grid-slice";
import { commitCommand } from "@/stores/project/commit";
import { createDismissalsInitialState } from "@/stores/project/dismissals-slice";
import { createGroupsInitialState } from "@/stores/project/groups-slice";
import { createHistoryInitialState } from "@/stores/project/history-slice";
import { createLinesInitialState } from "@/stores/project/lines-slice";
import { writingLyrics } from "@/stores/project/lyric-change-listeners";
import { createSnapPointsInitialState } from "@/stores/project/snap-points-slice";
import type { MetadataActions, MetadataState, ProjectState, ProjectStore } from "@/stores/project/types";
import { createUiInitialState } from "@/stores/project/ui-slice";
import { createUnisonLinkInitialState } from "@/stores/project/unison-link-slice";

// -- Initial State ------------------------------------------------------------

function createMetadataInitialState(): MetadataState {
  return {
    projectSession: 0,
    metadata: {
      title: "",
      artists: [],
      album: "",
      duration: 0,
    },
    hasUnexportedImport: false,
    importedMetadataKeys: [],
    ttmlEditState: null,
  };
}

function createProjectInitialState(): ProjectState {
  return {
    ...createMetadataInitialState(),
    ...createAgentsInitialState(),
    ...createLinesInitialState(),
    ...createGroupsInitialState(),
    ...createUiInitialState(),
    ...createDismissalsInitialState(),
    ...createSnapPointsInitialState(),
    ...createBeatGridInitialState(),
    ...createAlignmentReviewInitialState(),
    ...createUnisonLinkInitialState(),
    ...createHistoryInitialState(),
  };
}

// -- Slice --------------------------------------------------------------------

const createMetadataSlice: StateCreator<ProjectStore, [], [], MetadataState & MetadataActions> = (set, get) => ({
  ...createMetadataInitialState(),

  setMetadata: (metadata) =>
    set((state) => ({
      metadata: { ...state.metadata, ...metadata },
      importedMetadataKeys: importedKeysAfterWrite(state.importedMetadataKeys, metadata),
      isDirty: true,
    })),

  startProjectSession: () => set((state) => ({ projectSession: state.projectSession + 1 })),

  reset: () =>
    writingLyrics(get, "restore", () =>
      set((state) => ({ ...createProjectInitialState(), projectSession: state.projectSession + 1 })),
    ),
  resetSongIdentity: (title) =>
    set((state) => ({
      metadata: normalizeLoadedMetadata({ title }),
      agents: withDefaultAgentNames(state.agents),
      hasUnexportedImport: false,
      importedMetadataKeys: [],
      isDirty: true,
      isDirtySinceHistory: true,
    })),

  restoreSongIdentity: (identity) => set({ ...identity, isDirty: true, isDirtySinceHistory: true }),

  replaceLyricsWithHistory: ({ lines, groups, agents, parts, passthrough, metadata }) =>
    writingLyrics(get, "command", () =>
      set((state) => {
        const { patch } = commitCommand(state, replaceLyrics(lines, groups, agents, { parts, passthrough }), "step");
        if (!patch) return state;
        const next = metadataAfterImport(state.metadata, state.importedMetadataKeys, metadata);
        const importsSongDetails = next.importedKeys.length > 0 || (agents?.length ?? 0) > 0;
        return {
          ...patch,
          metadata: next.metadata,
          importedMetadataKeys: next.importedKeys,
          hasUnexportedImport: importsSongDetails || state.hasUnexportedImport,
          ttmlEditState: null,
        };
      }),
    ),

  applyEditedLyricsWithHistory: (edited) =>
    writingLyrics(get, "command", () =>
      set((state) => {
        const { patch } = commitCommand(state, applyEditedLyrics(edited, state.metadata), "step");
        if (!patch) return state;
        const metadata = changedMetadata(state.metadata, edited.metadata);
        return {
          ...patch,
          metadata: { ...state.metadata, ...metadata },
          importedMetadataKeys: importedKeysAfterWrite(state.importedMetadataKeys, metadata),
        };
      }),
    ),

  markSongDetailsImported: () => set({ hasUnexportedImport: true, isDirty: true }),

  restoreImportedMetadataKeys: (keys) => set({ importedMetadataKeys: keys }),

  clearUnexportedImport: () =>
    set((state) => (state.hasUnexportedImport ? { hasUnexportedImport: false, isDirty: true } : state)),

  setTtmlEditState: (editState) =>
    set((state) => {
      const next = typeof editState === "function" ? editState(state.ttmlEditState) : editState;
      return isStructurallyEqual(next, state.ttmlEditState) ? state : { ttmlEditState: next, isDirty: true };
    }),
});

// -- Exports ------------------------------------------------------------------

export { createMetadataSlice, createProjectInitialState };
