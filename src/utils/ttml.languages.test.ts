import type { Agent } from "@braccato/insync/agent";
import { lineText } from "@braccato/insync/line-text";
import type { ProjectMetadata } from "@braccato/insync/metadata";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { generateTTML } from "@braccato/insync/ttml/write";
import { newWordId } from "@braccato/insync/word-id";
import { describe, expect, it } from "vitest";
import { type LegacyLine, legacyLine, legacyView } from "@/test/legacy-languages";
import { parseLyricsFile } from "@/utils/lyrics-parsers";

const metadata: ProjectMetadata = { title: "Languages", artists: [], album: "", duration: 10, language: "ja" };
const agents: Agent[] = [{ id: "v1", type: "person", name: "Lead" }];

function languageLine(): LegacyLine {
  return {
    id: "line-1",
    text: "今日",
    agentId: "v1",
    words: [
      {
        id: "w1",
        text: "今",
        sep: "",
        begin: 1,
        end: 1.5,
        transliteration: "kyou",
        transliterationJoinerAfter: " ",
        joinsNext: true,
      },
      { id: "w2", text: "日", sep: "", begin: 1.5, end: 2, transliteration: "hi", joinsNext: false },
    ],
    backgroundText: "空",
    backgroundWords: [
      { id: "w3", text: "空", sep: "", begin: 1.2, end: 1.8, transliteration: "sora", joinsNext: false },
    ],
    backgroundTextSource: "manual",
    translations: {
      en: {
        language: "en",
        text: "Today",
        backgroundText: "Sky",
        origin: "manual",
        sourceFingerprint: "test",
      },
    },
    transliteration: {
      language: "ja-Latn",
      text: "kyou hi",
      backgroundText: "sora",
      segments: [
        { original: "今", transliteration: "kyou" },
        { original: "日", transliteration: "hi" },
      ],
      backgroundSegments: [{ original: "空", transliteration: "sora" }],
      origin: "manual",
      sourceFingerprint: "test",
    },
  };
}

