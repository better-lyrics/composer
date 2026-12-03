/**
 * @vitest-environment node
 */

import { languageSourceFingerprint } from "@braccato/insync/language-fingerprint";
import { trackPieces } from "@braccato/insync/language-pieces";
import type { LyricLine } from "@braccato/insync/line";
import { lineFromFields } from "@braccato/insync/line-from-fields";
import { lineText } from "@braccato/insync/line-text";
import { lineWordSelections } from "@braccato/insync/selection-line-selections";
import type { SyllableAddress } from "@braccato/insync/selection-model";
import { describe, expect, it } from "vitest";
import { useSettingsStore } from "@/stores/settings";
import { getSplitCharacter } from "@/utils/split-character";
import { buildCandidateLines } from "./build-candidate-lines";

const lineA: LyricLine = lineFromFields(
  {
    id: "a",
    text: "I love you",
    agentId: "v1",
    words: [
      { id: "w1", text: "I", sep: " ", begin: 0, end: 1, joinsNext: false },
      { id: "w2", text: "love", sep: " ", begin: 1, end: 2, joinsNext: false },
      { id: "w3", text: "you", sep: "", begin: 2, end: 3, joinsNext: false },
    ],
  },
  getSplitCharacter(),
);

const lineB: LyricLine = lineFromFields(
  {
    id: "b",
    text: "and so do I",
    agentId: "v1",
    words: [
      { id: "w4", text: "and", sep: " ", begin: 3, end: 4, joinsNext: false },
      { id: "w5", text: "so", sep: " ", begin: 4, end: 5, joinsNext: false },
      { id: "w6", text: "do", sep: " ", begin: 5, end: 6, joinsNext: false },
      { id: "w7", text: "I", sep: "", begin: 6, end: 7, joinsNext: false },
    ],
  },
  getSplitCharacter(),
);

const lineWithBg: LyricLine = lineFromFields(
  {
    id: "c",
    text: "main",
    agentId: "v1",
    words: [{ id: "w8", text: "main", sep: "", begin: 0, end: 1, joinsNext: false }],
    backgroundText: "bg",
    backgroundWords: [{ id: "w9", text: "bg", sep: "", begin: 0.5, end: 1, joinsNext: false }],
  },
  getSplitCharacter(),
);

function selectAll(line: LyricLine): SyllableAddress[] {
  return lineWordSelections(line, getSplitCharacter());
}

describe("buildCandidateLines", () => {
  it("returns the lines in order when every word is selected", () => {
    const lines = [lineA, lineB];
    const sel = [...selectAll(lineA), ...selectAll(lineB)];
    const result = buildCandidateLines(lines, sel);
    expect(result?.map((l) => l.id)).toEqual(["a", "b"]);
  });

  it("preserves lineIndex order when selection is built out of order", () => {
    const lines = [lineA, lineB];
    const sel = [...selectAll(lineB), ...selectAll(lineA)];
    const result = buildCandidateLines(lines, sel);
    expect(result?.map((l) => l.id)).toEqual(["a", "b"]);
  });

  it("returns undefined when only some words of a line are selected", () => {
    const lines = [lineA];
    const sel: SyllableAddress[] = [{ lineId: "a", type: "word", syllableId: "w1" }];
    expect(buildCandidateLines(lines, sel)).toBeUndefined();
  });

  it("requires every bg word to be selected when bg track has words", () => {
    const lines = [lineWithBg];
    const sel: SyllableAddress[] = [{ lineId: "c", type: "word", syllableId: "w8" }];
    expect(buildCandidateLines(lines, sel)).toBeUndefined();
  });

  it("returns the line when both main and bg words are fully selected", () => {
    const lines = [lineWithBg];
    const sel: SyllableAddress[] = [
      { lineId: "c", type: "word", syllableId: "w8" },
      { lineId: "c", type: "bg", syllableId: "w9" },
    ];
    expect(buildCandidateLines(lines, sel)?.map((l) => l.id)).toEqual(["c"]);
  });

  it("returns undefined for an empty selection", () => {
    expect(buildCandidateLines([lineA], [])).toBeUndefined();
  });

  it("returns undefined when a selected line is missing from project", () => {
    const sel: SyllableAddress[] = [{ lineId: "ghost", type: "word", syllableId: "w1" }];
    expect(buildCandidateLines([lineA], sel)).toBeUndefined();
  });

  it("regression: a line-synced line is copied as the Timeline draws it, one timed block", () => {
    useSettingsStore.getState().set("splitCharacter", "|");
    const synced = lineFromFields({ id: "s", text: "Fa|ding", agentId: "v1", begin: 3, end: 5 }, getSplitCharacter());
    const [candidate] = buildCandidateLines([synced], selectAll(synced)) ?? [];
    expect(lineText(candidate, getSplitCharacter())).toBe("Fading");
  });

  it("regression: a copied line carries its romanization aligned to the drawn syllables", () => {
    const romanized = lineFromFields(
      {
        id: "r",
        text: "Привет",
        agentId: "v1",
        words: [{ id: "w10", text: "Привет", sep: "", begin: 6, end: 7, joinsNext: false }],
        languages: {
          transliteration: {
            language: "ru-Latn",
            main: { text: "privet", segments: [] },
            origin: "manual",
            sourceFingerprint: languageSourceFingerprint(getSplitCharacter(), "Привет"),
          },
        },
      },
      getSplitCharacter(),
    );
    const [candidate] = buildCandidateLines([romanized], selectAll(romanized)) ?? [];
    expect(trackPieces(candidate, "main")?.w10?.text).toBe("privet");
  });
});
