import type { DichroicVariant } from "@/audio/separation/dichroic/models";
import type { BackgroundSeparator } from "@braccato/insync/background-vocal-brackets";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { DEFAULT_MIN_WORD_DURATION } from "@braccato/insync/word-spaces";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { MusicBrainzLookup } from "@/domain/musicbrainz/lookup-mode";
import { DEFAULT_PITCH_LINE_MODE, type PitchLineMode } from "@/domain/pitch/pitch-line-mode";
import type { LibrarySort } from "@/domain/project/library-order";
import type { LaunchScreen, LibraryView } from "@/domain/project/library-preferences";
import { SPECTRUM_SETTING_DEFAULTS, type SpectrumSettings } from "@/domain/spectrum/settings";
import type { KeepYouTubeAudio } from "@/domain/storage/audio-retention";
import type { StorageLimit } from "@/domain/storage/storage-limit";
import { ALIGNMENT_SETTING_DEFAULTS, type AlignmentSettings } from "@/stores/settings-alignment";
import type { CobaltInstance, CobaltInstanceStatus } from "@/stores/settings-cobalt";
import { mergeLocalBridge, RUNS_LOCALLY } from "@/stores/settings-local-bridge";
import { migrateSettings, SETTINGS_PERSIST_VERSION } from "@/stores/settings-migration";
import { SCRUB_AUDIO_DEFAULTS, type ScrubAudioSettings } from "@/stores/settings-scrub";
import { SNAP_DEFAULTS, type SnapSettings } from "@/stores/settings-snap";
import { UNISON_SETTING_DEFAULTS, type UnisonSettings } from "@/stores/settings-unison";
import { DEFAULT_BRIDGE_URL } from "@/utils/composer-bridge-url";
import { PREVIEW_SIDEBAR_WIDTH } from "@/utils/preview-sidebar-width";

// -- Types --------------------------------------------------------------------

type GranularityDefault = "word" | "line";
type PreviewRenderer = "braccato" | "am-lyrics";
type VocalModelVariant = "fp16" | "fp32" | "roformer" | DichroicVariant;
type BooleanSettingKey = {
  [K in keyof SettingsState]: SettingsState[K] extends boolean ? K : never;
}[keyof SettingsState];

interface ExperimentFlags {
  youtubeBridge: boolean;
}

const DEFAULT_COBALT_INSTANCE_ID = "default";

interface SettingsState extends AlignmentSettings, ScrubAudioSettings, SnapSettings, SpectrumSettings, UnisonSettings {
  pitchLine: PitchLineMode;
  defaultPlaybackRate: number;
  rememberPlaybackRate: boolean;
  lastPlaybackRate: number;
  preservePitch: boolean;
  rememberVolume: boolean;
  lastVolume: number;
  showLevelMeters: boolean;

  defaultZoom: number;
  defaultRowHeight: number;
  followPlayhead: boolean;
  returnToCue: boolean;
  rollingEdit: boolean;
  previewSidebar: boolean;
  previewSidebarWidth: number;
  shareTimingInNewGroups: boolean;
  loopOpenGroup: boolean;
  stepTimingBackground: boolean;
  syllablesFollowRolling: boolean;
  timelineHorizontalScroll: boolean;

  nudgeAmount: number;
  defaultWordDuration: number;
  minWordDuration: number;
  redoPreroll: number;
  selectionLeadIn: number;
  syncCountIn: number;
  seekStep: number;
  fineSeekStep: number;
  defaultGranularity: GranularityDefault;

  autoSaveDelay: number;
  keepYouTubeAudio: KeepYouTubeAudio;
  musicBrainzLookup: MusicBrainzLookup;
  smartCleanup: boolean;
  storageLimit: StorageLimit;

  libraryView: LibraryView;
  librarySort: LibrarySort;
  launchScreen: LaunchScreen;

  showShortcutHints: boolean;
  showGuide: boolean;
  guideHints: boolean;
  showSyllableIndicators: boolean;
  splitCharacter: string;
  autoExtractBackgroundVocals: boolean;
  mergeStandaloneBackgroundLines: boolean;
  preserveBracketsOnExtraction: boolean;
  backgroundSeparator: BackgroundSeparator;

