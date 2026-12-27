// -- Types ---------------------------------------------------------------------

// What the app reads and drives on the song being played: the part of HTMLMediaElement it uses. Bibby playback
// (`BibbyMedia`) implements it, and so does a plain <audio> element, the fallback for audio Bibby cannot decode.
interface PlaybackMedia extends EventTarget {
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly seeking: boolean;
  readonly readyState: number;
  playbackRate: number;
  preservesPitch: boolean;
  volume: number;
  muted: boolean;
  readonly src: string;
  readonly currentSrc: string;
  play(): Promise<void>;
  pause(): void;
}

// -- Exports -------------------------------------------------------------------

export type { PlaybackMedia };
