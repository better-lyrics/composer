import { SCRUB_HOLD_S } from "@/audio/bibby-deck";
import { BibbyMedia } from "@/audio/bibby-media";
import { useAudioStore } from "@/stores/audio";
import { useSettingsStore } from "@/stores/settings";

// -- Types --------------------------------------------------------------------

type ActiveSnippet = { time: number };

// -- State --------------------------------------------------------------------

let activeSnippet: ActiveSnippet | null = null;
let lastEventMs = Number.NEGATIVE_INFINITY;
let sustaining = false;

// -- Playback -----------------------------------------------------------------

function scrubbedMedia(): BibbyMedia | null {
  const media = useAudioStore.getState().audioElement;
  return media instanceof BibbyMedia ? media : null;
}

// The song follows the playhead like a platter: backwards in reverse, and held on the sound under it while the pointer
// rests, until SCRUB_HOLD_S passes with no move. A `held` scrub (a drag: the pointer is down) with Sustain held scrub
// on keeps sounding until stop(); a wheel has no release, so it always fades. `slackSeconds` (about a pixel) is how
// far the pointer must move to count, so a wobbling hand does not flip the direction.
// `at` is the pointer event's timeStamp, so Bibby can tell the drag's speed from when the moves happened.
function play(time: number, slackSeconds: number, held = false, at?: number): void {
  const settings = useSettingsStore.getState();
  if (!settings.audioScrubPreview) return;
  const media = scrubbedMedia();
  if (!media?.paused || !(media.readyState > HTMLMediaElement.HAVE_NOTHING)) return;
  activeSnippet = { time };
  lastEventMs = performance.now();
  sustaining = held && settings.audioScrubSustain;
  media.scrub(time, slackSeconds, sustaining ? 0 : SCRUB_HOLD_S, at);
}

function stop(): void {
  activeSnippet = null;
  sustaining = false;
  scrubbedMedia()?.endScrub();
}

function getActiveSnippet(): ActiveSnippet | null {
  if (sustaining) return activeSnippet;
  return performance.now() - lastEventMs > SCRUB_HOLD_S * 1000 ? null : activeSnippet;
}

// -- Exports ------------------------------------------------------------------

// The song time being heard while a scrub plays, null otherwise: the playhead can sit over the sound, not the pointer.
function heardTime(): number | null {
  return scrubbedMedia()?.heardScrubTime() ?? null;
}

const scrubPreview = { play, stop, getActiveSnippet, heardTime };

export { scrubPreview };
