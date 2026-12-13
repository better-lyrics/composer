import { CHUNK_SAMPLES, chunkSpectrum, chunkWaveform } from "@/audio/separation/dichroic/spectral";
import { log } from "@/audio/separation/worker-log";

// -- Types --------------------------------------------------------------------

interface DemixOptions {
  channels: Float32Array[];
  totalFrames: number;
  dimF: number;
  /** One chunk's spectrum through the model. */
  run: (spectrum: Float32Array) => Promise<Float32Array>;
  isCancelled: () => boolean;
  onProgress: (processed: number, total: number) => void;
}

interface Done {
  index: number;
  spectrum: Float32Array;
}

// -- Functions ----------------------------------------------------------------

// Chunks sit end to end with no overlap, as Dichroic's speed and quality were measured. The last one is padded like
// numpy's reflect (or with silence when it's under half a chunk), as in the reference demix.
function chunkOf(channel: Float32Array, start: number, length: number): Float32Array {
  if (length === CHUNK_SAMPLES) return channel.subarray(start, start + length);
  const part = new Float32Array(CHUNK_SAMPLES);
  part.set(channel.subarray(start, start + length));
  if (length > CHUNK_SAMPLES / 2 + 1) {
    for (let i = length; i < CHUNK_SAMPLES; i++) part[i] = part[2 * (length - 1) - i];
  }
  return part;
}

/**
 * The vocals of a stereo song, or null if cancelled. While the model runs one chunk, the CPU turns the previous
 * result back into audio and prepares the next spectrum, so on a GPU the 7680-point transforms cost no time.
 */
async function demixVocals(opts: DemixOptions): Promise<Float32Array[] | null> {
  const { channels, totalFrames, dimF } = opts;
  const total = Math.max(1, Math.ceil(totalFrames / CHUNK_SAMPLES));
  const vocals = [new Float32Array(totalFrames), new Float32Array(totalFrames)];
  const lengthOf = (index: number) => Math.min(CHUNK_SAMPLES, totalFrames - index * CHUNK_SAMPLES);
  let dspMs = 0;
  let waitMs = 0;
  const startedAt = performance.now();
  const timed = <T>(fn: () => T): T => {
    const t = performance.now();
    try {
      return fn();
    } finally {
      dspMs += performance.now() - t;
    }
  };
  const prepare = (index: number) =>
    timed(() => {
      const start = index * CHUNK_SAMPLES;
      const length = lengthOf(index);
      return chunkSpectrum(chunkOf(channels[0], start, length), chunkOf(channels[1], start, length), dimF);
    });
  const write = ({ index, spectrum }: Done) =>
    timed(() => {
      const length = lengthOf(index);
      const waveform = chunkWaveform(spectrum, dimF);
      for (let c = 0; c < 2; c++) vocals[c].set(waveform[c].subarray(0, length), index * CHUNK_SAMPLES);
    });

  let next: Float32Array | null = prepare(0);
  let pending: Done | null = null;
  for (let index = 0; next; index++) {
    if (opts.isCancelled()) return null;
    const running = opts.run(next);
    // A failure surfaces at the await below; this keeps it from also being reported as unhandled meanwhile.
    running.catch(() => {});
    // LiteRT copies the input and submits the GPU work a few awaits into run(); without a yield here the transforms
    // below would hold it back, and the GPU would sit idle while they ran.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (pending) write(pending);
    next = index + 1 < total ? prepare(index + 1) : null;
    const waitStart = performance.now();
    pending = { index, spectrum: await running };
    waitMs += performance.now() - waitStart;
    opts.onProgress(index + 1, total);
  }
  if (pending) write(pending);

  const sec = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
  log(
    `separated ${total} chunks in ${sec(performance.now() - startedAt)}: STFT and iSTFT ${sec(dspMs)}, ` +
      `waiting on the model ${sec(waitMs)}`,
  );
  return vocals;
}

// -- Exports ------------------------------------------------------------------

export { demixVocals };
