import type { PlaybackMedia } from "@/audio/playback-media";
import { holdFrames, wake } from "@/lib/frame-loop";
import { useAlignmentStore } from "@/stores/alignment";
import { useAudioStore } from "@/stores/audio";
import { useAuthStore } from "@/stores/auth";
import { useBeatDetectionStore } from "@/stores/beat-detection";
import { useChoiceStore } from "@/stores/choice-store";
import { useConfirmStore } from "@/stores/confirm-store";
import { useEscapeLayerStackStore } from "@/stores/escape-layer-stack";
import { useGuideStore } from "@/stores/guide";
import { useImportModalStore } from "@/stores/import-modal-store";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { useSettingsStore } from "@/stores/settings";
import { useShortcutBindingsStore } from "@/stores/shortcut-bindings";
import { useSyncCountInStore } from "@/stores/sync-count-in";
import { useSyncEditModeStore } from "@/stores/sync-edit-mode";
import { useThemeStore } from "@/stores/theme";
import { useUIStore } from "@/stores/ui";
import { useTimelineStore } from "@/views/timeline/timeline-store";

// -- Interfaces ---------------------------------------------------------------

interface AudioFrameInputs {
  isPlaying: boolean;
  audioElement: PlaybackMedia | null;
}

// -- Constants ----------------------------------------------------------------

const PLAYING_HOLD_LABEL = "playing";

const AUDIO_WAKE_EVENTS = [
  "play",
  "playing",
  "pause",
  "seeking",
  "seeked",
  "ratechange",
  "durationchange",
  "loadedmetadata",
  "loadstart",
  "emptied",
] as const;

// -- Wiring -------------------------------------------------------------------

function wireFrameLoop(): () => void {
  let boundAudioElement: PlaybackMedia | null = null;
  let releasePlayingHold: (() => void) | null = null;

  // Fresh identity per wiring: Zustand listener sets and addEventListener both dedupe a
  // shared reference, so one disposer would silently unbind every other wiring.
  const wakeFromThisWiring = () => wake();

  const bindAudioElement = (element: PlaybackMedia | null) => {
    if (boundAudioElement === element) return;
    if (boundAudioElement) {
      for (const eventType of AUDIO_WAKE_EVENTS) boundAudioElement.removeEventListener(eventType, wakeFromThisWiring);
    }
    boundAudioElement = element;
    if (boundAudioElement) {
      for (const eventType of AUDIO_WAKE_EVENTS) boundAudioElement.addEventListener(eventType, wakeFromThisWiring);
    }
  };

  const syncPlayingHold = (isPlaying: boolean) => {
    if (isPlaying === (releasePlayingHold !== null)) return;
    if (isPlaying) {
      releasePlayingHold = holdFrames(PLAYING_HOLD_LABEL);
      return;
    }
    releasePlayingHold?.();
    releasePlayingHold = null;
  };

  const syncAudio = (state: AudioFrameInputs) => {
    syncPlayingHold(state.isPlaying);
    bindAudioElement(state.audioElement);
    wake();
  };

  const wakeWhenVisible = () => {
    if (!document.hidden) wake();
  };

  const unsubscribes = [
    useAlignmentStore.subscribe(wakeFromThisWiring),
    useAudioStore.subscribe(syncAudio),
    useAuthStore.subscribe(wakeFromThisWiring),
    useBeatDetectionStore.subscribe(wakeFromThisWiring),
    useConfirmStore.subscribe(wakeFromThisWiring),
    useImportModalStore.subscribe(wakeFromThisWiring),
    useChoiceStore.subscribe(wakeFromThisWiring),
    useEscapeLayerStackStore.subscribe(wakeFromThisWiring),
    useGuideStore.subscribe(wakeFromThisWiring),
    useProjectStore.subscribe(wakeFromThisWiring),
    useSeparationStore.subscribe(wakeFromThisWiring),
    useSettingsStore.subscribe(wakeFromThisWiring),
    useShortcutBindingsStore.subscribe(wakeFromThisWiring),
    useSyncCountInStore.subscribe(wakeFromThisWiring),
    useSyncEditModeStore.subscribe(wakeFromThisWiring),
    useThemeStore.subscribe(wakeFromThisWiring),
    useUIStore.subscribe(wakeFromThisWiring),
    useTimelineStore.subscribe(wakeFromThisWiring),
  ];

  document.addEventListener("visibilitychange", wakeWhenVisible);
  syncAudio(useAudioStore.getState());

  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
    document.removeEventListener("visibilitychange", wakeWhenVisible);
    bindAudioElement(null);
    syncPlayingHold(false);
  };
}

// -- Exports ------------------------------------------------------------------

export { AUDIO_WAKE_EVENTS, wireFrameLoop };
