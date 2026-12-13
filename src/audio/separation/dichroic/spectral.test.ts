import { createFft } from "@/audio/separation/dichroic/fft";
import { CHUNK_SAMPLES, chunkSpectrum, chunkWaveform } from "@/audio/separation/dichroic/spectral";
import { describe, expect, it } from "vitest";

function relativeError(expected: ArrayLike<number>, actual: ArrayLike<number>, scale = 1, edge = 0): number {
  let err = 0;
  let ref = 0;
  for (let i = edge; i < expected.length - edge; i++) {
    err += (expected[i] * scale - actual[i]) ** 2;
    ref += (expected[i] * scale) ** 2;
  }
  return Math.sqrt(err / ref);
}

describe("dichroic spectral", () => {
  it("matches a direct DFT at every radix of Voc_FT's 7680-point size", () => {
    const n = 7680;
    const xr = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.37) + ((i * 7919) % 13) / 13);
    const xi = Float64Array.from({ length: n }, (_, i) => Math.cos(i * 0.11) - ((i * 104729) % 7) / 7);
    const expectedRe = new Float64Array(n);
    const expectedIm = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      let sr = 0;
      let si = 0;
      for (let j = 0; j < n; j++) {
        const angle = (-2 * Math.PI * ((k * j) % n)) / n;
        sr += xr[j] * Math.cos(angle) - xi[j] * Math.sin(angle);
        si += xr[j] * Math.sin(angle) + xi[j] * Math.cos(angle);
      }
      expectedRe[k] = sr;
      expectedIm[k] = si;
    }
    const out = createFft(n).forward(Float64Array.from(xr), Float64Array.from(xi));
    expect(relativeError(expectedRe, out.re)).toBeLessThan(1e-10);
    expect(relativeError(expectedIm, out.im)).toBeLessThan(1e-10);
  });

  it("round-trips stereo audio below the model's band, with Voc_FT's 1.021 gain", () => {
    const dimF = 2048;
    const left = Float32Array.from(
      { length: CHUNK_SAMPLES },
      (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / 44100),
    );
    const right = Float32Array.from(
      { length: CHUNK_SAMPLES },
      (_, i) => 0.3 * Math.sin((2 * Math.PI * 3150 * i) / 44100 + 1),
    );
    const [backLeft, backRight] = chunkWaveform(chunkSpectrum(left, right, dimF), dimF);
    // Reflect padding folds each tone at the chunk's ends, which puts energy above the band there, so those frames
    // lose a little. 7680 samples in, every frame is whole.
    expect(relativeError(left, backLeft, 1.021, 7680)).toBeLessThan(1e-5);
    expect(relativeError(right, backRight, 1.021, 7680)).toBeLessThan(1e-5);
  });
});
