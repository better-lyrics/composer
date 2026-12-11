import { describe, expect, it } from "vitest";
import { planSyllableEdits } from "@/domain/mcp/syllable-edits";

const WORDS = [
  { id: "a", begin: 10, end: 10.4 },
  { id: "b", begin: 10.4, end: 10.9 },
  { id: "c", begin: 11.2, end: 11.8 },
];
const LIMITS = { minDuration: 0.05, songEnd: 200 };

describe("planSyllableEdits", () => {
  it("moves a shared boundary in either direction whatever order the two edges are given in", () => {
    const later = planSyllableEdits(
      WORDS,
      [
        { syllableId: "b", begin: 10.6 },
        { syllableId: "a", end: 10.6 },
      ],
      LIMITS,
    );
    const earlier = planSyllableEdits(
      WORDS,
      [
        { syllableId: "a", end: 10.2 },
        { syllableId: "b", begin: 10.2 },
      ],
      LIMITS,
    );

    expect(later).toEqual({
      ok: true,
      words: [
        { index: 0, begin: 10, end: 10.6 },
        { index: 1, begin: 10.6, end: 10.9 },
      ],
    });
    expect(earlier).toEqual({
      ok: true,
      words: [
        { index: 0, begin: 10, end: 10.2 },
        { index: 1, begin: 10.2, end: 10.9 },
      ],
    });
  });

  it("moves a flush boundary from one edit, carrying the neighbour's touching edge with it", () => {
    const later = planSyllableEdits(WORDS, [{ syllableId: "a", boundary: { edge: "end", to: 10.6 } }], LIMITS);
    const apart = planSyllableEdits(WORDS, [{ syllableId: "c", boundary: { edge: "begin", to: 11 } }], LIMITS);

    expect(later).toEqual({
      ok: true,
      words: [
        { index: 0, begin: 10, end: 10.6 },
        { index: 1, begin: 10.6, end: 10.9 },
      ],
    });
    expect(apart).toEqual({ ok: true, words: [{ index: 2, begin: 11, end: 11.8 }] });
  });

  it("regression: a short syllable the edit leaves alone never blocks an edit to another one", () => {
    const short = [...WORDS, { id: "d", begin: 11.8, end: 11.82 }];

    expect(planSyllableEdits(short, [{ syllableId: "a", begin: 9.9 }], LIMITS)).toEqual({
      ok: true,
      words: [{ index: 0, begin: 9.9, end: 10.4 }],
    });
  });

  it("refuses an edit that overlaps a neighbour instead of clamping it, naming both syllables", () => {
    const result = planSyllableEdits(WORDS, [{ syllableId: "a", end: 10.6 }], LIMITS);

    expect(result).toEqual({ ok: false, error: expect.stringMatching(/a.*overlaps.*b/) });
  });

  it("regression: an edge sent back as get_lines rounds it lands on its neighbour's stored edge", () => {
    const stored = [
      { id: "a", begin: 59.8, end: 60.239911263138055 },
      { id: "b", begin: 60.239911263138055, end: 60.7 },
    ];

    const plan = planSyllableEdits(stored, [{ syllableId: "a", begin: 59.9, end: 60.24 }], LIMITS);

    expect(plan).toEqual({ ok: true, words: [{ index: 0, begin: 59.9, end: 60.239911263138055 }] });
  });
});
