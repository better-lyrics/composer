import { describe, expect, it } from "vitest";
import { wsolaStretch } from "@/audio/wsola-stretch";

const SAMPLE_RATE = 16_000;

function tone(hz: number, seconds: number): Float32Array {
  return Float32Array.from({ length: SAMPLE_RATE * seconds }, (_, i) => Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE));
}

function frequencyOf(samples: Float32Array): number {
  let crossings = 0;
  for (let i = 1; i < samples.length; i++) if (samples[i - 1] < 0 && samples[i] >= 0) crossings++;
  return crossings / (samples.length / SAMPLE_RATE);
}

function peak(samples: Float32Array): number {
  return samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
}

describe("wsolaStretch", () => {
  it("slows a clip to the requested length without changing its pitch or fading its edges", () => {
    const input = tone(440, 1);

    const slowed = wsolaStretch(input, SAMPLE_RATE, 0.5);
    const middle = slowed.subarray(SAMPLE_RATE / 2, SAMPLE_RATE * 1.5);

    expect(slowed.length).toBe(SAMPLE_RATE * 2);
    expect(frequencyOf(middle)).toBeCloseTo(440, -1);
    expect(peak(slowed.subarray(0, SAMPLE_RATE / 100))).toBeGreaterThan(0.9);
    expect(peak(slowed.subarray(-SAMPLE_RATE / 100))).toBeGreaterThan(0.9);
  });

  it("keeps a sound at its slowed time, so cue clicks land on it", () => {
    const input = new Float32Array(SAMPLE_RATE);
    input.set(tone(440, 0.02), SAMPLE_RATE / 2);

    const slowed = wsolaStretch(input, SAMPLE_RATE, 0.5);
    const loudest = slowed.reduce((best, sample, i) => (Math.abs(sample) > Math.abs(slowed[best]) ? i : best), 0);

    expect(loudest / SAMPLE_RATE).toBeGreaterThan(1);
    expect(loudest / SAMPLE_RATE).toBeLessThan(1.045);
  });
});
