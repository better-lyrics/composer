import type { LineUpdate, LyricLine } from "@braccato/insync/line";
import { backgroundText } from "@braccato/insync/line-text";
import { backgroundTrack, roleWords } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { bgWordBoundaryEdit, bgWordRetimeEdit } from "@braccato/insync/timing-bg-word-ops";
import type { BoundaryEdge } from "@braccato/insync/word-boundary";
import { describe, expect, it } from "vitest";
import { createLine } from "@/test/factories";
import { patchOf, updatedLine } from "@/test/field-updates";
import { bgOps, makeLine, retimeInto, wordsOps } from "@/test/word-timing-harness";

describe("createWordTimingOps: setBoundary", () => {
  interface BoundaryCase {
    wordIdx: number;
    edge: BoundaryEdge;
    time: number;
    rolling: boolean;
    syllablesFollowRolling?: boolean;
    minDuration?: number;
    duration?: number;
    line?: LyricLine;
  }

  function run(boundaryCase: BoundaryCase) {
    const edit = wordsOps.boundaryEdit({
      line: boundaryCase.line ?? makeLine(),
      wordIdx: boundaryCase.wordIdx,
      edge: boundaryCase.edge,
      splitChar: DEFAULT_SPLIT_CHARACTER,
      time: boundaryCase.time,
      minDuration: boundaryCase.minDuration ?? 0.05,
      rolling: boundaryCase.rolling,
      syllablesFollowRolling: boundaryCase.syllablesFollowRolling ?? false,
      ...(boundaryCase.duration !== undefined ? { range: { min: 0, max: boundaryCase.duration } } : {}),
    });
    const calls = edit ? [edit] : [];
    return { calls, words: roleWords(updatedLine(calls[0]?.updates), "main") ?? [] };
  }

  const gappedLine = () =>
    createLine({
      text: "a b",
      words: [
        { text: "a", begin: 0, end: 1 },
        { text: "b", begin: 1.5, end: 2.5 },
      ],
    });

  describe("syllables follow rolling edit", () => {
    const syllableLine = () =>
      createLine({
        text: "ever",
        words: [
          { text: "ev", begin: 0, end: 1 },
          { text: "er", begin: 1, end: 2 },
        ],
      });

    it("moves only the target syllable when rolling is off", () => {
      const { words } = run({
        line: syllableLine(),
        wordIdx: 1,
        edge: "begin",
        time: 1.5,
        rolling: false,
        syllablesFollowRolling: true,
      });
      expect(words[1].begin).toBe(1.5);
      expect(words[0]).toEqual({ text: "ev", sep: "", begin: 0, end: 1, joinsNext: true });
    });

    it("rolls the neighbouring syllable when rolling is on", () => {
      const { words } = run({
        line: syllableLine(),
        wordIdx: 0,
        edge: "end",
        time: 1.5,
        rolling: true,
        syllablesFollowRolling: true,
      });
      expect(words[0].end).toBe(1.5);
      expect(words[1].begin).toBe(1.5);
    });

    it("regression: rolls the neighbouring syllable without rolling while the setting is off", () => {
      const { words } = run({ line: syllableLine(), wordIdx: 1, edge: "begin", time: 1.5, rolling: false });
      expect(words[1].begin).toBe(1.5);
      expect(words[0].end).toBe(1.5);
    });
  });

  it("moves only the target word when rolling is off", () => {
    const { words } = run({ wordIdx: 1, edge: "begin", time: 1.5, rolling: false });
    expect(words[1].begin).toBe(1.5);
    expect(words[0]).toEqual({ text: "a", sep: " ", begin: 0, end: 1, joinsNext: false });
  });

  it("drags the previous word's end along a flush begin boundary when rolling", () => {
    const { words } = run({ wordIdx: 1, edge: "begin", time: 1.5, rolling: true });
    expect(words[1].begin).toBe(1.5);
    expect(words[0].end).toBe(1.5);
  });

  it("drags the next word's begin along a flush end boundary when rolling", () => {
    const { words } = run({ wordIdx: 1, edge: "end", time: 1.5, rolling: true });
    expect(words[1].end).toBe(1.5);
    expect(words[2].begin).toBe(1.5);
  });

  it("leaves the neighbour alone across a gap, even when rolling", () => {
    const fromBegin = run({ line: gappedLine(), wordIdx: 1, edge: "begin", time: 1.2, rolling: true });
    expect(fromBegin.words[1].begin).toBe(1.2);
    expect(fromBegin.words[0].end).toBe(1);
    const fromEnd = run({ line: gappedLine(), wordIdx: 0, edge: "end", time: 1.3, rolling: true });
    expect(fromEnd.words[0].end).toBe(1.3);
    expect(fromEnd.words[1].begin).toBe(1.5);
  });

  it("does not roll at the first index for begin", () => {
    const { words } = run({ wordIdx: 0, edge: "begin", time: 0.5, rolling: true });
    expect(words[0].begin).toBe(0.5);
    expect(words[1]).toEqual({ text: "b", sep: " ", begin: 1, end: 2, joinsNext: false });
  });

  it("does not roll at the last index for end", () => {
    const { words } = run({ wordIdx: 2, edge: "end", time: 4, rolling: true });
    expect(words[2].end).toBe(4);
    expect(words[1]).toEqual({ text: "b", sep: " ", begin: 1, end: 2, joinsNext: false });
  });

  it("keeps the target word at least minDuration long", () => {
    expect(run({ wordIdx: 1, edge: "begin", time: 5, rolling: false }).words[1].begin).toBeCloseTo(1.95, 10);
    expect(run({ wordIdx: 1, edge: "end", time: 0, rolling: false }).words[1].end).toBeCloseTo(1.05, 10);
  });

  it("keeps the rolled neighbour at least minDuration long", () => {
    const rolledBack = run({ wordIdx: 1, edge: "begin", time: -5, rolling: true });
    expect(rolledBack.words[0].end).toBeCloseTo(0.05, 10);
    expect(rolledBack.words[1].begin).toBeCloseTo(0.05, 10);
    const rolledForward = run({ wordIdx: 1, edge: "end", time: 99, rolling: true });
    expect(rolledForward.words[2].begin).toBeCloseTo(2.95, 10);
    expect(rolledForward.words[1].end).toBeCloseTo(2.95, 10);
  });

  it("heals an overlapping pair when rolling a flush begin boundary", () => {
    const overlapping = createLine({
      text: "a b",
      words: [
        { text: "a", begin: 0, end: 1.2 },
        { text: "b", begin: 1, end: 2 },
      ],
    });
    const { words } = run({ line: overlapping, wordIdx: 1, edge: "begin", time: 1.5, rolling: true });
    expect(words[1].begin).toBe(1.5);
    expect(words[0].end).toBe(1.5);
  });

  it("caps the last word's end at the audio duration", () => {
    const { words } = run({ wordIdx: 2, edge: "end", time: 99, rolling: false, duration: 5 });
    expect(words[2].end).toBe(5);
  });

  it("caps at the next word's begin when that is earlier than the audio duration", () => {
    const { words } = run({ wordIdx: 1, edge: "end", time: 99, rolling: false, duration: 5 });
    expect(words[1].end).toBe(2);
  });

  it("leaves the end unbounded when no duration is supplied", () => {
    expect(run({ wordIdx: 2, edge: "end", time: 99, rolling: false }).words[2].end).toBe(99);
  });

  it("plans one line update when rolling", () => {
    expect(run({ wordIdx: 1, edge: "begin", time: 1.5, rolling: true }).calls).toHaveLength(1);
    expect(run({ wordIdx: 1, edge: "end", time: 1.5, rolling: true }).calls).toHaveLength(1);
  });

  describe("edge cases", () => {
    it("no-ops when the word index is out of range", () => {
      expect(run({ wordIdx: 9, edge: "begin", time: 1, rolling: true }).calls).toHaveLength(0);
    });

    it("no-ops when getWords returns undefined", () => {
      const edit = bgWordBoundaryEdit({
        line: createLine({ text: "Lead" }),
        wordIdx: 0,
        edge: "begin",
        time: 1,
        minDuration: 0.05,
        rolling: true,
        syllablesFollowRolling: false,
        splitChar: DEFAULT_SPLIT_CHARACTER,
      });
      expect(edit).toBeNull();
    });

    it("never sets a begin below zero", () => {
      expect(run({ wordIdx: 0, edge: "begin", time: -5, rolling: false }).words[0].begin).toBe(0);
      expect(run({ wordIdx: 0, edge: "begin", time: -5, rolling: true }).words[0].begin).toBe(0);
    });
  });

  describe("regressions", () => {
    it("regression: never inverts a word when the flush pair is shorter than twice minDuration", () => {
      const tight = () =>
        createLine({
          text: "a b",
          words: [
            { text: "a", begin: 0.9, end: 1 },
            { text: "b", begin: 1, end: 1.02 },
          ],
        });
      // A roll that would leave either word no length is refused, which leaves the words as they were.
      const wordsAfter = (rolled: ReturnType<typeof run>) =>
        rolled.calls.length ? rolled.words : (roleWords(tight(), "main") ?? []);
      const rolledBack = wordsAfter(
        run({ line: tight(), wordIdx: 1, edge: "begin", time: 0.95, minDuration: 0.5, rolling: true }),
      );
      expect(rolledBack[1].begin).toBeLessThanOrEqual(rolledBack[1].end);
      expect(rolledBack[0].begin).toBeLessThanOrEqual(rolledBack[0].end);
      const rolledOn = wordsAfter(
        run({ line: tight(), wordIdx: 0, edge: "end", time: 0.95, minDuration: 0.5, rolling: true }),
      );
      expect(rolledOn[0].begin).toBeLessThanOrEqual(rolledOn[0].end);
      expect(rolledOn[1].begin).toBeLessThanOrEqual(rolledOn[1].end);
    });

    it("regression: rolls a syllable boundary with rolling off, so no gap opens inside a word", () => {
      const syllables = () =>
        createLine({
          text: "hello",
          words: [
            { text: "hel", begin: 0, end: 1, syllableGroupId: "s1" },
            { text: "lo", begin: 1, end: 2, syllableGroupId: "s1" },
          ],
        });
      const fromEnd = run({ line: syllables(), wordIdx: 0, edge: "end", time: 1.4, rolling: false });
      expect(fromEnd.words[0].end).toBe(1.4);
      expect(fromEnd.words[1].begin).toBe(1.4);
      const fromBegin = run({ line: syllables(), wordIdx: 1, edge: "begin", time: 0.6, rolling: false });
      expect(fromBegin.words[1].begin).toBe(0.6);
      expect(fromBegin.words[0].end).toBe(0.6);
    });

    it("regression: never inverts a word whose begin is past a shorter audio duration", () => {
      const lastWord = run({ wordIdx: 2, edge: "end", time: 99, rolling: false, duration: 1.5 });
      expect(lastWord.words[2].begin).toBeLessThanOrEqual(lastWord.words[2].end);
      // A roll that would leave either word no length is refused, so nothing is written.
      const rolled = run({ wordIdx: 1, edge: "end", time: 99, rolling: true, duration: 0.5 });
      expect(rolled.calls).toEqual([]);
    });
  });

  describe("invariants", () => {
    it("never lets a word's begin exceed its end", () => {
      const { words } = run({ wordIdx: 1, edge: "begin", time: 99, rolling: true });
      expect(words[1]).toEqual({ text: "b", sep: " ", begin: 1.95, end: 2, joinsNext: false });
    });

    it("does not modify the input words array", () => {
      const line = makeLine();
      const snapshot = structuredClone(roleWords(line, "main"));
      const { calls } = run({ line, wordIdx: 1, edge: "begin", time: 1.5, rolling: true });
      expect(roleWords(line, "main")).toEqual(snapshot);
      expect(roleWords(updatedLine(calls[0].updates), "main")).not.toBe(roleWords(line, "main"));
    });
  });
});

