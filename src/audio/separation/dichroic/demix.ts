import { CHUNK_SAMPLES, chunkSpectrum, chunkWaveform } from "@/audio/separation/dichroic/spectral";

interface DemixOptions {
  channels: Float32Array[];
  totalFrames: number;
  run: (spectrum: Float32Array) => Promise<Float32Array>;
  isCancelled: () => boolean;
  onProgress: (processed: number, total: number) => void;
}

// Dichroic reflects a long tail and zero-pads one too short to reflect just once.
function chunkOf(channel: Float32Array, start: number): Float32Array {
  const samples = channel.subarray(start, start + CHUNK_SAMPLES);
  if (samples.length === CHUNK_SAMPLES) return samples;
  const padded = new Float32Array(CHUNK_SAMPLES);
  padded.set(samples);
  if (samples.length > CHUNK_SAMPLES / 2 + 1) {
    for (let i = samples.length; i < CHUNK_SAMPLES; i++) padded[i] = samples[2 * (samples.length - 1) - i];
  }
  return padded;
}

async function demixVocals(opts: DemixOptions): Promise<Float32Array[] | null> {
  const { channels, totalFrames } = opts;
  const total = Math.ceil(totalFrames / CHUNK_SAMPLES);
  const vocals = [new Float32Array(totalFrames), new Float32Array(totalFrames)];
  const prepare = (start: number) => chunkSpectrum(chunkOf(channels[0], start), chunkOf(channels[1], start));
  const write = (start: number, spectrum: Float32Array) => {
    const waveform = chunkWaveform(spectrum);
    const length = Math.min(CHUNK_SAMPLES, totalFrames - start);
    for (let c = 0; c < 2; c++) vocals[c].set(waveform[c].subarray(0, length), start);
  };

  // Yield so LiteRT can submit the GPU work before the transforms on either side of it.
  let next = prepare(0);
  let previous: Float32Array | undefined;
  for (let index = 0; index < total; index++) {
    if (opts.isCancelled()) return null;
    const start = index * CHUNK_SAMPLES;
    const [output] = await Promise.all([
      opts.run(next),
      new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => {
        if (opts.isCancelled()) return;
        if (previous) write(start - CHUNK_SAMPLES, previous);
        if (index + 1 < total) next = prepare(start + CHUNK_SAMPLES);
      }),
    ]);
    if (opts.isCancelled()) return null;
    previous = output;
    opts.onProgress(index + 1, total);
  }
  if (previous) write((total - 1) * CHUNK_SAMPLES, previous);
  return vocals;
}

export { demixVocals };
