import type { LyricLine } from "@braccato/insync/line";
import { type LineFields, lineFromFields } from "@braccato/insync/line-from-fields";
import { fieldWords, roleWords, trackField, trackWords } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { describe, expect, it } from "vitest";

function line(extras: Partial<LineFields> = {}): LyricLine {
  return lineFromFields({ id: "l1", text: "Hello world", agentId: "v1", ...extras }, DEFAULT_SPLIT_CHARACTER);
}

const mainWords = [
  { id: "w1", text: "Hello", sep: " ", begin: 0, end: 1, joinsNext: false },
  { id: "w2", text: "world", sep: "", begin: 1, end: 2, joinsNext: false },
];
const bgWords = [{ id: "w3", text: "ooh", sep: "", begin: 1.2, end: 1.8, joinsNext: false }];

describe("trackWords", () => {
  it("returns the main words for the word track", () => {
    const synced = line({ words: mainWords, backgroundText: "ooh", backgroundWords: bgWords });
    expect(trackWords(synced, "word")).toEqual(mainWords);
  });

  it("returns the background words for the bg track", () => {
    const withBg = line({ words: mainWords, backgroundText: "ooh", backgroundWords: bgWords });
    expect(trackWords(withBg, "bg")).toBe(roleWords(withBg, "bg"));
  });

  describe("edge cases", () => {
    it("returns undefined for a missing main track", () => {
      expect(trackWords(line(), "word")).toBeUndefined();
    });

    it("returns undefined for a missing background track", () => {
      expect(trackWords(line({ words: mainWords }), "bg")).toBeUndefined();
    });

    it("does not synthesize a word for a raw line-synced row", () => {
      expect(trackWords(line({ begin: 3, end: 7 }), "word")).toBeUndefined();
    });
  });

  describe("invariants", () => {
    it("returns the stored array by reference, never a copy", () => {
      const synced = line({ words: mainWords });
      expect(trackWords(synced, "word")).toBe(roleWords(synced, "main"));
    });
  });
});

describe("trackField", () => {
  it("names the line field that holds each track", () => {
    expect(trackField("word")).toBe("words");
    expect(trackField("bg")).toBe("backgroundWords");
  });

  describe("invariants", () => {
    it("reads the same words as trackWords for both tracks", () => {
      const synced = line({ words: mainWords, backgroundText: "ooh", backgroundWords: bgWords });
      expect(fieldWords(synced, trackField("word"))).toBe(trackWords(synced, "word"));
      expect(fieldWords(synced, trackField("bg"))).toBe(trackWords(synced, "bg"));
    });
  });
});
