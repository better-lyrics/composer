import type { ResolvedAddress } from "@braccato/insync/selection-resolve";
import { describe, expect, it } from "vitest";
import { createLine } from "@/test/factories";
import { findBoundaryTarget, findWordsAtTime, pickNextWordAtPlayhead } from "@/views/timeline/word-at-playhead";

describe("findWordsAtTime", () => {
  it("returns empty when nothing overlaps the time", () => {
    const lines = [createLine({ words: [{ text: "a", begin: 0, end: 1 }] })];
    expect(findWordsAtTime(lines, 5)).toEqual([]);
  });

  it("treats begin as inclusive and end as exclusive", () => {
    const lines = [createLine({ words: [{ text: "a", begin: 1, end: 2 }] })];
    expect(findWordsAtTime(lines, 1)).toHaveLength(1);
    expect(findWordsAtTime(lines, 2)).toEqual([]);
    expect(findWordsAtTime(lines, 1.999)).toHaveLength(1);
  });

  it("returns a main word and an overlapping background word, main first", () => {
    const line = createLine({
      id: "line-a",
      words: [{ text: "main", begin: 0, end: 2 }],
      backgroundWords: [{ text: "bg", begin: 0.5, end: 1.5 }],
    });
    const matches = findWordsAtTime([line], 1);
    expect(matches).toMatchObject([
      { lineId: "line-a", lineIndex: 0, wordIndex: 0, type: "word" },
      { lineId: "line-a", lineIndex: 0, wordIndex: 0, type: "bg" },
    ]);
  });

  it("returns overlapping words from multiple lines in line order", () => {
    const lineOne = createLine({ id: "line-1", words: [{ text: "one", begin: 0, end: 3 }] });
    const lineTwo = createLine({ id: "line-2", words: [{ text: "two", begin: 1, end: 4 }] });
    const matches = findWordsAtTime([lineOne, lineTwo], 2);
    expect(matches).toMatchObject([
      { lineId: "line-1", lineIndex: 0, wordIndex: 0, type: "word" },
      { lineId: "line-2", lineIndex: 1, wordIndex: 0, type: "word" },
    ]);
  });
});

describe("pickNextWordAtPlayhead", () => {
  const matchA: ResolvedAddress = { lineId: "line-1", lineIndex: 0, wordIndex: 0, type: "word", syllableId: "one" };
  const matchB: ResolvedAddress = { lineId: "line-1", lineIndex: 0, wordIndex: 0, type: "bg", syllableId: "echo" };
  const matchC: ResolvedAddress = { lineId: "line-2", lineIndex: 1, wordIndex: 0, type: "word", syllableId: "two" };

  it("returns null when matches are empty", () => {
    expect(pickNextWordAtPlayhead([], [matchA])).toBeNull();
  });

  it("returns the first match when nothing is selected", () => {
    expect(pickNextWordAtPlayhead([matchA, matchB], [])).toEqual(matchA);
  });

  it("advances to the next match when the current selection is one of the matches", () => {
    expect(pickNextWordAtPlayhead([matchA, matchB, matchC], [matchA])).toEqual(matchB);
  });

  it("wraps from the last match back to the first", () => {
    expect(pickNextWordAtPlayhead([matchA, matchB, matchC], [matchC])).toEqual(matchA);
  });

  it("falls back to the first match when more than one word is selected", () => {
    expect(pickNextWordAtPlayhead([matchA, matchB, matchC], [matchA, matchB])).toEqual(matchA);
  });

  it("falls back to the first match when the selection is not among the matches", () => {
    const outsider: ResolvedAddress = { lineId: "line-9", lineIndex: 8, wordIndex: 3, type: "word", syllableId: "far" };
    expect(pickNextWordAtPlayhead([matchA, matchB, matchC], [outsider])).toEqual(matchA);
  });
});

