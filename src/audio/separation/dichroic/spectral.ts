import { createFft } from "@/audio/separation/dichroic/fft";

// Voc_FT's framing, as torch.stft / torch.istft with center=True, reflect padding and a periodic Hann window. The
// model sees the lowest `BINS` bins of a 512-frame chunk, laid out [bin][frame][L re, L im, R re, R im] (NHWC),
// and returns the vocals in the same layout.

// -- Constants ----------------------------------------------------------------

const N_FFT = 7680;
const HOP = 1024;
const FRAMES = 512;
const BINS = 2048;
const INPUT_SHAPE = [1, BINS, FRAMES, 4];
/** Samples per chunk: 512 frames, centered. */
const CHUNK_SAMPLES = HOP * (FRAMES - 1);
const PAD = N_FFT / 2;
/** Voc_FT's output gain, from its UVR configuration. */
const COMPENSATE = 1.021;

// -- State --------------------------------------------------------------------

const fft = createFft(N_FFT);
const re = new Float64Array(N_FFT);
const im = new Float64Array(N_FFT);

const window = new Float64Array(N_FFT);
for (let i = 0; i < N_FFT; i++) window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / N_FFT));

// Normalize the overlap, including the partial windows at both ends.
const envelope = new Float64Array(CHUNK_SAMPLES);
for (let j = 0; j < CHUNK_SAMPLES; j++) {
  const at = j + PAD;
  let sum = 0;
  for (let t = Math.max(0, Math.ceil((at - N_FFT + 1) / HOP)); t * HOP <= at && t < FRAMES; t++) {
    sum += window[at - t * HOP] ** 2;
  }
  envelope[j] = sum;
}

// -- Functions ----------------------------------------------------------------

function reflect(index: number, length: number): number {
  if (index < 0) return -index;
  if (index >= length) return 2 * (length - 1) - index;
  return index;
}

/**
 * The model input for one chunk of CHUNK_SAMPLES stereo samples. Both channels share one complex FFT
 * (left as the real part, right as the imaginary part) and are split apart by conjugate symmetry.
 */
function chunkSpectrum(left: Float32Array, right: Float32Array): Float32Array {
  const out = new Float32Array(BINS * FRAMES * 4);
  for (let t = 0; t < FRAMES; t++) {
    const start = t * HOP - PAD;
    for (let n = 0; n < N_FFT; n++) {
      const i = reflect(start + n, CHUNK_SAMPLES);
      re[n] = left[i] * window[n];
      im[n] = right[i] * window[n];
    }
    fft.forward(re, im);
    for (let k = 0; k < BINS; k++) {
      const mirror = k === 0 ? 0 : N_FFT - k;
      const ar = re[k];
      const ai = im[k];
      const cr = re[mirror];
      const ci = im[mirror];
      const at = (k * FRAMES + t) * 4;
      out[at] = (ar + cr) / 2;
      out[at + 1] = (ai - ci) / 2;
      out[at + 2] = (ai + ci) / 2;
      out[at + 3] = (cr - ar) / 2;
    }
  }
  return out;
}

/**
 * The stereo waveform of a vocal spectrum from the model, bins above `BINS` zero. Both channels share one inverse
 * FFT: left + i right is real-plus-imaginary, so its spectrum is X_L + i X_R, mirrored as conj(X_L) + i conj(X_R).
 */
function chunkWaveform(spectrum: Float32Array): [Float32Array, Float32Array] {
  const accLeft = new Float64Array(CHUNK_SAMPLES + 2 * PAD);
  const accRight = new Float64Array(CHUNK_SAMPLES + 2 * PAD);
  for (let t = 0; t < FRAMES; t++) {
    re.fill(0);
    im.fill(0);
    // Built conjugated, so the forward FFT computes the inverse: ifft(Y) = conj(fft(conj(Y))) / N.
    for (let k = 0; k < BINS; k++) {
      const at = (k * FRAMES + t) * 4;
      const lr = spectrum[at];
      const li = k === 0 ? 0 : spectrum[at + 1];
      const rr = spectrum[at + 2];
      const ri = k === 0 ? 0 : spectrum[at + 3];
      re[k] = lr - ri;
      im[k] = -(li + rr);
      if (k > 0) {
        re[N_FFT - k] = lr + ri;
        im[N_FFT - k] = li - rr;
      }
    }
    fft.forward(re, im);
    const offset = t * HOP;
    for (let n = 0; n < N_FFT; n++) {
      accLeft[offset + n] += (re[n] / N_FFT) * window[n];
      accRight[offset + n] += (-im[n] / N_FFT) * window[n];
    }
  }
  const left = new Float32Array(CHUNK_SAMPLES);
  const right = new Float32Array(CHUNK_SAMPLES);
  for (let j = 0; j < CHUNK_SAMPLES; j++) {
    const gain = COMPENSATE / envelope[j];
    left[j] = accLeft[j + PAD] * gain;
    right[j] = accRight[j + PAD] * gain;
  }
  return [left, right];
}

// -- Exports ------------------------------------------------------------------

export { CHUNK_SAMPLES, INPUT_SHAPE, chunkSpectrum, chunkWaveform };