describe("setBoundary write shape vs mutateWord write shape", () => {
  function bgLine() {
    return createLine({
      text: "Lead",
      backgroundText: "ooh aah",
      backgroundWords: [
        { text: "ooh", sep: " ", begin: 0, end: 1 },
        { text: "aah", begin: 1, end: 2 },
      ],
    });
  }

  function runBgBoundary() {
    const edit = bgWordBoundaryEdit({
      line: bgLine(),
      wordIdx: 1,
      edge: "begin",
      time: 1.5,
      minDuration: 0.05,
      rolling: false,
      syllablesFollowRolling: false,
      splitChar: DEFAULT_SPLIT_CHARACTER,
    });
    return edit ? [edit] : [];
  }

  it("setBoundary marks a background edit as manual", () => {
    const calls = runBgBoundary();
    expect(updatedLine(calls[0].updates) && backgroundTrack(updatedLine(calls[0].updates)!)?.source).toBe("manual");
    expect((roleWords(updatedLine(calls[0].updates), "bg") ?? [])[1].begin).toBe(1.5);
  });

  it("setBoundary leaves backgroundText unchanged for a timing-only edit", () => {
    expect(backgroundText(updatedLine(runBgBoundary()[0].updates), DEFAULT_SPLIT_CHARACTER)).toBe("ooh aah");
  });

  it("setBgWordBegin marks a background edit as manual, like every other background timing write", () => {
    const calls: LineUpdate[] = [];
    const line = bgLine();
    retimeInto(calls, bgWordRetimeEdit, "begin", { to: 1.5 }, [line], 0, 1);
    // A Sync nudge is hand timing too, so a later typed pair must not seed it again.
    expect(patchOf(calls[0].updates, line).backgroundTextSource).toBe("manual");
    expect("backgroundText" in patchOf(calls[0].updates, line)).toBe(false);
    expect((roleWords(updatedLine(calls[0].updates), "bg") ?? [])[1].begin).toBe(1.5);
  });

  it("an instance without a buildBoundaryUpdate hook writes only the word array", () => {
    const calls: LineUpdate[] = [];
    const line = bgLine();
    retimeInto(calls, bgOps.retimeEdit, "begin", { to: 1.5 }, [line], 0, 1);
    expect(Object.keys(patchOf(calls[0].updates, line))).toEqual(["backgroundWords"]);
  });
});
