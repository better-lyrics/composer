import { analyseChunk } from "@/audio/spectrum/analyse-chunk";
import { stftFrameCount } from "@/audio/separation/stft";
import { CHUNK_FRAMES, chunkCount } from "@/domain/spectrum/chunk-order";
import { rowBinTable } from "@/domain/spectrum/frequency-scale";
import { SPECTRUM_CONTRAST } from "@/domain/spectrum/settings";
import { TILE_WIDTH } from "@/domain/spectrum/tile-key";
import { renderTile } from "@/views/timeline/spectrum/render-tile";
import type { SpectrumSessionState } from "@/views/timeline/spectrum/spectrum-session";
import { resolveSpectrumPalette } from "@/views/timeline/spectrum/theme-palette";

// The Timeline's spectrogram for one window, analysed and drawn by the same
// code as the Spectrum band, with the band's default look: mel scale, voice
// range, heat palette.

// -- Constants ----------------------------------------------------------------

// 32 ms windows every 8 ms at 16 kHz: fine enough in time to see syllable edges.
const FFT_SIZE = 512;
const HOP = 128;

// -- Functions ----------------------------------------------------------------

function windowSession(samples: Float32Array, sampleRate: number): SpectrumSessionState {
  const framing = { fftSize: FFT_SIZE, hop: HOP };
  const frames = stftFrameCount(samples.length, true, framing);
  const bins = FFT_SIZE / 2 + 1;
  const chunks = chunkCount(frames);
  const magnitude = new Uint8Array(frames * bins);
  const phaseChange = new Uint8Array(frames * bins);
  for (let chunk = 0; chunk < chunks; chunk++) {
    const analysed = analyseChunk(samples, FFT_SIZE, HOP, chunk, false);
    magnitude.set(analysed.magnitude, chunk * CHUNK_FRAMES * bins);
    phaseChange.set(analysed.phaseChange, chunk * CHUNK_FRAMES * bins);
  }
  return {
    generation: 0,
    source: "vocals",
    fftSize: FFT_SIZE,
    hop: HOP,
    sampleRate,
    frames,
    bins,
    magnitude,
    phaseChange,
    rawPhase: null,
    chunkReady: new Uint8Array(chunks).fill(1),
    rawReady: null,
    readyChunks: chunks,
    rawChunks: 0,
    status: "ready",
    error: null,
  };
}

/** Draws the spectrogram of `samples` (which start at the window's left edge) into the band. */
function drawSpectrogram(
  context: OffscreenCanvasRenderingContext2D,
  samples: Float32Array,
  sampleRate: number,
  band: { top: number; width: number; height: number; pixelsPerSecond: number },
): void {
  const session = windowSession(samples, sampleRate);
  const table = rowBinTable("mel", "voice", band.height, FFT_SIZE, sampleRate);
  const { lookup } = resolveSpectrumPalette("heat");
  for (let index = 0; index * TILE_WIDTH < band.width; index++) {
    const tile = renderTile({
      session,
      table,
      lookup,
      palette: "heat",
      phase: "change",
      contrastDb: SPECTRUM_CONTRAST.default,
      pixelsPerSecond: band.pixelsPerSecond,
      pixelRatio: 1,
      heightPx: band.height,
      index,
    });
    context.drawImage(tile.canvas, index * TILE_WIDTH, band.top);
  }
}

// -- Exports ------------------------------------------------------------------

export { drawSpectrogram };
