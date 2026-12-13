import type { LyricLine } from "@braccato/insync/line";
import { drawnSyllables } from "@braccato/insync/line-drawn-track";
import { voicedRuns } from "@/domain/pitch/voiced-runs";
import { frameAt, isVoicedFrame, type PitchTrack } from "@/domain/pitch/track";
import { noteOfFrequency } from "@/domain/spectrum/note";

// What the pitch lane and the waveform show, as numbers an agent can place
// timing on: where singing is voiced, at what note, and where sounds start.

// -- Types --------------------------------------------------------------------

interface VoicedRun {
  begin: number;
  end: number;
  note: string;
  /** The note every `CONTOUR_STEP` seconds, with cents off it: `A3+12 A3-4 B3+20`. */
  contour: string;
}

interface SyllableActivity {
  lineId: string;
  syllableId: string;
  text: string;
  begin: number;
  end: number;
  /** Share of the syllable's frames that are voiced. */
  voiced: number;
  /**
   * The detected onset nearest the syllable's begin, within half a second, and how far its begin is from it
   * (negative: begins early). Null when no onset is that close.
   */
  nearestOnset: number | null;
  beginOffsetMs: number | null;
}

// -- Constants ----------------------------------------------------------------

const CONTOUR_STEP = 0.05;
// Past this an onset belongs to another sound, not to the syllable's start.
const MAX_ONSET_DISTANCE = 0.5;

// -- Functions ----------------------------------------------------------------

function round(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

function noteAt(semitones: number, withCents = true): string {
  const reading = noteOfFrequency(55 * 2 ** (semitones / 12));
  if (!reading) return "?";
  return withCents ? `${reading.name}${reading.cents >= 0 ? "+" : ""}${reading.cents}` : reading.name;
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function pitchRuns(track: PitchTrack, from: number, to: number): VoicedRun[] {
  return voicedRuns(track, from, to).map((points) => {
    const contour: string[] = [];
    let next = points[0].seconds;
    for (const point of points) {
      if (point.seconds + 1e-9 < next) continue;
      contour.push(noteAt(point.semitones));
      next = point.seconds + CONTOUR_STEP;
    }
    return {
      begin: round(points[0].seconds),
      end: round(points[points.length - 1].seconds),
      note: noteAt(median(points.map((point) => point.semitones)), false),
      contour: contour.join(" "),
    };
  });
}

function voicedShare(track: PitchTrack, begin: number, end: number): number {
  const first = Math.max(0, frameAt(track, begin));
  const last = Math.min(track.frequencyHz.length, frameAt(track, end));
  if (last <= first) return 0;
  let voiced = 0;
  for (let frame = first; frame < last; frame++) if (isVoicedFrame(track, frame)) voiced++;
  return Math.round((voiced / (last - first)) * 100) / 100;
}

function nearest(times: readonly number[], time: number): number | null {
  let best: number | null = null;
  for (const candidate of times)
    if (best === null || Math.abs(candidate - time) < Math.abs(best - time)) best = candidate;
  return best !== null && Math.abs(best - time) <= MAX_ONSET_DISTANCE ? best : null;
}

function syllableActivity(
  lines: readonly LyricLine[],
  track: PitchTrack | null,
  onsets: readonly number[],
  from: number,
  to: number,
  splitChar: string,
): SyllableActivity[] {
  return lines.flatMap((line) =>
    drawnSyllables(line, "main", splitChar)
      .filter((word) => word.end > from && word.begin < to)
      .map((word) => {
        const onset = nearest(onsets, word.begin);
        return {
          lineId: line.id,
          syllableId: word.id,
          text: word.text,
          begin: round(word.begin),
          end: round(word.end),
          voiced: track ? voicedShare(track, word.begin, word.end) : 0,
          nearestOnset: onset === null ? null : round(onset),
          beginOffsetMs: onset === null ? null : Math.round((word.begin - onset) * 1000),
        };
      }),
  );
}

// -- Exports ------------------------------------------------------------------

export { pitchRuns, syllableActivity };
