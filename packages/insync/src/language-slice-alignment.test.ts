import { describe, expect, it } from "vitest";
import { alignTransliterationToSlices } from "./language-slice-alignment";
import type { WordTiming } from "./word-timing";

const WORDS: WordTiming[] = [
  { id: "w1", text: "水溜りに", sep: "", joinsNext: false, begin: 21.041, end: 21.76 },
  { id: "w2", text: "足を", sep: "", joinsNext: false, begin: 21.76, end: 22.308 },
  { id: "w3", text: "突っ込ん", sep: "", joinsNext: true, begin: 22.308, end: 22.952 },
  { id: "w4", text: "で", sep: "", joinsNext: false, begin: 22.952, end: 23.701 },
];

describe("alignTransliterationToSlices", () => {
  it("maps one slice to each timed syllable and keeps the separators as joiners", () => {
    const result = alignTransliterationToSlices(WORDS, "Mizu tamari ni  ashi o  tsukkonde", [
      "Mizu tamari ni",
      "ashi o",
      "tsukkon",
      "de",
    ]);
    if ("error" in result) throw new Error(result.error);
    expect(Object.keys(result.pieces ?? {})).toEqual(WORDS.map((word) => word.id));
    const pieces = WORDS.map((word) => result.pieces?.[word.id]);
    expect(pieces.map((piece) => piece?.text)).toEqual(["Mizu tamari ni", "ashi o", "tsukkon", "de"]);
    expect(pieces.slice(0, -1).map((piece) => piece?.joinerAfter)).toEqual(["  ", "  ", ""]);
  });

  it("refuses slices that do not spell the reading or do not match the syllable count", () => {
    expect(
      alignTransliterationToSlices(WORDS, "Mizu tamari ni ashi o tsukkonde", ["Mizu tamari ni", "ashi o", "tsukkonde"]),
    ).toMatchObject({ error: expect.stringContaining("4") });
    expect(
      alignTransliterationToSlices(WORDS, "Mizu tamari ni ashi o tsukkonde", [
        "Mizu tamari",
        "ni ashi",
        "o",
        "tsukonde",
      ]),
    ).toMatchObject({ error: expect.stringContaining("Mizu tamari ni ashi o tsukkonde") });
  });
});