describe("findBoundaryTarget", () => {
  it("regression: step timing never picks an unselected background word", () => {
    const lines = [
      createLine({
        id: "bg",
        text: "hold",
        words: [{ text: "hold", begin: 1, end: 2 }],
        backgroundWords: [{ text: "ooh", begin: 2.5, end: 4 }],
      }),
    ];
    expect(findBoundaryTarget(lines, 3, "end", null, true)).toMatchObject({
      lineId: "bg",
      lineIndex: 0,
      wordIndex: 0,
      type: "word",
    });
  });

  const gappedLine = () =>
    createLine({
      id: "gapped",
      text: "done gave",
      words: [
        { text: "done", sep: " ", begin: 1, end: 2 },
        { text: "gave", begin: 3, end: 4 },
      ],
    });

  it("prefers the word under the playhead over any neighbour, on both edges", () => {
    const lines = [gappedLine()];
    const inside = { lineId: "gapped", lineIndex: 0, wordIndex: 0, type: "word" as const };
    expect(findBoundaryTarget(lines, 1.5, "begin")).toMatchObject(inside);
    expect(findBoundaryTarget(lines, 1.5, "end")).toMatchObject(inside);
  });

  it("reaches forward to the word starting after the playhead on the begin edge", () => {
    expect(findBoundaryTarget([gappedLine()], 2.5, "begin")).toMatchObject({
      lineId: "gapped",
      lineIndex: 0,
      wordIndex: 1,
      type: "word",
    });
  });

  it("reaches back to the word ending before the playhead on the end edge", () => {
    expect(findBoundaryTarget([gappedLine()], 2.5, "end")).toMatchObject({
      lineId: "gapped",
      lineIndex: 0,
      wordIndex: 0,
      type: "word",
    });
  });

  it("picks the nearest word in time rather than the earliest line", () => {
    const far = createLine({ id: "far", words: [{ text: "far", begin: 9, end: 10 }] });
    const near = createLine({ id: "near", words: [{ text: "near", begin: 5, end: 6 }] });
    expect(findBoundaryTarget([far, near], 4, "begin")).toMatchObject({
      lineId: "near",
      lineIndex: 1,
      wordIndex: 0,
      type: "word",
    });
  });

  it("lets a background word win when it is the nearest across the gap", () => {
    const line = createLine({
      id: "mixed",
      text: "lead",
      words: [{ text: "lead", begin: 6, end: 7 }],
      backgroundText: "ooh",
      backgroundWords: [{ text: "ooh", begin: 5, end: 5.5 }],
    });
    expect(findBoundaryTarget([line], 4, "begin")).toMatchObject({
      lineId: "mixed",
      lineIndex: 0,
      wordIndex: 0,
      type: "bg",
    });
  });

  describe("edge cases", () => {
    it("returns null for an empty timeline on both edges", () => {
      expect(findBoundaryTarget([], 1, "begin")).toBeNull();
      expect(findBoundaryTarget([], 1, "end")).toBeNull();
    });

    it("ignores lines that carry no timed words", () => {
      const untimed = createLine({ id: "untimed", text: "no timing" });
      expect(findBoundaryTarget([untimed], 1, "begin")).toBeNull();
      expect(findBoundaryTarget([untimed], 1, "end")).toBeNull();
    });

    it("has nothing to pull back when the playhead sits past every word", () => {
      const lines = [gappedLine()];
      expect(findBoundaryTarget(lines, 8, "begin")).toBeNull();
      expect(findBoundaryTarget(lines, 8, "end")).toMatchObject({
        lineId: "gapped",
        lineIndex: 0,
        wordIndex: 1,
        type: "word",
      });
    });

    it("has nothing to push forward when the playhead sits before every word", () => {
      const lines = [gappedLine()];
      expect(findBoundaryTarget(lines, 0.5, "end")).toBeNull();
      expect(findBoundaryTarget(lines, 0.5, "begin")).toMatchObject({
        lineId: "gapped",
        lineIndex: 0,
        wordIndex: 0,
        type: "word",
      });
    });

    it("treats a playhead resting exactly on a word's end as outside that word", () => {
      const lines = [gappedLine()];
      expect(findBoundaryTarget(lines, 2, "end")).toMatchObject({
        lineId: "gapped",
        lineIndex: 0,
        wordIndex: 0,
        type: "word",
      });
      expect(findBoundaryTarget(lines, 2, "begin")).toMatchObject({
        lineId: "gapped",
        lineIndex: 0,
        wordIndex: 1,
        type: "word",
      });
    });

    it("keeps the begin edge on the word the playhead starts", () => {
      expect(findBoundaryTarget([gappedLine()], 3, "begin")).toMatchObject({
        lineId: "gapped",
        lineIndex: 0,
        wordIndex: 1,
        type: "word",
      });
    });

    it("sends the end edge back a word when the playhead rests on a word's begin", () => {
      expect(findBoundaryTarget([gappedLine()], 3, "end")).toMatchObject({
        lineId: "gapped",
        lineIndex: 0,
        wordIndex: 0,
        type: "word",
      });
    });

    it("hands each edge its own side of a flush seam", () => {
      const flush = createLine({
        id: "flush",
        text: "a b",
        words: [
          { text: "a", sep: " ", begin: 1, end: 2 },
          { text: "b", begin: 2, end: 3 },
        ],
      });
      expect(findBoundaryTarget([flush], 2, "end")?.wordIndex).toBe(0);
      expect(findBoundaryTarget([flush], 2, "begin")?.wordIndex).toBe(1);
    });
  });

  describe("invariants", () => {
    it("breaks a tie on equal distance by scan order", () => {
      const first = createLine({ id: "first", words: [{ text: "a", begin: 3, end: 4 }] });
      const second = createLine({ id: "second", words: [{ text: "b", begin: 3, end: 4 }] });
      expect(findBoundaryTarget([first, second], 2, "begin")).toMatchObject({
        lineId: "first",
        lineIndex: 0,
        wordIndex: 0,
        type: "word",
      });
    });

    it("never reaches across a word that already lies between the playhead and the candidate", () => {
      const line = createLine({
        id: "three",
        text: "a b c",
        words: [
          { text: "a", sep: " ", begin: 0, end: 1 },
          { text: "b", sep: " ", begin: 2, end: 3 },
          { text: "c", begin: 4, end: 5 },
        ],
      });
      expect(findBoundaryTarget([line], 1.5, "begin")?.wordIndex).toBe(1);
      expect(findBoundaryTarget([line], 3.5, "end")?.wordIndex).toBe(1);
    });

    it("prefers a word spanning the playhead over one that merely ends on it", () => {
      const ending = createLine({ id: "ending", words: [{ text: "x", begin: 1, end: 2 }] });
      const spanning = createLine({ id: "spanning", words: [{ text: "y", begin: 1.5, end: 2.5 }] });
      expect(findBoundaryTarget([ending, spanning], 2, "end")).toMatchObject({
        lineId: "spanning",
        lineIndex: 1,
        wordIndex: 0,
        type: "word",
      });
    });

    it("leaves the input lines untouched", () => {
      const lines = [gappedLine()];
      const snapshot = structuredClone(lines);
      findBoundaryTarget(lines, 2.5, "begin");
      findBoundaryTarget(lines, 2.5, "end");
      expect(lines).toEqual(snapshot);
    });
  });
});

