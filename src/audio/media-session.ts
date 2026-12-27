import type { BibbyMedia } from "@/audio/bibby-media";
import { encodeWav } from "@/audio/wav-encode";
import { seekBy, useAudioStore } from "@/stores/audio";

// -- Constants -----------------------------------------------------------------

const LOG_PREFIX = "[MediaSession]";
// Chrome gives no media controls to media shorter than 5 s
const SILENCE_SECONDS = 10;
const SILENCE_RATE = 3000;
const DEFAULT_SKIP_S = 5;
const MEDIA_EVENTS = ["play", "pause", "ended", "seeked", "ratechange", "durationchange"] as const;

// -- Silence -------------------------------------------------------------------

// Chrome routes media keys only to a tab with a playing media element, and Web Audio is not one. A silent element
// playing alongside the song keeps the keys coming to Composer, as they did when the song was an element.
function silenceWav(): Blob {
  return new Blob([encodeWav([new Float32Array(SILENCE_SECONDS * SILENCE_RATE)], SILENCE_RATE)], { type: "audio/wav" });
}

// -- Session -------------------------------------------------------------------

const ACTIONS: [MediaSessionAction, MediaSessionActionHandler][] = [
  ["play", () => useAudioStore.getState().setIsPlaying(true)],
  ["pause", () => useAudioStore.getState().setIsPlaying(false)],
  ["stop", () => useAudioStore.getState().setIsPlaying(false)],
  ["seekbackward", (details) => seekBy(-(details.seekOffset ?? DEFAULT_SKIP_S))],
  ["seekforward", (details) => seekBy(details.seekOffset ?? DEFAULT_SKIP_S)],
  [
    "seekto",
    (details) => {
      if (details.seekTime !== undefined) useAudioStore.getState().seekTo(details.seekTime);
    },
  ],
];

function setActions(on: boolean): void {
  for (const [action, handler] of ACTIONS) {
    try {
      navigator.mediaSession.setActionHandler(action, on ? handler : null);
    } catch (err) {
      console.debug(LOG_PREFIX, "action not supported", action, err);
    }
  }
}

// Media keys and the system's media controls for a song that Bibby plays, with `silenceUrl` serving silenceWav().
// Returns the undo.
function bindMediaSession(media: BibbyMedia, silenceUrl: string): () => void {
  if (!("mediaSession" in navigator)) return () => undefined;
  const silence = new Audio(silenceUrl);
  silence.loop = true;
  const session = navigator.mediaSession;

  const sync = () => {
    session.playbackState = media.paused ? "paused" : "playing";
    if (media.paused) silence.pause();
    else silence.play().catch((err: unknown) => console.debug(LOG_PREFIX, "silent element did not start", err));
    if (!(media.duration > 0)) return;
    session.setPositionState({
      duration: media.duration,
      playbackRate: media.playbackRate,
      position: Math.min(media.currentTime, media.duration),
    });
  };

  setActions(true);
  for (const type of MEDIA_EVENTS) media.addEventListener(type, sync);
  return () => {
    for (const type of MEDIA_EVENTS) media.removeEventListener(type, sync);
    setActions(false);
    silence.pause();
    silence.removeAttribute("src");
    session.playbackState = "none";
  };
}

// -- Exports -------------------------------------------------------------------

export { bindMediaSession, silenceWav };
