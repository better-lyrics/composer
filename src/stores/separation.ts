import { hashFile } from "@/audio/separation/audio-codec";
import { hasCachedModel } from "@/audio/separation/model-cache";
import { isModelHostingConfigured, vocalModelFiles } from "@/audio/separation/model-registry";
import { cancelSeparationWorker, disposeSeparationWorker } from "@/audio/separation/shared-separation-worker";
import { isProjectStemJobKey } from "@/audio/separation/stem-job-liveness";
import {
  beginLoadingStemJob,
  endLoadingStemJob,
  isStemJobLoading,
  stemCacheHash,
  stemJobKey,
  stemLookupOrder,
} from "@/audio/separation/stem-store";
import type { SeparationError, SeparationStatus, Stem, UnloadingModel } from "@/audio/separation/types";
import { STEM_SLOTS, type StemOrigin, type StemSlot } from "@/domain/stems/stem-slot";
import { openProjectIdSnapshot } from "@/lib/open-project-session";
import { playableFile, useAudioStore } from "@/stores/audio";
import { runSeparation } from "@/stores/separation-run";
import { type VocalModelVariant, useSettingsStore } from "@/stores/settings";
import { type ImportedStemDetails, resolveStems, songKeyFor } from "@/stores/stem-sources";
import { nextStemUrls, releaseStemUrls } from "@/stores/stem-urls";
import { type StemImportState, commitStemImport, prepareStemImport, removeProjectStem } from "@/stores/stem-import";
import { create } from "zustand";

interface SeparationState extends StemImportState {
  status: SeparationStatus;
  progress: { loaded: number; total: number };
  unloadingModel: UnloadingModel | null;
  error: SeparationError | null;
  currentStem: Stem;
  otherStem: Exclude<Stem, "original">;
  availableStems: Stem[];
  modelCached: boolean;
  jobKey: string | null;
  stemUrls: Partial<Record<Stem, string>>;
  stemOrigins: Partial<Record<StemSlot, StemOrigin>>;
  stemDetails: Partial<Record<StemSlot, ImportedStemDetails>>;
  hostingConfigured: boolean;
  /** The song's stems came from a model other than the selected one, such as HTDemucs while the RoFormer is picked. */
  /** The model that made the song's separated stems, when it isn't the picked one. */
  stemsModel: VocalModelVariant | null;
}

interface SeparationActions {
  refreshModelCacheStatus: () => Promise<void>;
  refreshForCurrentSource: () => Promise<void>;
  separate: () => Promise<void>;
  importStem: (slot: StemSlot, file: File) => Promise<boolean>;
  acceptPendingImport: () => Promise<boolean>;
  cancelPendingImport: () => void;
  removeImportedStem: (slot: StemSlot) => Promise<void>;
  selectStem: (stem: Stem) => void;
  restoreCurrentStem: (stem: Stem) => void;
  cancel: () => void;
  retry: () => Promise<void>;
  dismissError: () => void;
  reset: () => void;
}

let isCancelling = false;
let separationRun = 0;
let separatingFile: File | null = null;
let stemsFile: File | null = null;
let refreshRun = 0;

function endSeparationRun(): void {
  separationRun += 1;
}

function beginSeparationRun(): () => boolean {
  endSeparationRun();
  const run = separationRun;
  return () => run === separationRun;
}

function beginRefreshRun(): () => boolean {
  refreshRun += 1;
  const run = refreshRun;
  return () => run === refreshRun;
}

// A refresh for another song ends the running separation; a refresh for the same song keeps it.
function endSeparationOfOtherSong(file: File | null): void {
  if (separatingFile === file) return;
  endSeparationRun();
  separatingFile = null;
}

const LOG_PREFIX = "[Separation]";
const NO_STEMS = {
  availableStems: ["original"] as Stem[],
  stemUrls: {},
  stemOrigins: {},
  stemDetails: {},
  stemsModel: null,
};