describe("TTML alternate-language sidecars", () => {
  it.each(["word", "line"] as const)("round-trips background-only alternates with %s timing", (mainTiming) => {
    const { words: _languageWords, ...untimedLine } = languageLine();
    const line: LegacyLine =
      mainTiming === "word"
        ? {
            ...untimedLine,
            words: [
              { id: newWordId(), text: "Hello", sep: "", begin: 1, end: 2, transliteration: "stale", joinsNext: false },
            ],
          }
        : { ...untimedLine, begin: 1, end: 2 };
    line.text = "Hello";
    line.transliteration!.text = "";
    line.transliteration!.segments = [];
    line.translations!.en.text = "";

    const ttml = generateTTML({ metadata, agents, lines: [legacyLine(line)], splitChar: DEFAULT_SPLIT_CHARACTER });

    expect(ttml).toContain('<text for="L1"><span ttm:role="x-bg">Sky</span></text>');
    expect(ttml).not.toContain("stale");
    const parsedLine = parseLyricsFile("song.ttml", ttml).lines[0];
    const parsed = legacyView(parsedLine);
    expect(lineText(parsedLine, DEFAULT_SPLIT_CHARACTER)).toBe("Hello");
    expect(parsed.translations?.en).toMatchObject({ text: "", backgroundText: "Sky" });
    expect(parsed.transliteration).toMatchObject({ text: "", backgroundText: "sora" });
    expect((parsed.backgroundWords ?? [])[0].transliteration).toBe("sora");
  });

  it("emits line keys, translations, timed transliterations, and untimed spaces", () => {
    const ttml = generateTTML({
      metadata,
      agents,
      lines: [legacyLine(languageLine())],
      splitChar: DEFAULT_SPLIT_CHARACTER,
    });
    expect(ttml).toContain('itunes:key="L1"');
    expect(ttml).toContain('<translation xml:lang="en" type="subtitle">');
    expect(ttml).toContain('<transliteration xml:lang="ja-Latn">');
    expect(ttml).toContain(">kyou</span> <span");
    expect(ttml).toContain('<text for="L1">Today <span ttm:role="x-bg">Sky</span></text>');
    expect(ttml).toMatch(/>hi<\/span> <span ttm:role="x-bg">/);
  });

  it("regression: keeps an imported translation's type on export", () => {
    const source = generateTTML({
      metadata,
      agents,
      lines: [legacyLine(languageLine())],
      splitChar: DEFAULT_SPLIT_CHARACTER,
    }).replace('type="subtitle"', 'type="replacement"');

    const imported = parseLyricsFile("song.ttml", source).lines;
    const ttml = generateTTML({ metadata, agents, lines: imported, splitChar: DEFAULT_SPLIT_CHARACTER });

    expect(ttml).toContain('<translation xml:lang="en" type="replacement">');
  });

  it("regression: keeps two translation containers of one language apart by type", () => {
    const second: LegacyLine = { ...languageLine(), id: "line-2" };
    second.translations = { en: { ...second.translations!.en, text: "Tonight", backgroundText: undefined } };
    const lines = [legacyLine(languageLine()), legacyLine(second)];
    const generated = generateTTML({ metadata, agents, lines, splitChar: DEFAULT_SPLIT_CHARACTER });
    const subtitle = '<translation xml:lang="en" type="subtitle">';
    const source = generated.replace(
      /(\s*)<text for="L2">Tonight<\/text>/,
      `$1</translation>$1${subtitle.replace("subtitle", "replacement")}$1<text for="L2">Tonight</text>`,
    );
    expect(source.match(/<translation /g)).toHaveLength(2);

    const ttml = generateTTML({
      metadata,
      agents,
      lines: parseLyricsFile("song.ttml", source).lines,
      splitChar: DEFAULT_SPLIT_CHARACTER,
    });

    expect(ttml).toMatch(
      /type="subtitle">\s*<text for="L1">Today <span ttm:role="x-bg">Sky<\/span><\/text>\s*<\/translation>/,
    );
    expect(ttml).toMatch(/type="replacement">\s*<text for="L2">Tonight<\/text>\s*<\/translation>/);
  });

  it("places alternate background text first when it begins before the foreground", () => {
    const line = languageLine();
    line.backgroundWords = [
      { id: "w4", text: "空", sep: "", begin: 0.5, end: 0.9, transliteration: "sora", joinsNext: false },
    ];

    const ttml = generateTTML({ metadata, agents, lines: [legacyLine(line)], splitChar: DEFAULT_SPLIT_CHARACTER });

    expect(ttml).toContain('<text for="L1"><span ttm:role="x-bg">Sky </span>Today</text>');
    expect(ttml).toMatch(
      /<text for="L1"><span ttm:role="x-bg"><span[^>]*>sora<\/span> <\/span><span[^>]*>kyou<\/span>/,
    );
  });

  it("places alternate background text in a foreground timing break", () => {
    const line = languageLine();
    line.text = "今 日";
    line.words = [
      { id: "w5", text: "今", sep: " ", begin: 1, end: 1.4, transliteration: "kyou", joinsNext: false },
      { id: "w6", text: "日", sep: "", begin: 2, end: 2.5, transliteration: "hi", joinsNext: false },
    ];
    line.backgroundWords = [
      { id: "w7", text: "空", sep: "", begin: 1.6, end: 1.9, transliteration: "sora", joinsNext: false },
    ];
    line.translations!.en.text = "Right now";
    line.transliteration!.text = "kyou hi";
    line.transliteration!.segments = [{ original: "今 日", transliteration: "kyou hi" }];

    const ttml = generateTTML({ metadata, agents, lines: [legacyLine(line)], splitChar: DEFAULT_SPLIT_CHARACTER });

    expect(ttml).toContain('<text for="L1">Right <span ttm:role="x-bg">Sky </span>now</text>');
    expect(ttml).toMatch(
      /<text for="L1"><span[^>]*>kyou<\/span> <span ttm:role="x-bg"><span[^>]*>sora<\/span> <\/span><span[^>]*>hi<\/span>/,
    );
    const parsedLine = parseLyricsFile("song.ttml", ttml).lines[0];
    const parsed = legacyView(parsedLine);
    expect(parsed.translations?.en.text).toBe("Right now");
    expect(parsed.translations?.en.backgroundText).toBe("Sky");
  });

  it("round-trips main and background alternate text", () => {
    const ttml = generateTTML({
      metadata,
      agents,
      lines: [legacyLine(languageLine())],
      splitChar: DEFAULT_SPLIT_CHARACTER,
    });
    const parsedLine = parseLyricsFile("song.ttml", ttml).lines[0];
    const parsed = legacyView(parsedLine);
    expect(parsed.translations?.en.text).toBe("Today");
    expect(parsed.translations?.en.backgroundText).toBe("Sky");
    expect(parsed.transliteration?.text).toBe("kyou hi");
    expect(parsed.transliteration?.backgroundText).toBe("sora");
    expect((parsed.words ?? []).map((word) => word.transliteration)).toEqual(["kyou", "hi"]);
  });

  it("exports pronunciation spaces as untimed text and word boundaries as two spaces", () => {
    const line = languageLine();
    line.text = "今日 は";
    line.words = [
      {
        id: "w8",
        text: "今",
        sep: "",
        begin: 1,
        end: 1.5,
        transliteration: "kyou",
        transliterationJoinerAfter: " ",
        joinsNext: true,
      },
      {
        id: "w9",
        text: "日",
        sep: " ",
        begin: 1.5,
        end: 2,
        transliteration: "hi",
        transliterationJoinerAfter: "  ",
        joinsNext: false,
      },
      { id: "w10", text: "は", sep: "", begin: 2, end: 2.5, transliteration: "wa", joinsNext: false },
    ];
    line.transliteration!.text = "kyou hi  wa";
    line.transliteration!.segments = [{ original: "今日 は", transliteration: "kyou hi  wa" }];
    const ttml = generateTTML({ metadata, agents, lines: [legacyLine(line)], splitChar: DEFAULT_SPLIT_CHARACTER });
    expect(ttml).toContain(">kyou</span> <span begin=");
    expect(ttml).toMatch(/>hi<\/span> {2}<span[^>]*>wa<\/span>/);
    expect(ttml).not.toMatch(/<span[^>]*>kyou hi<\/span>/);
    const parsedLine = parseLyricsFile("song.ttml", ttml).lines[0];
    const parsed = legacyView(parsedLine);
    expect(parsed.transliteration?.text).toBe("kyou hi  wa");
  });

  it("keeps an invisible timing boundary out of the rendered transliteration", () => {
    const line = languageLine();
    line.words = [
      {
        id: "w11",
        text: "今",
        sep: "",
        begin: 1,
        end: 1.5,
        transliteration: "kyou",
        transliterationJoinerAfter: "",
        joinsNext: true,
      },
      { id: "w12", text: "日", sep: "", begin: 1.5, end: 2, transliteration: "hi", joinsNext: false },
    ];
    line.transliteration!.text = "kyouhi";
    line.transliteration!.segments = [{ original: "今日", transliteration: "kyouhi" }];

    const ttml = generateTTML({ metadata, agents, lines: [legacyLine(line)], splitChar: DEFAULT_SPLIT_CHARACTER });
    expect(ttml).toMatch(/>kyou<\/span><span[^>]*>hi<\/span>/);
    const parsedLine = parseLyricsFile("song.ttml", ttml).lines[0];
    const parsed = legacyView(parsedLine);
    expect(parsed.transliteration?.text).toBe("kyouhi");
    expect((parsed.words ?? []).map((word) => word.transliteration)).toEqual(["kyou", "hi"]);
    expect((parsed.words ?? [])[0].transliterationJoinerAfter).toBe("");
  });

  it("gives a literal dash the preceding syllable's timing without changing stored mappings", () => {
    const line = languageLine();
    line.text = "to-do";
    line.words = [
      {
        id: "w13",
        text: "to-",
        sep: "",
        begin: 1,
        end: 1.5,
        transliteration: "to",
        transliterationJoinerAfter: "-",
        joinsNext: true,
      },
      { id: "w14", text: "do", sep: "", begin: 1.5, end: 2, transliteration: "do", joinsNext: false },
    ];
    line.transliteration!.language = "en-Latn";
    line.transliteration!.text = "to-do";
    line.transliteration!.segments = [{ original: "to-do", transliteration: "to-do" }];
    const stored = legacyLine(line);
    const before = structuredClone(stored);

    const ttml = generateTTML({ metadata, agents, lines: [stored], splitChar: DEFAULT_SPLIT_CHARACTER });
    expect(ttml).toContain(
      '<text for="L1"><span begin="0:01.000" end="0:01.500">to-</span><span begin="0:01.500" end="0:02.000">do</span>',
    );
    expect(stored).toEqual(before);
    const parsedLine = parseLyricsFile("song.ttml", ttml).lines[0];
    const parsed = legacyView(parsedLine);
    expect(parsed.transliteration?.text).toBe("to-do");
    expect((parsed.words ?? []).map(({ begin, end, transliteration }) => ({ begin, end, transliteration }))).toEqual([
      { begin: 1, end: 1.5, transliteration: "to-" },
      { begin: 1.5, end: 2, transliteration: "do" },
    ]);
  });

  it.each(["—", " –  ", "--"])("times background dash joiner %j and preserves its visible spacing", (joiner) => {
    const line = languageLine();
    line.backgroundText = "空風";
    line.backgroundWords = [
      {
        id: newWordId(),
        text: "空",
        sep: "",
        begin: 1.25,
        end: 1.5,
        transliteration: "sora",
        transliterationJoinerAfter: joiner,
        joinsNext: true,
      },
      { id: newWordId(), text: "風", sep: "", begin: 1.5, end: 1.75, transliteration: "kaze", joinsNext: false },
    ];
    line.transliteration!.backgroundText = `sora${joiner}kaze`;
    const stored = legacyLine(line);
    const before = structuredClone(stored);

    const ttml = generateTTML({ metadata, agents, lines: [stored], splitChar: DEFAULT_SPLIT_CHARACTER });
    expect(ttml).toContain(
      `<span begin="0:01.250" end="0:01.500">sora${joiner.trimEnd()}</span>${joiner.slice(joiner.trimEnd().length)}<span begin="0:01.500" end="0:01.750">kaze</span>`,
    );
    expect(stored).toEqual(before);
    const parsedLine = parseLyricsFile("song.ttml", ttml).lines[0];
    const parsed = legacyView(parsedLine);
    expect(parsed.transliteration?.backgroundText).toBe(`sora${joiner}kaze`);
    expect((parsed.backgroundWords ?? []).map(({ begin, end }) => ({ begin, end }))).toEqual([
      { begin: 1.25, end: 1.5 },
      { begin: 1.5, end: 1.75 },
    ]);
    // Re-exporting the imported, timed punctuation must not add or drop a dash.
    const roundTrip = generateTTML({ metadata, agents, lines: [parsedLine], splitChar: DEFAULT_SPLIT_CHARACTER });
    expect(legacyView(parseLyricsFile("song.ttml", roundTrip).lines[0]).transliteration?.backgroundText).toBe(
      `sora${joiner}kaze`,
    );
  });

  it("keeps matching alternate tracks in the exported TTML for renderers to filter", () => {
    const line = languageLine();
    line.text = "今|日";
    line.translations!.en.text = "今日";
    line.translations!.en.backgroundText = undefined;
    line.transliteration!.text = "今日";
    line.transliteration!.backgroundText = undefined;

    const ttml = generateTTML({
      metadata,
      agents,
      lines: [legacyLine(line)],
      splitChar: DEFAULT_SPLIT_CHARACTER,
    });

    const parsedLine = parseLyricsFile("song.ttml", ttml).lines[0];
    const parsed = legacyView(parsedLine);
    expect(parsed.translations?.en.text).toBe("今日");
    expect(parsed.transliteration?.text).toBe("今日");
  });

  it("keeps case and punctuation variants in the exported TTML", () => {
    const line = languageLine();
    line.text = "Today";
    line.translations!.en.text = "today";
    line.translations!.en.backgroundText = undefined;
    line.transliteration!.text = "To-day";
    line.transliteration!.backgroundText = undefined;

    const ttml = generateTTML({
      metadata,
      agents,
      lines: [legacyLine(line)],
      splitChar: DEFAULT_SPLIT_CHARACTER,
    });

    const parsedLine = parseLyricsFile("song.ttml", ttml).lines[0];
    const parsed = legacyView(parsedLine);
    expect(parsed.translations?.en.text).toBe("today");
    expect(parsed.transliteration?.text).toBe("To-day");
  });
});
