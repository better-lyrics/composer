import { languageSourceFingerprint } from "@braccato/insync/language-fingerprint";
import type { LyricLine } from "@braccato/insync/line";
import { withSeededBackground } from "@braccato/insync/line-background";
import { drawnLanguages, drawnLine, drawnPieces, drawnSyllables } from "@braccato/insync/line-drawn-track";
import { fieldsOfLine, type LineFields, lineFromFields } from "@braccato/insync/line-from-fields";
import { mainTrack, timedSyllables } from "@braccato/insync/line-track";
import { mainTimingEdit, mainTimingWrite } from "@braccato/insync/line-track-writes";
import { lineTimingWordId } from "@braccato/insync/word-id";
import { describe, expect, it } from "vitest";
import { useSettingsStore } from "@/stores/settings";
import { createLine } from "@/test/factories";
import { patchOf } from "@/test/field-updates";
import { getSplitCharacter } from "@/utils/split-character";

// -- Helpers ------------------------------------------------------------------

function line(extras: Partial<LineFields> = {}): LyricLine {
  return lineFromFields({ id: "l1", text: "Hello", agentId: "v1", ...extras }, getSplitCharacter());
}

// -- drawnSyllables -----------------------------------------------------------

describe("drawnSyllables", () => {
  it("returns the timed syllables of a word-synced line", () => {
    const words = [
      { id: "w1", text: "Hello", sep: " ", begin: 0, end: 1, joinsNext: false },
      { id: "w2", text: "world", sep: "", begin: 1, end: 2, joinsNext: false },
    ];
    const synced = line({ words });
    expect(drawnSyllables(synced, "main", getSplitCharacter())).toEqual(words);
    expect(drawnSyllables(synced, "main", getSplitCharacter())).toBe(timedSyllables(mainTrack(synced)));
  });

  it("draws a line-synced line as one block over its span", () => {
    expect(drawnSyllables(line({ text: "Hello world", begin: 3, end: 7 }), "main", getSplitCharacter())).toEqual([
      { id: lineTimingWordId("l1"), text: "Hello world", sep: "", begin: 3, end: 7, joinsNext: false },
    ]);
  });

  it("strips split characters from the block text", () => {
    expect(drawnSyllables(line({ text: "Hel|lo wo|rld", begin: 3, end: 7 }), "main", getSplitCharacter())[0].text).toBe(
      "Hello world",
    );
  });

  it("draws nothing for an untimed line", () => {
    expect(drawnSyllables(line(), "main", getSplitCharacter())).toEqual([]);
    expect(drawnSyllables(line({ words: [] }), "main", getSplitCharacter())).toEqual([]);
  });

  it("keeps the block id across a timing change", () => {
    const synced = createLine({ id: "l7", text: "Into the quiet", begin: 1, end: 3 });
    const moved = lineFromFields(
      { ...fieldsOfLine(synced, getSplitCharacter()), begin: 2, end: 4 },
      getSplitCharacter(),
    );
    expect(drawnSyllables(moved, "main", getSplitCharacter())[0].id).toBe(
      drawnSyllables(synced, "main", getSplitCharacter())[0].id,
    );
  });

  it("invariant: the same track and split character give the same array, and only those", () => {
    useSettingsStore.getState().set("splitCharacter", "|");
    const synced = createLine({ id: "l", text: "Fa|ding", begin: 3, end: 5 });
    const before = drawnSyllables(synced, "main", getSplitCharacter());
    expect(drawnSyllables(synced, "main", getSplitCharacter())).toBe(before);
    expect(
      drawnSyllables(
        lineFromFields({ ...fieldsOfLine(synced, getSplitCharacter()), begin: 4 }, getSplitCharacter()),
        "main",
        getSplitCharacter(),
      ),
    ).not.toBe(before);

    useSettingsStore.getState().set("splitCharacter", "/");
    const resplit = drawnSyllables(synced, "main", getSplitCharacter());
    useSettingsStore.getState().set("splitCharacter", "|");
    expect(resplit).not.toBe(before);
  });
});

// -- drawnPieces --------------------------------------------------------------