  confirmReplaceLyrics: boolean;
  confirmSyncReset: boolean;
  confirmClearProject: boolean;
  confirmResetSettings: boolean;
  confirmResetShortcuts: boolean;
  confirmGroupDissolution: boolean;
  confirmApplyToAllSyllableSplit: boolean;
  confirmConformToGroup: boolean;
  confirmClearImportedSongDetails: boolean;

  previewRenderer: PreviewRenderer;

  autoSeparateOnImport: boolean;
  vocalModelVariant: VocalModelVariant;

  cobaltInstances: CobaltInstance[];
  selectedCobaltInstanceId: string;
  cobaltInstanceStatus: Record<string, CobaltInstanceStatus>;

  experiments: ExperimentFlags;
  composerBridgeUrl: string;
  mcpAccess: boolean;
}

interface SettingsActions {
  set: <K extends keyof SettingsState>(key: K, value: SettingsState[K]) => void;
  toggle: (key: BooleanSettingKey) => void;
  resetToDefaults: () => void;
  addCobaltInstance: (instance: Omit<CobaltInstance, "id">) => void;
  updateCobaltInstance: (id: string, updates: Partial<Omit<CobaltInstance, "id">>) => void;
  removeCobaltInstance: (id: string) => void;
  selectCobaltInstance: (id: string) => void;
  recordCobaltInstanceResult: (id: string, status: "success" | "error", errorMessage?: string) => void;
}

// -- Defaults -----------------------------------------------------------------

const DEFAULTS: SettingsState = {
  ...SPECTRUM_SETTING_DEFAULTS,
  pitchLine: DEFAULT_PITCH_LINE_MODE,
  ...SNAP_DEFAULTS,
  ...UNISON_SETTING_DEFAULTS,
  defaultPlaybackRate: 0.75,
  rememberPlaybackRate: true,
  lastPlaybackRate: 0.75,
  preservePitch: true,
  rememberVolume: true,
  lastVolume: 1,
  ...SCRUB_AUDIO_DEFAULTS,
  showLevelMeters: true,

  defaultZoom: 100,
  defaultRowHeight: 44,
  followPlayhead: true,
  returnToCue: false,
  rollingEdit: false,
  previewSidebar: false,
  previewSidebarWidth: PREVIEW_SIDEBAR_WIDTH.default,
  shareTimingInNewGroups: true,
  loopOpenGroup: false,
  stepTimingBackground: false,
  syllablesFollowRolling: false,
  timelineHorizontalScroll: false,

  nudgeAmount: 0.05,
  defaultWordDuration: 0.3,
  minWordDuration: DEFAULT_MIN_WORD_DURATION,
  redoPreroll: 1.5,
  selectionLeadIn: 0.3,
  syncCountIn: 3,
  seekStep: 0.5,
  fineSeekStep: 0.05,
  defaultGranularity: "word",

  autoSaveDelay: 2000,
  keepYouTubeAudio: "auto",
  musicBrainzLookup: "auto",
  smartCleanup: true,
  storageLimit: "2gb",

  libraryView: "list",
  librarySort: "edited",
  launchScreen: "projects",

  showShortcutHints: true,
  showGuide: true,
  guideHints: true,
  showSyllableIndicators: true,
  splitCharacter: DEFAULT_SPLIT_CHARACTER,
  autoExtractBackgroundVocals: true,
  mergeStandaloneBackgroundLines: true,
  preserveBracketsOnExtraction: true,
  backgroundSeparator: "comma",

  confirmReplaceLyrics: true,
  confirmSyncReset: true,
  confirmClearProject: true,
  confirmResetSettings: true,
  confirmResetShortcuts: true,
  confirmGroupDissolution: true,
  confirmApplyToAllSyllableSplit: true,
  confirmConformToGroup: true,
  confirmClearImportedSongDetails: true,

  previewRenderer: "braccato",

  autoSeparateOnImport: false,
  vocalModelVariant: "dichroic-4x",
  ...ALIGNMENT_SETTING_DEFAULTS,

  cobaltInstances: [],
  selectedCobaltInstanceId: DEFAULT_COBALT_INSTANCE_ID,
  cobaltInstanceStatus: {},

  experiments: { youtubeBridge: RUNS_LOCALLY },
  composerBridgeUrl: DEFAULT_BRIDGE_URL,
  mcpAccess: false,
};