const useSeparationStore = create<SeparationState & SeparationActions>((set, get) => ({
  status: "idle",
  progress: { loaded: 0, total: 0 },
  unloadingModel: null,
  error: null,
  currentStem: "original",
  otherStem: "vocals",
  availableStems: ["original"],
  modelCached: false,
  jobKey: null,
  stemUrls: {},
  stemOrigins: {},
  stemDetails: {},
  pendingImport: null,
  importError: null,
  hostingConfigured: isModelHostingConfigured(),
  stemsModel: null,

  refreshModelCacheStatus: async () => {
    const files = vocalModelFiles(useSettingsStore.getState().vocalModelVariant);
    if (!files) {
      set({ modelCached: false, hostingConfigured: false });
      return;
    }
    const cached = await Promise.all(files.map(hasCachedModel));
    set({ modelCached: cached.every(Boolean), hostingConfigured: true });
  },

  refreshForCurrentSource: async () => {
    const isCurrentRun = beginRefreshRun();
    const source = useAudioStore.getState().source;
    const projectId = openProjectIdSnapshot();
    const file = playableFile(source);
    endSeparationOfOtherSong(file);
    if (file !== stemsFile) {
      releaseStemUrls(get().stemUrls);
      set({ ...NO_STEMS, jobKey: null });
      stemsFile = file;
    }
    if (!file) {
      set({ currentStem: "original", status: "idle" });
      return;
    }
    const variant = useSettingsStore.getState().vocalModelVariant;
    try {
      const audioHash = await hashFile(file);
      const cacheHash = await stemCacheHash(file, audioHash);
      // Another model's stems can be the ones read, so every job the lookup may read is kept from cleanup meanwhile.
      const readableJobKeys = stemLookupOrder(variant).map((model) => stemJobKey(cacheHash, model));
      for (const key of readableJobKeys) beginLoadingStemJob(key);
      try {
        const resolved = await resolveStems(projectId, songKeyFor(source, audioHash), cacheHash, variant);
        if (!isCurrentRun()) return;
        const stemUrls = nextStemUrls(get().stemUrls, resolved.slots);
        const slots = STEM_SLOTS.filter((slot) => resolved.slots[slot]);
        const availableStems: Stem[] = ["original", ...slots];
        const { currentStem, status } = get();
        const busy = separatingFile !== null && (status === "downloading" || status === "processing");
        set({
          jobKey: resolved.jobKey,
          stemsModel:
            slots.length > 0 && !isProjectStemJobKey(resolved.jobKey) && resolved.model !== variant
              ? (resolved.model ?? null)
              : null,
          availableStems,
          stemUrls,
          stemOrigins: Object.fromEntries(slots.map((slot) => [slot, resolved.slots[slot]?.origin])),
          stemDetails: Object.fromEntries(slots.map((slot) => [slot, resolved.slots[slot]?.details])),
          currentStem: availableStems.includes(currentStem) ? currentStem : "original",
          ...(busy || status === "error" ? {} : { status: slots.length > 0 ? "ready" : "idle" }),
        });
      } finally {
        for (const key of readableJobKeys) endLoadingStemJob(key);
      }
    } catch (error) {
      console.error(LOG_PREFIX, "could not load the stems for this song", error);
    }
  },

  separate: async () => {
    if (!get().hostingConfigured) {
      set({
        status: "error",
        error: { code: "no-base-url", message: "Vocal model URL is not configured." },
      });
      return;
    }
    const source = useAudioStore.getState().source;
    const projectId = openProjectIdSnapshot();
    const file = playableFile(source);
    if (!file || (STEM_SLOTS.every((slot) => get().stemUrls[slot]) && !get().stemsModel)) return;

    isCancelling = false;
    const isCurrentRun = beginSeparationRun();
    separatingFile = file;
    try {
      const selected = useSettingsStore.getState().vocalModelVariant;
      const run = { selected, file, source, projectId, set, get, isCurrentRun, isCancelling: () => isCancelling };
      // A failed run is refreshed too: an upgrade that failed leaves the song's stems, and their job key comes back.
      if (!(await runSeparation(run)) && !isCurrentRun()) return;
      if (isCurrentRun()) separatingFile = null;
      if (useAudioStore.getState().source === source) await get().refreshForCurrentSource();
    } finally {
      if (isCurrentRun()) separatingFile = null;
    }
  },

  importStem: async (slot, file) => {
    const ready = await prepareStemImport(slot, file, set);
    if (!ready || !(await commitStemImport(slot, file, ready, set))) return false;
    await get().refreshForCurrentSource();
    return true;
  },

  acceptPendingImport: async () => {
    const pending = get().pendingImport;
    if (!pending) return false;
    set({ pendingImport: null });
    if (!(await commitStemImport(pending.slot, pending.file, pending, set))) return false;
    await get().refreshForCurrentSource();
    return true;
  },

  cancelPendingImport: () => set({ pendingImport: null }),

  removeImportedStem: async (slot) => {
    await removeProjectStem(slot, set);
    await get().refreshForCurrentSource();
  },

  selectStem: (stem) => {
    const available = get().availableStems;
    if (!available.includes(stem)) return;
    set(stem === "original" ? { currentStem: stem } : { currentStem: stem, otherStem: stem });
  },

  // Called once at boot by usePersistence to seed currentStem from the saved
  // project, before useAutoSeparate's source subscription runs
  // refreshForCurrentSource. Unlike selectStem this intentionally bypasses the
  // availableStems guard, because at restore time the available list hasn't
  // been populated yet. refreshForCurrentSource handles eviction by overwriting
  // back to "original" when the cached stems are gone.
  restoreCurrentStem: (stem) => {
    set(stem === "original" ? { currentStem: stem } : { currentStem: stem, otherStem: stem });
  },

  cancel: () => {
    isCancelling = true;
    endSeparationRun();
    separatingFile = null;
    cancelSeparationWorker();
    set({ status: "idle", progress: { loaded: 0, total: 0 } });
  },

  dismissError: () => set({ error: null, status: get().availableStems.length > 1 ? "ready" : "idle" }),

  retry: async () => {
    set({ error: null });
    await get().separate();
  },

  reset: () => {
    endSeparationRun();
    separatingFile = null;
    stemsFile = null;
    refreshRun += 1;
    releaseStemUrls(get().stemUrls);
    disposeSeparationWorker();
    set({
      status: "idle",
      progress: { loaded: 0, total: 0 },
      error: null,
      ...NO_STEMS,
      currentStem: "original",
      otherStem: "vocals",
      jobKey: null,
      pendingImport: null,
      importError: null,
    });
  },
}));

function toggledStem(): Stem {
  const { currentStem, otherStem } = useSeparationStore.getState();
  return currentStem === "original" ? otherStem : "original";
}

function isStemJobInUse(jobKey: string): boolean {
  return jobKey === useSeparationStore.getState().jobKey || isStemJobLoading(jobKey);
}

export { useSeparationStore, isStemJobInUse, toggledStem };