describe("group focus", () => {
  const chorus = (id: string, instanceIdx: number, begin: number) =>
    createLine({ id, groupId: "g1", instanceIdx, templateLineIdx: 0, words: [{ text: "go", begin, end: begin + 1 }] });
  const verse = createLine({ id: "verse", words: [{ text: "verse", begin: 2, end: 3 }] });
  const lines = [chorus("c0", 0, 0), verse, chorus("c1", 1, 10)];
  const focusOnSecond = { groupId: "g1", hearInstanceIdx: 1 };

  it("finds only words of the focused instance at the playhead", () => {
    expect(findWordsAtTime(lines, 0.5, focusOnSecond)).toEqual([]);
    expect(findWordsAtTime(lines, 10.5, focusOnSecond)).toMatchObject([
      { lineId: "c1", lineIndex: 2, wordIndex: 0, type: "word" },
    ]);
  });

  it("reaches only words of the focused instance across a gap", () => {
    expect(findBoundaryTarget(lines, 1.5, "begin", focusOnSecond)).toMatchObject({
      lineId: "c1",
      lineIndex: 2,
      wordIndex: 0,
      type: "word",
    });
    expect(findBoundaryTarget(lines, 5, "end", focusOnSecond)).toBeNull();
  });

  it("does not claim a hidden word that contains the playhead", () => {
    expect(findBoundaryTarget(lines, 2.5, "begin", focusOnSecond)?.lineId).toBe("c1");
  });

  describe("edge cases", () => {
    it("behaves as without focus when the focus is null", () => {
      expect(findWordsAtTime(lines, 2.5, null)).toEqual(findWordsAtTime(lines, 2.5));
      expect(findBoundaryTarget(lines, 1.5, "begin", null)).toEqual(findBoundaryTarget(lines, 1.5, "begin"));
    });
  });

  describe("invariants", () => {
    it("keeps each match's index into the whole song", () => {
      for (const match of findWordsAtTime(lines, 10.5, focusOnSecond)) {
        expect(lines[match.lineIndex].id).toBe(match.lineId);
      }
    });
  });
});
