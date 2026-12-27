import { useEffect, useRef } from "react";
import { bindAudioStateEvents } from "@/audio/audio-state-events";
import { BibbyMedia } from "@/audio/bibby-media";
import { compiledBibby } from "@/audio/bibby-deck";
import { bindMediaSession, silenceWav } from "@/audio/media-session";
import { resyncPlaybackClock } from "@/audio/playback-clock";
import type { PlaybackMedia } from "@/audio/playback-media";
import { notePlaybackTime } from "@/audio/playback-ranges";
import { seekInPlaceToResume } from "@/audio/seek-reveal-intent";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { useSettingsStore } from "@/stores/settings";
import { BROWSER_KIND } from "@/utils/platform";

// -- Constants -----------------------------------------------------------------

const LOG_PREFIX = "[AudioEngine]";
const SLOW_DECODE_MS = 800;
const RANGE_EVENTS = ["playing", "timeupdate", "seeking", "volumechange", "pause"] as const;

// -- Helpers -------------------------------------------------------------------

// A rejected play() (autoplay policy, undecodable source) must not leave the UI showing Pause.
function playOrRevert(audio: PlaybackMedia, setIsPlaying: (playing: boolean) => void): void {
  if (audio instanceof HTMLMediaElement && BROWSER_KIND === "chromium" && audio.paused && !audio.seeking) {
    seekInPlaceToResume(audio);
  }
  audio.play().catch(() => {
    if (audio.paused) setIsPlaying(false);
  });
}

function applyAudioSettings(audio: PlaybackMedia): void {
  const { playbackRate, volume, isMuted } = useAudioStore.getState();
  audio.playbackRate = playbackRate;
  audio.preservesPitch = useSettingsStore.getState().preservePitch;
  audio.volume = volume;
  audio.muted = isMuted;
}

// For a file Bibby cannot decode: the browser's own player, which may still read it.
function createFallbackElement(url: string): HTMLAudioElement {
  const audio = new Audio();
  audio.id = "composer-audio";
  audio.src = url;
  audio.style.display = "none";
  document.body.appendChild(audio);
  return audio;
}

// Wires a media to the store; returns its teardown.
function bindMedia(audio: PlaybackMedia, onError: (event: Event) => void): () => void {
  const { setDuration, setCurrentTime, setIsPlaying } = useAudioStore.getState();
  const handleLoadedMetadata = () => setDuration(audio.duration);
  const handleTimeUpdate = () => setCurrentTime(audio.currentTime);
  const handleEnded = () => setIsPlaying(false);
  const listeners: [string, EventListener][] = [
    ["loadedmetadata", handleLoadedMetadata],
    ["durationchange", handleLoadedMetadata],
    ["timeupdate", handleTimeUpdate],
    ["ended", handleEnded],
    ["error", onError],
    ["seeking", resyncPlaybackClock],
    ...RANGE_EVENTS.map((event): [string, EventListener] => [event, notePlaybackTime]),
  ];
  for (const [event, listener] of listeners) audio.addEventListener(event, listener);
  const unbindStateEvents = bindAudioStateEvents(audio, () => useAudioStore.getState().isPlaying, setIsPlaying);
  // An element gets the media keys from the browser itself
  const unbindSession = audio instanceof BibbyMedia ? bindMediaSession(audio, silenceUrl()) : null;
  return () => {
    for (const [event, listener] of listeners) audio.removeEventListener(event, listener);
    unbindStateEvents();
    unbindSession?.();
  };
}

let silence: string | null = null;

// Kept for the app's life: one short clip, shared by every song
function silenceUrl(): string {
  silence ??= URL.createObjectURL(silenceWav());
  return silence;
}

// -- Component -----------------------------------------------------------------

