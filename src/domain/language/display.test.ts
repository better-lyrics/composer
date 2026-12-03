import { getLanguageDisplayLine } from "@braccato/insync/language-display";
import type { LyricLine } from "@braccato/insync/line";
import { fieldsOfLine, lineFromFields } from "@braccato/insync/line-from-fields";
import { lineText } from "@braccato/insync/line-text";
import { mainTrack, timedSyllables } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { describe, expect, it } from "vitest";
import { legacyLanguages, legacyLine, legacyWords } from "@/test/legacy-languages";

const line: LyricLine = legacyLine({
  id: "mixed",
  agentId: "v1",
  text: "걸음은 Like a dance",
  words: [
    { id: "w1", text: "걸음은", sep: " ", begin: 0, end: 1, joinsNext: false },
    { id: "w2", text: "Like", sep: " ", begin: 1, end: 2, joinsNext: false },
    { id: "w3", text: "a", sep: " ", begin: 2, end: 3, joinsNext: false },
    { id: "w4", text: "dance", sep: "", begin: 3, end: 4, joinsNext: false },
  ],
  transliteration: {
    language: "ko-Latn",
    text: "geol eum eun  Like  a  dance",
    segments: [{ original: "걸음은 Like a dance", transliteration: "geol eum eun  Like  a  dance" }],
    origin: "google",
    sourceFingerprint: "test",
  },
});

describe("language display alignment", () => {
  it("includes literal dashes in untimed Sync labels as well as timed foreground and background slots", () => {
    const words = [
      {
        id: "w5",
        text: "空",
        sep: "",
        begin: 0,
        end: 1,
        transliteration: "so",
        transliterationJoinerAfter: "-",
        joinsNext: true,
      },
      { id: "w6", text: "風", sep: "", begin: 1, end: 2, transliteration: "ra", joinsNext: false },
    ];
    const dashed: LyricLine = legacyLine({
      ...fieldsOfLine(line, DEFAULT_SPLIT_CHARACTER),
      text: "空|風",
      words,
      backgroundText: "空|風",
      backgroundWords: words,
      transliteration: { ...legacyLanguages(line.languages).transliteration!, text: "so-ra", backgroundText: "so-ra" },
    });
    const before = structuredClone(dashed);
    for (const candidate of [
      dashed,
      lineFromFields(
        { ...fieldsOfLine(dashed, DEFAULT_SPLIT_CHARACTER), words: [], backgroundWords: [] },
        DEFAULT_SPLIT_CHARACTER,
      ),
    ]) {
      const display = getLanguageDisplayLine(candidate, "transliteration", DEFAULT_SPLIT_CHARACTER);
      expect(display.wordTexts).toEqual(["so-", "ra"]);
      expect(display.backgroundWordTexts).toEqual(["so-", "ra"]);
    }
    expect(dashed).toEqual(before);
  });

  it("displays a background-only alternate while retaining the original foreground", () => {
    const backgroundOnly: LyricLine = legacyLine({
      ...fieldsOfLine(line, DEFAULT_SPLIT_CHARACTER),
      text: "Hello",
      words: [{ id: "w7", text: "Hello", sep: "", begin: 1, end: 2, transliteration: "stale", joinsNext: false }],
      backgroundText: "空",
      backgroundWords: [{ id: "w8", text: "空", sep: "", begin: 1, end: 2, joinsNext: false }],
      transliteration: {
        ...legacyLanguages(line.languages).transliteration!,
        text: "",
        backgroundText: "sora",
        segments: [],
      },
    });
    const display = getLanguageDisplayLine(backgroundOnly, "transliteration", DEFAULT_SPLIT_CHARACTER);
    expect(display.text).toBe("Hello");
    expect(display.wordTexts).toBeUndefined();
    expect(legacyWords(display.words, display.languages)?.[0].transliteration).toBeUndefined();
    expect(display.backgroundText).toBe("sora");
    expect(display.backgroundWordTexts).toEqual(["sora"]);
  });

  it("keeps romanized syllables on their canonical source-word timing slot", () => {
    const display = getLanguageDisplayLine(line, "transliteration", DEFAULT_SPLIT_CHARACTER);
    expect(display.text).toBe("geol eum eun  Like  a  dance");
    expect(display.wordTexts).toEqual(["geol eum eun  ", "Like  ", "a  ", "dance"]);
    expect(display.words?.map((word) => word.text)).toEqual(timedSyllables(mainTrack(line)).map((word) => word.text));
  });

  it("returns canonical content in original mode", () => {
    expect(getLanguageDisplayLine(line, "original", DEFAULT_SPLIT_CHARACTER)).toMatchObject({
      text: lineText(line, DEFAULT_SPLIT_CHARACTER),
      words: timedSyllables(mainTrack(line)),
    });
  });

  it("keeps all labels visible while only the timed prefix has timing", () => {
    const partial = lineFromFields(
      { ...fieldsOfLine(line, DEFAULT_SPLIT_CHARACTER), words: timedSyllables(mainTrack(line)).slice(0, 1) },
      DEFAULT_SPLIT_CHARACTER,
    );
    const display = getLanguageDisplayLine(partial, "transliteration", DEFAULT_SPLIT_CHARACTER);
    expect(display.wordTexts).toEqual(["geol eum eun", "Like", "a", "dance"]);
    expect(display.words).toHaveLength(1);
    expect(legacyWords(display.words, display.languages)?.[0].transliteration).toBe("geol eum eun");
  });

  it("uses canonical timed-word transliterations when provider segments cannot be realigned", () => {
    const mismatched: LyricLine = legacyLine({
      id: "canonical-words",
      agentId: "v1",
      text: "한국 노래",
      words: [
        { id: "w9", text: "한국", sep: " ", transliteration: "hanguk", begin: 0, end: 1, joinsNext: false },
        { id: "w10", text: "노래", sep: "", transliteration: "norae", begin: 1, end: 2, joinsNext: false },
      ],
      transliteration: {
        language: "ko-Latn",
        text: "hanguknorae",
        segments: [{ original: "한국 노래", transliteration: "hanguknorae" }],
        origin: "import",
        sourceFingerprint: "test",
      },
    });

    const display = getLanguageDisplayLine(mismatched, "transliteration", DEFAULT_SPLIT_CHARACTER);

    expect(display.wordTexts).toEqual(["hanguk", "norae"]);
    expect(legacyWords(display.words, display.languages)?.map((word) => word.transliteration)).toEqual([
      "hanguk",
      "norae",
    ]);
  });
});
