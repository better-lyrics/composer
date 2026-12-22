// @vitest-environment node

import { splitWordIntoSyllables } from "@braccato/insync/single-word-syllable-split";
import { wordFromSpaced } from "@braccato/insync/word-spaced-words";
import type { WordTiming } from "@braccato/insync/word-timing";
import { describe, expect, it } from "vitest";
import { newSyllableGroups, retimeInnerBoundaries } from "@/domain/alignment/syllable-retime";
import { splitWordIntoWords } from "@/utils/word-split";

const word = (text: string, begin: number, end: number, joinsNext = false): WordTiming =>
  wordFromSpaced({ text, begin, end, joinsNext });

describe("newSyllableGroups", () => {
  it("finds the groups a split made, not the ones already there", () => {
    const before = [word("hel", 0, 0.5, true), word("lo ", 0.5, 1), word("yellow", 1, 2)];
    const after = before.toSpliced(2, 1, ...splitWordIntoSyllables({ word: before[2], splitPoints: [3] }));
    expect(newSyllableGroups(before, after)).toEqual([[2, 3]]);
  });

  it("regression: splitting a block into separate words leaves the joined syllables on both sides alone", () => {
    const block = word("la, la-", 1.1, 2, true);
    const before = [word("la-", 0, 0.8, true), block, word("la", 2.2, 3)];
    // Copying timing to a linked instance and back can round the original boundaries.
    const after = before.toSpliced(1, 1, ...splitWordIntoWords(block, [4])).map((piece) => ({
      ...piece,
      begin: piece.begin + 30 - 30,
      end: piece.end + 30 - 30,
    }));
    expect(newSyllableGroups(before, after)).toEqual([]);
  });

  it("only retimes the newly split part of an existing syllable group", () => {
    const before = [word("ba", 0, 0.5, true), word("nana", 0.5, 1.5)];
    const after = before.toSpliced(1, 1, ...splitWordIntoSyllables({ word: before[1], splitPoints: [2] }));
    expect(newSyllableGroups(before, after)).toEqual([[1, 2]]);
  });
});

describe("retimeInnerBoundaries", () => {
  it("moves only the boundaries inside a group, scaled from the model's span into the user's", () => {
    const words = [word("hel", 10, 11, true), word("lo ", 11, 12), word("there", 12, 13)];
    // The model heard the word at 20-22 with "lo" starting a quarter of the way in.
    const model = [
      { begin: 20, end: 20.5 },
      { begin: 20.5, end: 22 },
      { begin: 22, end: 23 },
    ];
    expect(retimeInnerBoundaries(words, [[0, 1]], model)).toEqual([
      word("hel", 10, 10.5, true),
      word("lo ", 10.5, 12),
      word("there", 12, 13),
    ]);
  });
});
