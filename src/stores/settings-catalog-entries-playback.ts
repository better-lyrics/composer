import type { SettingEntry } from "@/stores/settings-catalog";

// -- Catalog ------------------------------------------------------------------

const PLAYBACK_CATALOG_ENTRIES = {
  defaultPlaybackRate: {
    section: "playback",
    label: "Default playback rate",
    description: "Starting playback speed while Remember playback speed is off.",
    keywords: ["speed", "tempo"],
    settingKey: "defaultPlaybackRate",
  },
  rememberPlaybackRate: {
    section: "playback",
    label: "Remember playback speed",
    description: "Keep your playback speed between sessions.",
    keywords: ["speed", "tempo"],
    settingKey: "rememberPlaybackRate",
  },
  preservePitch: {
    section: "playback",
    label: "Preserve pitch",
    description: "Keep pitch steady when the playback speed changes. Scrubbing always keeps the pitch.",
    keywords: ["speed"],
    settingKey: "preservePitch",
  },
  rememberVolume: {
    section: "playback",
    label: "Remember volume",
    description: "Keep your volume level between sessions.",
    settingKey: "rememberVolume",
  },
  showLevelMeters: {
    section: "playback",
    label: "Show level meters",
    description: "Show the VU meters and LED strip in the player bar.",
    keywords: ["vu", "led", "meter", "levels", "decibels", "player bar"],
    settingKey: "showLevelMeters",
  },
  seekStep: {
    section: "playback",
    group: "Seeking",
    label: "Seek step",
    description: "How far the seek back and seek forward shortcuts move the playhead.",
    keywords: ["skip", "rewind", "forward", "jump"],
    settingKey: "seekStep",
  },
  fineSeekStep: {
    section: "playback",
    group: "Seeking",
    label: "Fine seek step",
    description: "How far the fine seek shortcuts move the playhead. Keep it small to land right before a word.",
    keywords: ["skip", "rewind", "forward", "jump", "frame", "nudge"],
    settingKey: "fineSeekStep",
  },
  audioScrubPreview: {
    section: "playback",
    group: "Seeking",
    label: "Audio scrub preview",
    description: "Play the audio under the playhead while dragging or wheel-scrubbing it.",
    keywords: ["scrub", "sound"],
    settingKey: "audioScrubPreview",
  },
  audioScrubSustain: {
    section: "playback",
    group: "Seeking",
    label: "Sustain held scrub",
    description: "Keep sounding the audio under the playhead while you hold it still during a drag.",
    keywords: ["scrub", "hold", "freeze", "sound"],
    settingKey: "audioScrubSustain",
    visibleWhen: (state) => state.audioScrubPreview,
  },
  audioScrubFrame: {
    section: "playback",
    group: "Seeking",
    label: "Scrub frame size",
    description:
      "The audio engine's frame while scrubbing. A smaller frame is heard sooner behind the playhead but sounds rougher. Playback always uses the full frame.",
    keywords: ["scrub", "fft", "latency", "delay", "lag", "frame", "window"],
    settingKey: "audioScrubFrame",
    visibleWhen: (state) => state.audioScrubPreview,
  },
} as const satisfies Record<string, SettingEntry>;

// -- Exports ------------------------------------------------------------------

export { PLAYBACK_CATALOG_ENTRIES };
