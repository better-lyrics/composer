import { stereoChannels } from "@/audio/stereo-downmix";
import { describe, expect, it } from "vitest";

describe("stereoChannels", () => {
  it("regression: keeps the centre channel of a 5.1 mix, where the vocals are", () => {
    const silent = () => new Float32Array(1);
    const [left, right] = stereoChannels([silent(), silent(), new Float32Array([0.5]), silent(), silent(), silent()]);
    expect(left[0]).toBeCloseTo(0.3536, 3);
    expect(right[0]).toBeCloseTo(0.3536, 3);
  });
});