describe("drawnPieces", () => {
  const romanized = line({
    text: "Привет",
    words: [{ id: "w4", text: "Привет", sep: "", begin: 6, end: 7, joinsNext: false }],
    languages: {
      transliteration: {
        language: "ru-Latn",
        main: { text: "privet", segments: [] },
        origin: "manual",
        sourceFingerprint: languageSourceFingerprint(getSplitCharacter(), "Привет"),
      },
    },
  });

  it("reads the romanization aligned to the drawn syllables", () => {
    expect(drawnPieces(romanized, "main", getSplitCharacter())?.w4?.text).toBe("privet");
    expect(drawnPieces(romanized, "main", getSplitCharacter())).toBe(
      drawnPieces(romanized, "main", getSplitCharacter()),
    );
  });

  it("regression: reads the background romanization on the block of a line-synced background", () => {
    const synced = withSeededBackground(
      line({
        text: "Привет",
        begin: 4,
        end: 8,
        backgroundText: "да",
        languages: {
          transliteration: {
            language: "ru-Latn",
            main: { text: "privet", segments: [] },
            bg: { text: "da", segments: [] },
            origin: "manual",
            sourceFingerprint: languageSourceFingerprint(getSplitCharacter(), "Привет", "да"),
          },
        },
      }),
      getSplitCharacter(),
    );
    expect(drawnPieces(synced, "bg", getSplitCharacter())?.[lineTimingWordId("l1", "bg")]?.text).toBe("da");
  });

  it("invariant: an unchanged line gives the same drawn line and languages", () => {
    const synced = line({ text: "Fa|ding", begin: 3, end: 5 });
    expect(drawnLine(synced, getSplitCharacter())).toBe(drawnLine(synced, getSplitCharacter()));
    expect(drawnLanguages(romanized, getSplitCharacter())).toBe(drawnLanguages(romanized, getSplitCharacter()));
    expect(
      drawnLine(
        lineFromFields({ ...fieldsOfLine(synced, getSplitCharacter()), begin: 4 }, getSplitCharacter()),
        getSplitCharacter(),
      ),
    ).not.toBe(drawnLine(synced, getSplitCharacter()));
  });
});

// -- Timing writes ------------------------------------------------------------

describe("mainTimingWrite", () => {
  it("regression D7/[: a timing edit of a line-synced row writes begin/end, not words", () => {
    const synced = createLine({ text: "Line synced", begin: 3, end: 5 });
    const [block] = drawnSyllables(synced, "main", getSplitCharacter());
    expect(patchOf(mainTimingWrite(synced, [{ ...block, begin: 4, end: 6 }]), synced)).toEqual({ begin: 4, end: 6 });
  });

  it("writes words for a word-synced line and never writes text", () => {
    const synced = createLine({ text: "a b", words: [{ text: "a", sep: " ", begin: 1, end: 2 }] });
    const words = [{ id: "w5", text: "a", sep: " ", begin: 1.5, end: 2, joinsNext: false }];
    expect(patchOf(mainTimingWrite(synced, words), synced)).toEqual({ words });
  });
});

describe("mainTimingEdit", () => {
  it("keeps a line-synced row line-synced when an edit leaves one block", () => {
    const synced = createLine({ text: "Line synced", begin: 3, end: 5 });
    const [block] = drawnSyllables(synced, "main", getSplitCharacter());
    expect(patchOf(mainTimingEdit(synced, [{ ...block, begin: 6, end: 8 }]), synced)).toEqual({ begin: 6, end: 8 });
  });

  it("regression Alt-duplicate: refuses an edit that would give a line-synced row two words", () => {
    const synced = createLine({ text: "L", begin: 3, end: 5 });
    expect(
      mainTimingEdit(synced, [
        { id: "w6", text: "L", sep: " ", begin: 3, end: 5, joinsNext: false },
        { id: "w7", text: "L", sep: "", begin: 6, end: 8, joinsNext: false },
      ]),
    ).toBeNull();
  });

  it("re-derives text for a word-synced line", () => {
    const synced = createLine({
      text: "a b",
      words: [
        { text: "a", sep: " ", begin: 1, end: 2 },
        { text: "b", begin: 2, end: 3 },
      ],
    });
    const reordered = [
      { id: "w12", text: "b", sep: " ", begin: 0, end: 1, joinsNext: false },
      { id: "w13", text: "a", sep: "", begin: 1, end: 2, joinsNext: false },
    ];
    expect(patchOf(mainTimingEdit(synced, reordered), synced)).toEqual({ words: reordered, text: "b a" });
  });
});
