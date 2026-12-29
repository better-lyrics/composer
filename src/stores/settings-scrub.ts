import type { ScrubFrame } from "@/audio/scrub-frame";

// -- Types ---------------------------------------------------------------------

// The sound of a scrub: whether it plays, whether it holds on a still pointer, and the engine frame it plays on
interface ScrubAudioSettings {
  audioScrubPreview: boolean;
  audioScrubSustain: boolean;
  audioScrubFrame: ScrubFrame;
}

// -- Defaults ------------------------------------------------------------------

const SCRUB_AUDIO_DEFAULTS: ScrubAudioSettings = {
  audioScrubPreview: true,
  audioScrubSustain: true,
  audioScrubFrame: "full",
};

// -- Exports -------------------------------------------------------------------

export type { ScrubAudioSettings };
export { SCRUB_AUDIO_DEFAULTS };
