import type { LyricLine } from "@braccato/insync/line";
import { drawnSyllables } from "@braccato/insync/line-drawn-track";
import type { PitchTrack } from "@/domain/pitch/track";
import { drawPitchBand } from "@/lib/mcp/timeline-image-pitch";
import { drawSpectrogram } from "@/lib/mcp/timeline-image-spectrum";

// One Timeline window as a picture for an agent: ruler, spectrogram, pitch
// lane, waveform, and the lyric and background word blocks, each numbered so
// the reply's legend can name it.

// -- Types --------------------------------------------------------------------

interface TimelineImageInput {
  from: number;
  to: number;
  width: number;
  samples: Float32Array;
  sampleRate: number;
  lines: readonly LyricLine[];
  splitChar: string;
  pitch: PitchTrack | null;
}

interface BlockLegend {
  n: number;
  lineId: string;
  syllableId: string;
  text: string;
  begin: number;
  end: number;
  part: "main" | "background";
}

interface Band {
  top: number;
  height: number;
}

// -- Constants ----------------------------------------------------------------

const SPECTRUM: Band = { top: 28, height: 200 };
const PITCH: Band = { top: 230, height: 110 };
const WAVE: Band = { top: 342, height: 48 };
const LANES: Record<BlockLegend["part"], Band> = {
  main: { top: 392, height: 46 },
  background: { top: 440, height: 30 },
};
const HEIGHT = 472;
const FONT = "12px sans-serif";
const SMALL_FONT = "10px sans-serif";

// -- Helpers ------------------------------------------------------------------

function ticks(span: number): { minor: number; major: number } {
  if (span <= 2) return { minor: 0.05, major: 0.25 };
  if (span <= 5) return { minor: 0.1, major: 0.5 };
  if (span <= 12) return { minor: 0.25, major: 1 };
  return { minor: 0.5, major: 2 };
}

function drawGrid(context: OffscreenCanvasRenderingContext2D, input: TimelineImageInput, x: (t: number) => number) {
  const { minor, major } = ticks(input.to - input.from);
  context.font = FONT;
  context.textBaseline = "top";
  for (let step = Math.ceil(input.from / minor); step * minor <= input.to; step++) {
    const time = Math.round(step * minor * 1000) / 1000;
    const isMajor = Math.abs(time / major - Math.round(time / major)) < 1e-6;
    const left = Math.round(x(time)) + 0.5;
    context.strokeStyle = isMajor ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.12)";
    context.beginPath();
    context.moveTo(left, isMajor ? 12 : 20);
    context.lineTo(left, HEIGHT);
    context.stroke();
    if (isMajor) {
      context.fillStyle = "#e8e8e8";
      context.fillText(`${time}s`, left + 3, 2);
    }
  }
}

function drawWave(context: OffscreenCanvasRenderingContext2D, input: TimelineImageInput) {
  const perColumn = input.samples.length / input.width;
  const middle = WAVE.top + WAVE.height / 2;
  context.strokeStyle = "#9fb4c8";
  context.beginPath();
  for (let column = 0; column < input.width; column++) {
    let low = 0;
    let high = 0;
    const end = Math.min(input.samples.length, Math.floor((column + 1) * perColumn));
    for (let i = Math.floor(column * perColumn); i < end; i++) {
      low = Math.min(low, input.samples[i]);
      high = Math.max(high, input.samples[i]);
    }
    context.moveTo(column + 0.5, middle - high * (WAVE.height / 2));
    context.lineTo(column + 0.5, middle - low * (WAVE.height / 2) + 1);
  }
  context.stroke();
}

function drawBlocks(
  context: OffscreenCanvasRenderingContext2D,
  input: TimelineImageInput,
  x: (t: number) => number,
): BlockLegend[] {
  const legend: BlockLegend[] = [];
  for (const line of input.lines) {
    for (const part of ["main", "background"] as const) {
      const lane = LANES[part];
      const words = drawnSyllables(line, part === "main" ? "main" : "bg", input.splitChar);
      for (const [index, word] of words.entries()) {
        if (word.end <= input.from || word.begin >= input.to) continue;
        const n = legend.length + 1;
        legend.push({
          n,
          lineId: line.id,
          syllableId: word.id,
          text: word.text,
          begin: word.begin,
          end: word.end,
          part,
        });
        const left = x(word.begin);
        const width = Math.max(2, x(word.end) - left);
        context.fillStyle = part === "main" ? "rgba(92,124,250,0.55)" : "rgba(250,176,5,0.5)";
        context.fillRect(left, lane.top, width, lane.height);
        context.strokeStyle = index === 0 ? "#ffffff" : "rgba(255,255,255,0.6)";
        context.lineWidth = index === 0 ? 2 : 1;
        context.strokeRect(left + 0.5, lane.top + 0.5, width - 1, lane.height - 1);
        context.save();
        context.beginPath();
        context.rect(left, lane.top, width, lane.height);
        context.clip();
        context.fillStyle = "#ffffff";
        context.textBaseline = "top";
        context.font = SMALL_FONT;
        context.fillText(`#${n}`, left + 3, lane.top + 3);
        context.font = FONT;
        context.fillText(word.text, left + 3, lane.top + lane.height - 16);
        context.restore();
      }
    }
  }
  context.lineWidth = 1;
  return legend;
}

// -- Functions ----------------------------------------------------------------

async function renderTimelineImage(
  input: TimelineImageInput,
): Promise<{ png: Blob; legend: BlockLegend[]; pitchScale: string }> {
  const canvas = new OffscreenCanvas(input.width, HEIGHT);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw offscreen.");
  const pixelsPerSecond = input.width / (input.to - input.from);
  const x = (time: number) => (time - input.from) * pixelsPerSecond;
  context.fillStyle = "#121212";
  context.fillRect(0, 0, input.width, HEIGHT);
  drawSpectrogram(context, input.samples, input.sampleRate, {
    top: SPECTRUM.top,
    width: input.width,
    height: SPECTRUM.height,
    pixelsPerSecond,
  });
  const pitchScale = drawPitchBand(context, input.pitch, input, { ...PITCH, width: input.width }, x);
  drawWave(context, input);
  const legend = drawBlocks(context, input, x);
  drawGrid(context, input, x);
  return { png: await canvas.convertToBlob({ type: "image/png" }), legend, pitchScale };
}

const IMAGE_LAYOUT = {
  height: HEIGHT,
  bands: [
    `0-${SPECTRUM.top}px: time ruler, song seconds`,
    `${SPECTRUM.top}-${PITCH.top}px: spectrogram (mel scale, 80 Hz at the bottom to 8 kHz at the top)`,
    `${PITCH.top}-${WAVE.top}px: sung pitch in cyan, on note lines named at the left`,
    `${WAVE.top}-${LANES.main.top}px: waveform`,
    `${LANES.main.top}-${LANES.background.top}px: lyric syllables (blue), labelled #n as in blocks; a white border starts a line`,
    `${LANES.background.top}-${HEIGHT}px: background vocal syllables (orange)`,
  ],
};

// -- Exports ------------------------------------------------------------------

export { IMAGE_LAYOUT, renderTimelineImage };
