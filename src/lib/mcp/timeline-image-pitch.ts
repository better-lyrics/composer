import type { PitchTrack } from "@/domain/pitch/track";
import { voicedRuns } from "@/domain/pitch/voiced-runs";
import { noteOfFrequency } from "@/domain/spectrum/note";

// The pitch lane for one window: semitones bottom to top, fitted to what is
// sung in the window, with every C, E and G named.

// -- Types --------------------------------------------------------------------

interface PitchBand {
  top: number;
  height: number;
  width: number;
}

// -- Constants ----------------------------------------------------------------

const MIN_SPAN_SEMITONES = 12;
const PAD_SEMITONES = 2;
// Semitones above A1 (55 Hz, MIDI 33), the pitch track's unit.
const MIDI_OF_A1 = 33;
const NAMED_PITCH_CLASSES = new Set([0, 4, 7]);

// -- Functions ----------------------------------------------------------------

function semitoneRange(runs: ReturnType<typeof voicedRuns>): { low: number; high: number } {
  const values = runs.flat().map((point) => point.semitones);
  const middle = values.length > 0 ? (Math.min(...values) + Math.max(...values)) / 2 : 24;
  const half = Math.max(MIN_SPAN_SEMITONES, values.length > 0 ? Math.max(...values) - Math.min(...values) : 0) / 2;
  return { low: Math.floor(middle - half - PAD_SEMITONES), high: Math.ceil(middle + half + PAD_SEMITONES) };
}

/** Draws the pitch lane; returns the semitone range it shows, for the reply's legend. */
function drawPitchBand(
  context: OffscreenCanvasRenderingContext2D,
  track: PitchTrack | null,
  range: { from: number; to: number },
  band: PitchBand,
  x: (time: number) => number,
): string {
  context.fillStyle = "#17171f";
  context.fillRect(0, band.top, band.width, band.height);
  context.font = "11px sans-serif";
  context.textBaseline = "middle";
  if (!track) {
    context.fillStyle = "rgba(255,255,255,0.7)";
    context.fillText("Pitch needs the vocal stem", 8, band.top + band.height / 2);
    return "no pitch";
  }
  const runs = voicedRuns(track, range.from, range.to);
  const { low, high } = semitoneRange(runs);
  const y = (semitones: number) => band.top + band.height - ((semitones - low) / (high - low)) * band.height;
  for (let semitone = low; semitone <= high; semitone++) {
    const named = NAMED_PITCH_CLASSES.has((semitone + MIDI_OF_A1) % 12);
    context.strokeStyle = named ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.07)";
    context.beginPath();
    context.moveTo(0, Math.round(y(semitone)) + 0.5);
    context.lineTo(band.width, Math.round(y(semitone)) + 0.5);
    context.stroke();
    if (!named) continue;
    context.fillStyle = "rgba(255,255,255,0.75)";
    context.fillText(noteOfFrequency(55 * 2 ** (semitone / 12))?.name ?? "", 4, y(semitone));
  }
  context.strokeStyle = "#5ce1ff";
  context.lineWidth = 2;
  for (const run of runs) {
    context.beginPath();
    for (const [index, point] of run.entries()) {
      if (index === 0) context.moveTo(x(point.seconds), y(point.semitones));
      else context.lineTo(x(point.seconds), y(point.semitones));
    }
    context.stroke();
  }
  context.lineWidth = 1;
  const name = (semitone: number) => noteOfFrequency(55 * 2 ** (semitone / 12))?.name ?? "?";
  return `${name(low)} at the bottom to ${name(high)} at the top, one line per semitone`;
}

// -- Exports ------------------------------------------------------------------

export { drawPitchBand };
