import { describe, expect, it } from "vitest";
import { type AlignedRuns, readAlignedRuns, withAlignedRuns } from "@/domain/alignment/aligned-runs";

describe("withAlignedRuns", () => {
  const previous: AlignedRuns = {
    L1: {
      word: { aligner: 0, given: [10, 12], fellBack: false },
      bg: { aligner: 0, given: [10, 13], fellBack: false },
    },
    L2: { word: { aligner: 0, given: [14, 16], fellBack: false } },
    L3: { word: { aligner: 0, given: [18, 20], fellBack: true } },
  };

  it("replaces only the tracks a run retimed, and forgets a line that took a linked line's timing", () => {
    const ran = new Map([["L1", { word: { given: [10.5, 12] as [number, number], fellBack: true } }]]);

    const next = withAlignedRuns(previous, ["L1", "L2"], ran, 1);

    expect(next).toEqual({
      L1: { word: { aligner: 1, given: [10.5, 12], fellBack: true }, bg: previous.L1.bg },
      L3: previous.L3,
    });
  });

  it("drops what a saved project holds that is not a run", () => {
    const saved = { L1: previous.L1, L2: { word: { aligner: 0, given: [14, "16"], fellBack: false } }, L3: "x" };

    expect(readAlignedRuns(saved)).toEqual({ L1: previous.L1 });
  });
});
