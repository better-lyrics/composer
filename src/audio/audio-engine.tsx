import { useEffect, useRef } from "react";
import { decodeAudioToWav, needsWavConversion } from "@/audio/audio-decode";
import { bindAudioStateEvents } from "@/audio/audio-state-events";
import { releaseDecodedSource } from "@/audio/decoded-source-audio";
import { resyncPlaybackClock } from "@/audio/playback-clock";
import { notePlaybackTime } from "@/audio/playback-ranges";
import { scrubStemRouter } from "@/audio/scrub-stem-router";
import { seekInPlaceToResume } from "@/audio/seek-reveal-intent";
import { STEM_SLOTS } from "@/domain/stems/stem-slot";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { useSettingsStore } from "@/stores/settings";
import { BROWSER_KIND } from "@/utils/platform";

// -- Constants -----------------------------------------------------------------

const LOG_PREFIX = "[AudioEngine]";
const SLOW_DECODE_MS = 800;

// -- Helpers -------------------------------------------------------------------

// A rejected play() (autoplay policy, undecodable source) must not leave the UI showing Pause.
function playOrRevert(audio: HTMLAudioElement, setIsPlaying: (playing: boolean) => void): void {
  if (BROWSER_KIND === "chromium" && audio.paused && !audio.seeking) seekInPlaceToResume(audio);
  audio.play().catch(() => {
    if (audio.paused) setIsPlaying(false);
  });
}

// -- Component -----------------------------------------------------------------