const AudioEngine: React.FC = () => {
  const audioRef = useRef<PlaybackMedia | null>(null);
  const originalRef = useRef<{ url: string; file: File } | null>(null);

  const source = useAudioStore((s) => s.source);
  const isPlaying = useAudioStore((s) => s.isPlaying);
  const playbackRate = useAudioStore((s) => s.playbackRate);
  const preservePitch = useSettingsStore((s) => s.preservePitch);
  const volume = useAudioStore((s) => s.volume);
  const isMuted = useAudioStore((s) => s.isMuted);
  const audioElement = useAudioStore((s) => s.audioElement);
  const setIsPlaying = useAudioStore((s) => s.setIsPlaying);
  const setIsLoading = useAudioStore((s) => s.setIsLoading);
  const registerAudioElement = useAudioStore((s) => s.registerAudioElement);

  const currentStem = useSeparationStore((s) => s.currentStem);
  const stemUrls = useSeparationStore((s) => s.stemUrls);

  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup -- the returned cleanup clears the timer through clearSlowLoading and removes every listener through unbind and destroy; the indirection hides that from static analysis
  useEffect(() => {
    const playableFile = source?.type === "file" || source?.type === "youtube" ? (source.file ?? null) : null;
    if (!playableFile) {
      registerAudioElement(null);
      return;
    }

    const objectUrl = URL.createObjectURL(playableFile);
    originalRef.current = { url: objectUrl, file: playableFile };
    let unbind: (() => void) | null = null;
    let showingLoading = false;
    const slowTimer = window.setTimeout(() => {
      showingLoading = true;
      setIsLoading(true);
    }, SLOW_DECODE_MS);
    const clearSlowLoading = () => {
      window.clearTimeout(slowTimer);
      if (showingLoading) setIsLoading(false);
      showingLoading = false;
    };

    const start = (audio: PlaybackMedia, onError: (event: Event) => void) => {
      applyAudioSettings(audio);
      const { currentTime, isPlaying: playing } = useAudioStore.getState();
      if (currentTime > 0) audio.currentTime = currentTime;
      audioRef.current = audio;
      unbind = bindMedia(audio, onError);
      registerAudioElement(audio);
      if (playing) playOrRevert(audio, setIsPlaying);
    };

    const media = new BibbyMedia();
    const fallBack = () => {
      console.warn(LOG_PREFIX, "Bibby could not play the audio; playing it with the browser's player");
      clearSlowLoading();
      unbind?.();
      media.destroy();
      start(createFallbackElement(objectUrl), (e) => console.error(LOG_PREFIX, "Audio error:", e));
    };
    media.addEventListener(
      "canplay",
      () => {
        clearSlowLoading();
        // Bibby plays the decode, which has the encoder priming cropped
        useProjectStore.getState().setPrimingStripped(true);
      },
      { once: true },
    );
    // A stem that fails to load leaves the loaded song playable
    start(media, () => {
      if (media.readyState === HTMLMediaElement.HAVE_NOTHING) fallBack();
    });
    media.setSource(objectUrl, playableFile);

    return () => {
      clearSlowLoading();
      unbind?.();
      const audio = audioRef.current;
      if (audio instanceof BibbyMedia) audio.destroy();
      if (audio instanceof HTMLAudioElement) {
        audio.pause();
        audio.src = "";
        audio.remove();
      }
      audioRef.current = null;
      originalRef.current = null;
      URL.revokeObjectURL(objectUrl);
      registerAudioElement(null);
    };
  }, [source, setIsLoading, setIsPlaying, registerAudioElement]);

  // The engine compiles while the first song is chosen and decoded
  useEffect(() => {
    if (source) compiledBibby().catch((err: unknown) => console.warn(LOG_PREFIX, "could not compile Bibby", err));
  }, [source]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) playOrRevert(audio, setIsPlaying);
    else audio.pause();
  }, [isPlaying, setIsPlaying]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = playbackRate;
    audio.preservesPitch = preservePitch;
    audio.volume = volume;
    audio.muted = isMuted;
  }, [playbackRate, preservePitch, volume, isMuted]);

  // Playback and scrubbing follow the selected stem
  useEffect(() => {
    const audio = audioElement;
    const original = originalRef.current;
    if (!audio || !original) return;
    const stemUrl = currentStem !== "original" ? stemUrls[currentStem] : undefined;
    const targetUrl = stemUrl ?? original.url;
    if (audio instanceof BibbyMedia) {
      audio.setSource(targetUrl, stemUrl ? undefined : original.file);
      return;
    }
    if (!(audio instanceof HTMLAudioElement) || audio.src === targetUrl) return;
    const wasPlaying = !audio.paused;
    const time = audio.currentTime;
    audio.src = targetUrl;
    audio.currentTime = time;
    applyAudioSettings(audio);
    if (wasPlaying) playOrRevert(audio, setIsPlaying);
  }, [currentStem, stemUrls, audioElement, setIsPlaying]);

  return null;
};

// -- Exports -------------------------------------------------------------------

export { AudioEngine };