const BUILTIN_COBALT_INSTANCE: CobaltInstance = {
  id: DEFAULT_COBALT_INSTANCE_ID,
  label: "Composer",
  url: "https://cobalt.boidu.dev",
};

// -- Store --------------------------------------------------------------------

const useSettingsStore = create<SettingsState & SettingsActions>()(
  persist(
    (set) => ({
      ...DEFAULTS,

      set: (key, value) => set({ [key]: value }),
      toggle: (key) => set((state) => ({ [key]: !state[key] })),
      resetToDefaults: () =>
        set((state) => ({
          ...DEFAULTS,
          confirmReplaceLyrics: state.confirmReplaceLyrics,
          confirmSyncReset: state.confirmSyncReset,
          confirmClearProject: state.confirmClearProject,
          confirmResetSettings: state.confirmResetSettings,
          confirmResetShortcuts: state.confirmResetShortcuts,
          confirmGroupDissolution: state.confirmGroupDissolution,
          confirmApplyToAllSyllableSplit: state.confirmApplyToAllSyllableSplit,
          confirmConformToGroup: state.confirmConformToGroup,
          confirmClearImportedSongDetails: state.confirmClearImportedSongDetails,
          cobaltInstances: state.cobaltInstances,
          selectedCobaltInstanceId: state.selectedCobaltInstanceId,
          cobaltInstanceStatus: state.cobaltInstanceStatus,
          experiments: state.experiments,
          composerBridgeUrl: state.composerBridgeUrl,
        })),
      addCobaltInstance: (instance) =>
        set((state) => {
          const id = crypto.randomUUID();
          return { cobaltInstances: [...state.cobaltInstances, { ...instance, id }] };
        }),
      updateCobaltInstance: (id, updates) =>
        set((state) => ({
          cobaltInstances: state.cobaltInstances.map((i) => (i.id === id ? { ...i, ...updates } : i)),
        })),
      removeCobaltInstance: (id) =>
        set((state) => {
          const { [id]: _removedStatus, ...nextStatus } = state.cobaltInstanceStatus;
          return {
            cobaltInstances: state.cobaltInstances.filter((i) => i.id !== id),
            selectedCobaltInstanceId:
              state.selectedCobaltInstanceId === id ? DEFAULT_COBALT_INSTANCE_ID : state.selectedCobaltInstanceId,
            cobaltInstanceStatus: nextStatus,
          };
        }),
      selectCobaltInstance: (id) => set({ selectedCobaltInstanceId: id }),
      recordCobaltInstanceResult: (id, status, errorMessage) =>
        set((state) => ({
          cobaltInstanceStatus: {
            ...state.cobaltInstanceStatus,
            [id]: { status, errorMessage, at: Date.now() },
          },
        })),
    }),
    { name: "composer-settings", version: SETTINGS_PERSIST_VERSION, migrate: migrateSettings, merge: mergeLocalBridge },
  ),
);

function getActiveCobaltInstance(): CobaltInstance {
  const state = useSettingsStore.getState();
  if (state.selectedCobaltInstanceId === DEFAULT_COBALT_INSTANCE_ID) return BUILTIN_COBALT_INSTANCE;
  return state.cobaltInstances.find((i) => i.id === state.selectedCobaltInstanceId) ?? BUILTIN_COBALT_INSTANCE;
}

function isUsingDefaultCobaltInstance(): boolean {
  const state = useSettingsStore.getState();
  if (state.selectedCobaltInstanceId === DEFAULT_COBALT_INSTANCE_ID) return true;
  return !state.cobaltInstances.some((i) => i.id === state.selectedCobaltInstanceId);
}

// -- Exports ------------------------------------------------------------------

export type { BooleanSettingKey, CobaltInstanceStatus, SettingsState, VocalModelVariant };
export {
  BUILTIN_COBALT_INSTANCE,
  DEFAULT_COBALT_INSTANCE_ID,
  DEFAULTS,
  getActiveCobaltInstance,
  isUsingDefaultCobaltInstance,
  useSettingsStore,
};
