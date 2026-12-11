// A mono clip played slower without changing its pitch, by waveform-similarity
// overlap-add (WSOLA): windowed frames of the input are laid down at a fixed
// hop, each taken from near where the slower clock says it should come from,
// shifted to the spot whose waveform best continues the previous frame.
// It runs on the main thread in one pass, so an offline render never needs an
// AudioWorklet: Chrome keeps an offline context's worklet alive for the life of
// the tab, and stops starting new ones after about 125.

// -- Constants ----------------------------------------------------------------

const FRAME_SECONDS = 0.04;
const SEEK_SECONDS = 0.01;

// -- Functions ----------------------------------------------------------------

function hann(size: number): Float32Array {
  // Periodic Hann: copies overlapping by half a frame sum to exactly 1.
  return Float32Array.from({ length: size }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / size));
}

// Where between `low` and `high` the input best continues the waveform that starts at `natural`.
function bestOffset(
  input: Float32Array,
  natural: number,
  range: { low: number; high: number },
  overlap: number,
): number {
  let best = range.low;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let candidate = range.low; candidate <= range.high; candidate++) {
    let score = 0;
    for (let i = 0; i < overlap; i += 2) score += input[candidate + i] * input[natural + i];
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/** `rate` below 1 slows the clip: the result is `length / rate` samples long, at the same pitch. */
function wsolaStretch(input: Float32Array, sampleRate: number, rate: number): Float32Array {
  const length = Math.ceil(input.length / rate);
  const frame = Math.max(2, Math.round(FRAME_SECONDS * sampleRate) & ~1);
  const hop = frame / 2;
  const seek = Math.round(SEEK_SECONDS * sampleRate);
  const window = hann(frame);
  // Frames start half a frame early, so the overlapping windows already sum to 1 at the clip's first sample.
  const padded = new Float32Array(hop + input.length + frame);
  padded.set(input, hop);
  const output = new Float32Array(hop + length + frame);
  // No frame reads past the input's end, or the slowed clip would fade into the padding.
  const lastOffset = Math.max(0, hop + input.length - frame);
  let previous = 0;
  for (let at = 0; at < hop + length; at += hop) {
    // The frame laid at `at` is centred on output sample `at`, so it comes from around input sample `at * rate`.
    const nominal = Math.min(lastOffset, Math.round(at * rate));
    const offset =
      at === 0
        ? nominal
        : bestOffset(
            padded,
            Math.min(previous + hop, padded.length - hop),
            { low: Math.max(0, nominal - seek), high: Math.min(lastOffset, nominal + seek) },
            hop,
          );
    for (let i = 0; i < frame; i++) output[at + i] += padded[offset + i] * window[i];
    previous = offset;
  }
  return output.slice(hop, hop + length);
}

// -- Exports ------------------------------------------------------------------

export { wsolaStretch };
