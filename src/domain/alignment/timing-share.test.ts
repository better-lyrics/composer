import { describe, expect, it } from "vitest";
import { fingerprintSpans, timingFingerprint } from "@/domain/alignment/fingerprint";
import { timingShareLines } from "@/domain/alignment/timing-share";
import { createLine } from "@/test/factories";

describe("timingShareLines", () => {
  it("pairs what auto-align gave a line, and was given, with the timing the user fixed it to", () => {
    const [first, ...rest] = [
      { text: "Is ", begin: 12.41, end: 12.77 },
      { text: "this ", begin: 12.77, end: 13.02 },
      { text: "real", begin: 13.02, end: 13.9 },
    ];
    const backgroundWords = [{ text: "(real)", begin: 14.005, end: 14.5 }];
    const aligned = createLine({ id: "L1", text: "Is this real", words: [first, ...rest], backgroundWords });
    const fixed = createLine({
      id: "L1",
      text: "Is this real",
      words: [{ ...first, begin: 12.3 }, ...rest],
      backgroundWords,
    });
    const tapped = createLine({ id: "L2", text: "Tapped", begin: 20, end: 21 });

    const run = { aligner: 0, given: [12.2, 14] as [number, number], fellBack: false };
    const review = {
      alignedTimings: { L1: timingFingerprint(aligned) },
      alignedRuns: { L1: { word: run } },
      agentTimings: {},
    };

    const lines = timingShareLines([fixed, tapped], review, []);

    expect(lines).toEqual([
      {
        state: "f",
        text: "Is this real",
        aligned: {
          word: [
            [12.41, 12.77],
            [12.77, 13.02],
            [13.02, 13.9],
          ],
          bg: [[14.005, 14.5]],
        },
        runs: { word: run, bg: null },
        final: {
          word: [
            { text: "Is ", begin: 12.3, end: 12.77 },
            { text: "this ", begin: 12.77, end: 13.02 },
            { text: "real", begin: 13.02, end: 13.9 },
          ],
          bg: [{ text: "(real)", begin: 14.005, end: 14.5 }],
        },
      },
      {
        state: "h",
        text: "Tapped",
        aligned: null,
        runs: { word: null, bg: null },
        final: { word: [{ text: "Tapped", begin: 20, end: 21 }], bg: [] },
      },
    ]);
  });

  it("regression: reads the aligned spans of an edited line kept from a project saved before format 4", () => {
    expect(fingerprintSpans("12.410-12.770,12.770-13.020|14.005-14.500")).toEqual({
      word: [
        [12.41, 12.77],
        [12.77, 13.02],
      ],
      bg: [[14.005, 14.5]],
    });
  });
});