const AudioEngine: React.FC = () => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const originalUrlRef = useRef<string | null>(null);

  const source = useAudioStore((s) => s.source);
  const isPlaying = useAudioStore((s) => s.isPlaying);
  const playbackRate = useAudioStore((s) => s.playbackRate);
  const preservePitch = useSettingsStore((s) => s.preservePitch);
  const volume = useAudioStore((s) => s.volume);
  const isMuted = useAudioStore((s) => s.isMuted);
  const audioElement = useAudioStore((s) => s.audioElement);
  const setCurrentTime = useAudioStore((s) => s.setCurrentTime);
  const setDuration = useAudioStore((s) => s.setDuration);
  const setIsPlaying = useAudioStore((s) => s.setIsPlaying);
  const setIsLoading = useAudioStore((s) => s.setIsLoading);
  const registerAudioElement = useAudioStore((s) => s.registerAudioElement);

  const currentStem = useSeparationStore((s) => s.currentStem);
  const stemUrls = useSeparationStore((s) => s.stemUrls);

  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup -- teardown/clearSlowLoading run from the returned cleanup and revoke every listener, timer and object URL; the async setup() indirection hides that from static analysis
  useEffect(() => {
    if (!source) {
      registerAudioElement(null);
      scrubStemRouter.clearCache();
      return;
    }

    const playableFile = source.type === "file" ? source.file : source.type === "youtube" ? source.file : null;
    if (!playableFile) {
      registerAudioElement(null);
      scrubStemRouter.clearCache();
      return;
    }

    let aborted = false;
    let teardown: (() => void) | null = null;
    let slowTimer: number | null = null;
    let didSetLoading = false;

    const clearSlowLoading = () => {
      if (slowTimer !== null) {
        window.clearTimeout(slowTimer);
        slowTimer = null;
      }
      if (didSetLoading) {
        didSetLoading = false;
        setIsLoading(false);
      }
    };

    // mp3 and raw aac seek slowly because the streaming decoder has no
    // reliable frame index. Decoding to uncompressed WAV up front gives the
    // <audio> element an O(1)-seekable source. Other inputs (opus, webm,
    // m4a-with-mp4-container, ogg) already seek fine.
    const resolvePlaybackUrl = async (): Promise<{ url: string; stripped: boolean | null }> => {
      if (!needsWavConversion(playableFile)) {
        return { url: URL.createObjectURL(playableFile), stripped: true };
      }
      slowTimer = window.setTimeout(() => {
        slowTimer = null;
        didSetLoading = true;
        setIsLoading(true);
      }, SLOW_DECODE_MS);
      try {
        const wavBlob = await decodeAudioToWav(playableFile, true);
        return { url: URL.createObjectURL(wavBlob), stripped: true };
      } catch (err) {
        console.warn(LOG_PREFIX, "audio decode failed, using original file", err);
        return { url: URL.createObjectURL(playableFile), stripped: null };
      }
    };

    scrubStemRouter.setOriginalSource(playableFile);

    const setup = async () => {
      let objectUrl: string;
      let stripped: boolean | null;
      try {
        ({ url: objectUrl, stripped } = await resolvePlaybackUrl());
      } finally {
        clearSlowLoading();
      }
      if (aborted) {
        URL.revokeObjectURL(objectUrl);
        releaseDecodedSource(playableFile);
        return;
      }

      const audio = new Audio();
      audio.id = "composer-audio";
      audio.src = objectUrl;
      const {
        playbackRate: initialPlaybackRate,
        volume: initialVolume,
        isMuted: initialIsMuted,
        isPlaying: initialIsPlaying,
        currentTime: initialCurrentTime,
      } = useAudioStore.getState();
      audio.playbackRate = initialPlaybackRate;
      audio.preservesPitch = useSettingsStore.getState().preservePitch;
      audio.volume = initialVolume;
      audio.muted = initialIsMuted;
      if (initialCurrentTime > 0) audio.currentTime = initialCurrentTime;
      audio.style.display = "none";
      document.body.appendChild(audio);
      audioRef.current = audio;
      originalUrlRef.current = objectUrl;
      registerAudioElement(audio);
      if (stripped !== null) useProjectStore.getState().setPrimingStripped(stripped);
      if (initialIsPlaying) playOrRevert(audio, setIsPlaying);

      const handleLoadedMetadata = () => setDuration(audio.duration);
      const handleTimeUpdate = () => setCurrentTime(audio.currentTime);
      const handleEnded = () => setIsPlaying(false);
      const handleError = (e: Event) => {
        console.error(LOG_PREFIX, "Audio error:", e);
      };

      audio.addEventListener("loadedmetadata", handleLoadedMetadata);
      audio.addEventListener("timeupdate", handleTimeUpdate);
      const rangeEvents = ["playing", "timeupdate", "seeking", "volumechange", "pause"];
      for (const event of rangeEvents) audio.addEventListener(event, notePlaybackTime);
      audio.addEventListener("ended", handleEnded);
      audio.addEventListener("error", handleError);
      audio.addEventListener("seeking", resyncPlaybackClock);
      const unbindStateEvents = bindAudioStateEvents(audio, () => useAudioStore.getState().isPlaying, setIsPlaying);

      teardown = () => {
        audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
        audio.removeEventListener("timeupdate", handleTimeUpdate);
        for (const event of rangeEvents) audio.removeEventListener(event, notePlaybackTime);
        audio.removeEventListener("ended", handleEnded);
        audio.removeEventListener("error", handleError);
        audio.removeEventListener("seeking", resyncPlaybackClock);
        unbindStateEvents();
        audio.pause();
        audio.src = "";
        audio.remove();
        if (audioRef.current === audio) audioRef.current = null;
        if (originalUrlRef.current === objectUrl) originalUrlRef.current = null;
        URL.revokeObjectURL(objectUrl);
      };
    };

    void setup();

    return () => {
      aborted = true;
      clearSlowLoading();
      if (teardown) teardown();
      registerAudioElement(null);
      scrubStemRouter.clearCache();
    };
  }, [source, setDuration, setCurrentTime, setIsPlaying, setIsLoading, registerAudioElement]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (isPlaying) {
      playOrRevert(audio, setIsPlaying);
    } else {
      audio.pause();
    }
  }, [isPlaying, setIsPlaying]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = playbackRate;
    audio.preservesPitch = preservePitch;
    audio.volume = volume;
    audio.muted = isMuted;
  }, [playbackRate, preservePitch, volume, isMuted]);

  useEffect(() => {
    const audio = audioElement;
    if (!audio) return;
    const stemUrl = currentStem !== "original" ? stemUrls[currentStem] : null;
    const targetUrl = stemUrl ?? originalUrlRef.current;
    if (!targetUrl || audio.src === targetUrl) return;
    const wasPlaying = !audio.paused;
    const time = audio.currentTime;
    const {
      playbackRate: currentPlaybackRate,
      volume: currentVolume,
      isMuted: currentIsMuted,
    } = useAudioStore.getState();
    audio.src = targetUrl;
    audio.currentTime = time;
    audio.playbackRate = currentPlaybackRate;
    audio.volume = currentVolume;
    audio.muted = currentIsMuted;
    if (wasPlaying) playOrRevert(audio, setIsPlaying);
  }, [currentStem, stemUrls, audioElement, setIsPlaying]);

  useEffect(() => {
    scrubStemRouter.setStemsAvailable(STEM_SLOTS.some((slot) => stemUrls[slot] !== undefined));
    scrubStemRouter.selectStem(currentStem, (stem) => stemUrls[stem]);
  }, [currentStem, stemUrls]);

  return null;
};

// -- Exports -------------------------------------------------------------------

export { AudioEngine };
