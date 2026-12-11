import type { LyricLine } from "@braccato/insync/line";
import { drawnSyllables } from "@braccato/insync/line-drawn-track";

// Where a clip's clicks go: the agent's stand-in for watching the highlight
// move while the song plays.

// -- Types --------------------------------------------------------------------

type CueKind = "none" | "lines" | "syllables";

interface ClipCue {
  /** Song seconds. */
  time: number;
  /** The first syllable of a line; its click is lower and louder. */
  lineStart: boolean;
  lineId: string;
  syllableId: string;
  text: string;
  part: "main" | "background";
}

// -- Constants ----------------------------------------------------------------

const CLICK_SECONDS = 0.025;
const SYLLABLE_HZ = 2400;
const LINE_HZ = 1200;
const AUDIO_GAIN = 0.75;
const CLICK_GAIN = 0.35;

// -- Functions ----------------------------------------------------------------

function clipCues(lines: readonly LyricLine[], from: number, to: number, kind: CueKind, splitChar: string): ClipCue[] {
  if (kind === "none") return [];
  const cues: ClipCue[] = [];
  for (const line of lines) {
    for (const part of ["main", "background"] as const) {
      const words = drawnSyllables(line, part === "main" ? "main" : "bg", splitChar);
      for (const [index, word] of words.entries()) {
        if (kind === "lines" && index > 0) break;
        if (word.begin < from || word.begin > to) continue;
        cues.push({
          time: word.begin,
          lineStart: index === 0,
          lineId: line.id,
          syllableId: word.id,
          text: word.text,
          part,
        });
      }
    }
  }
  return cues.toSorted((a, b) => a.time - b.time);
}

/**
 * The clip with a short decaying tone at each cue, the audio turned down to leave room for it. A clip slowed to
 * `rate` gets its clicks at the slowed position, so they stay sharp.
 */
function withClicks(
  samples: Float32Array,
  sampleRate: number,
  startSeconds: number,
  cues: readonly ClipCue[],
  rate = 1,
): Float32Array {
  const out = samples.map((sample) => sample * AUDIO_GAIN);
  const length = Math.round(CLICK_SECONDS * sampleRate);
  for (const cue of cues) {
    const first = Math.round(((cue.time - startSeconds) / rate) * sampleRate);
    const hz = cue.lineStart ? LINE_HZ : SYLLABLE_HZ;
    for (let i = 0; i < length; i++) {
      const at = first + i;
      if (at < 0 || at >= out.length) continue;
      const envelope = (1 - i / length) ** 2;
      out[at] += CLICK_GAIN * envelope * Math.sin((2 * Math.PI * hz * i) / sampleRate);
    }
  }
  return out;
}

// -- Exports ------------------------------------------------------------------

export type { CueKind };
export { clipCues, withClicks };
