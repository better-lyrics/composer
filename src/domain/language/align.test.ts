import type { LineLanguage, TransliterationAlignmentStatus } from "@braccato/insync/language";
import {
  alignTrackToLine,
  planTransliterationAlignment,
  withAlignedTransliteration,
  withAlignedWords,
} from "@braccato/insync/language-align";
import { mappedTransliteration } from "@braccato/insync/language-pieces";
import type { LyricLine } from "@braccato/insync/line";
import { lineFromFields } from "@braccato/insync/line-from-fields";
import { backgroundTrack, mainTrack, timedSyllables } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { newWordId } from "@braccato/insync/word-id";
import { describe, expect, it } from "vitest";
import {
  type LegacyWord,
  legacyLanguages,
  legacyLine,
  legacyTrack,
  legacyWords,
  piecesOfLegacyWords,
  wordsWithPieces,
} from "@/test/legacy-languages";

function planned(words: LegacyWord[], text: string, status?: TransliterationAlignmentStatus) {
  const { words: plain, pieces } = piecesOfLegacyWords(words);
  const plan = planTransliterationAlignment(plain, pieces, text, status);
  return { ...plan, plain, inputPieces: pieces, words: wordsWithPieces(plain, plan.pieces) };
}

describe("transliteration alignment", () => {
  it("removes cached fragments and joiners when alternate text is cleared", () => {
    expect(
      planned(
        [
          {
            id: "w1",
            text: "今日",
            sep: "",
            begin: 1,
            end: 2,
            transliteration: "kyou",
            transliterationJoinerAfter: " ",
            joinsNext: false,
          },
        ],
        "",
      ).words,
    ).toEqual([{ text: "今日", sep: "", begin: 1, end: 2, joinsNext: false }]);
  });

  it("maps explicit pronunciation and word spaces to timing slots", () => {
    const words = [
      { id: "w1", text: "걸", sep: "", begin: 0, end: 0.2, joinsNext: true },
      { id: "w2", text: "음", sep: "", begin: 0.2, end: 0.4, joinsNext: true },
      { id: "w3", text: "은", sep: " ", begin: 0.4, end: 0.6, joinsNext: false },
      { id: "w4", text: "Like", sep: "", begin: 0.6, end: 1, joinsNext: false },
    ];
    const plan = planned(words, "geol eum eun  Like");
    expect(plan.status).toBe("inferred");
    expect(plan.words.map((word) => word.transliteration)).toEqual(["geol", "eum", "eun", "Like"]);
    expect(plan.words.slice(0, -1).map((word) => word.transliterationJoinerAfter)).toEqual([" ", " ", "  "]);
  });

  it("allows Google word spaces inside an unspaced original group", () => {
    const words = [{ id: "w5", text: "こんにちは世界", sep: "", begin: 0, end: 2, joinsNext: false }];
    const plan = planned(words, "Kon'nichiwa  sekai");
    expect(plan.status).toBe("inferred");
    expect(plan.words[0].transliteration).toBe("Kon'nichiwa  sekai");
  });

  it("keeps a proportional mapping as reviewable rather than changing display text", () => {
    const words = ["붙", "어", "있", "던"].map((text, index, all) => ({
      id: newWordId(),
      text,
      sep: "",
      begin: index,
      end: index + 1,
      joinsNext: index < all.length - 1,
    }));
    const plan = planned(words, "but eoissdeon");
    expect(plan.status).toBe("needs-review");
    expect(mappedTransliteration(plan.plain, plan.pieces)).toBe("but eoissdeon");
  });

  it("reports an unresolved mapping when there are too few graphemes", () => {
    const words = ["가", "나", "다"].map((text, index, all) => ({
      id: newWordId(),
      text,
      sep: "",
      begin: index,
      end: index + 1,
      joinsNext: index < all.length - 1,
    }));
    expect(planned(words, "a").status).toBe("unresolved");
  });

  it("preserves an existing confirmed mapping", () => {
    const words = [
      {
        id: "w6",
        text: "今",
        sep: "",
        begin: 0,
        end: 1,
        transliteration: "kyou",
        transliterationJoinerAfter: "",
        joinsNext: true,
      },
      { id: "w7", text: "日", sep: "", begin: 1, end: 2, transliteration: "hi", joinsNext: false },
    ];
    const plan = planned(words, "kyouhi", "confirmed");
    expect(plan.status).toBe("confirmed");
    expect(plan.pieces).toBe(plan.inputPieces);
  });

  it("does not promote a reused proportional mapping to confirmed", () => {
    const words = ["붙", "어", "있", "던"].map((text, index, all) => ({
      id: newWordId(),
      text,
      sep: "",
      begin: index,
      end: index + 1,
      joinsNext: index < all.length - 1,
    }));
    const track: LineLanguage = legacyTrack({
      language: "ko-Latn",
      text: "but eoissdeon",
      segments: [],
      origin: "google",
      sourceFingerprint: "test",
    });
    const line = lineFromFields({ id: "line", agentId: "v1", text: "붙어있던", words }, DEFAULT_SPLIT_CHARACTER);
    const first = { ...line, ...alignTrackToLine(line, track, DEFAULT_SPLIT_CHARACTER) };
    const firstTrack = first.languages?.transliteration;
    expect(firstTrack?.main.alignmentStatus).toBe("needs-review");
    const reused =
      firstTrack && alignTrackToLine(first, firstTrack, DEFAULT_SPLIT_CHARACTER).languages?.transliteration;
    expect(reused?.main.alignmentStatus).toBe("needs-review");
    expect(reused?.main.pieces).toBe(firstTrack?.main.pieces);
    expect(
      alignTrackToLine(first, track, DEFAULT_SPLIT_CHARACTER).languages?.transliteration?.main.alignmentStatus,
    ).toBe("needs-review");
  });

  it.each([undefined, "inferred", "unresolved"] as const)(
    "accepts matching stored fragments as inferred when prior status is %s",
    (status) => {
      const words = [
        {
          id: newWordId(),
          text: "가",
          sep: "",
          begin: 0,
          end: 1,
          transliteration: "ga",
          transliterationJoinerAfter: "",
          joinsNext: true,
        },
        { id: newWordId(), text: "나", sep: "", begin: 1, end: 2, transliteration: "na", joinsNext: false },
      ];
      expect(planned(words, "gana", status).status).toBe("inferred");
    },
  );

  it("does not reuse manual confirmation when the reading changes", () => {
    const words = [
      {
        id: "w8",
        text: "가",
        sep: "",
        begin: 0,
        end: 1,
        transliteration: "ga",
        transliterationJoinerAfter: "",
        joinsNext: true,
      },
      { id: "w9", text: "나", sep: "", begin: 1, end: 2, transliteration: "na", joinsNext: false },
    ];
    expect(planned(words, "ganna", "confirmed").status).toBe("needs-review");
  });

  it("does not label empty or untimed text as manually confirmed", () => {
    expect(planned([], "gana").status).toBe("inferred");
    expect(planned([{ id: "w10", text: "가", sep: "", begin: 0, end: 1, joinsNext: false }], "").status).toBe(
      "inferred",
    );
    const track: LineLanguage = legacyTrack({
      language: "ko-Latn",
      text: "ga",
      backgroundText: "na",
      segments: [],
      origin: "google",
      sourceFingerprint: "test",
    });
    expect(
      legacyLanguages(
        alignTrackToLine(
          lineFromFields({ id: "line", agentId: "v1", text: "가", backgroundText: "나" }, DEFAULT_SPLIT_CHARACTER),
          track,
          DEFAULT_SPLIT_CHARACTER,
        ).languages,
      ).transliteration,
    ).toMatchObject({ alignmentStatus: "inferred", backgroundAlignmentStatus: "inferred" });
  });

  it("preserves main and background review states independently", () => {
    const track: LineLanguage = legacyTrack({
      language: "ko-Latn",
      text: "ga",
      backgroundText: "na",
      segments: [],
      origin: "manual",
      sourceFingerprint: "test",
      alignmentStatus: "confirmed",
      backgroundAlignmentStatus: "needs-review",
    });
    const line = legacyLine({
      id: "line",
      agentId: "v1",
      text: "가",
      backgroundText: "나",
      words: [{ id: "w11", text: "가", sep: "", begin: 0, end: 1, transliteration: "ga", joinsNext: false }],
      backgroundWords: [{ id: "w12", text: "나", sep: "", begin: 0, end: 1, transliteration: "na", joinsNext: false }],
      transliteration: legacyLanguages({ transliteration: track }).transliteration,
    });
    expect(
      legacyLanguages(alignTrackToLine(line, track, DEFAULT_SPLIT_CHARACTER).languages).transliteration,
    ).toMatchObject({
      alignmentStatus: "confirmed",
      backgroundAlignmentStatus: "needs-review",
    });
  });
});

describe("withAlignedWords", () => {
  const koreanLine: LyricLine = legacyLine({
    id: "line",
    agentId: "v1",
    text: "Uh 일단은 나",
    words: [
      { id: "w13", text: "Uh", sep: " ", begin: 0, end: 0.5, transliteration: "Oh", joinsNext: false },
      { id: "w14", text: "일단은", sep: " ", begin: 0.5, end: 1.5, transliteration: "ildaneun", joinsNext: false },
      { id: "w15", text: "나", sep: "", begin: 1.5, end: 2, transliteration: "nah", joinsNext: false },
    ],
    backgroundText: "그래 yeah",
    backgroundWords: [
      { id: "w16", text: "그래", sep: " ", begin: 2, end: 2.5, joinsNext: false },
      { id: "w17", text: "yeah", sep: "", begin: 2.5, end: 3, joinsNext: false },
    ],
    transliteration: {
      language: "ko-Latn",
      text: "Uh  ildan eun  na",
      backgroundText: "geurae  yeah",
      segments: [{ original: "Uh 일단은 나", transliteration: "Uh  ildan eun  na" }],
      origin: "google",
      sourceFingerprint: "source",
      alignmentStatus: "confirmed",
    },
  });

  it("returns the same line when there is no transliteration track", () => {
    const line: LyricLine = lineFromFields(
      {
        id: "line",
        agentId: "v1",
        text: "Hello",
        words: [{ id: "w18", text: "Hello", sep: "", begin: 0, end: 1, joinsNext: false }],
      },
      DEFAULT_SPLIT_CHARACTER,
    );
    expect(withAlignedWords(line, DEFAULT_SPLIT_CHARACTER)).toBe(line);
  });

  it("replaces stale stored pieces with the plan from the track text", () => {
    const aligned = withAlignedWords(koreanLine, DEFAULT_SPLIT_CHARACTER);
    expect(
      legacyWords(timedSyllables(mainTrack(aligned)), aligned.languages)?.map((word) => word.transliteration),
    ).toEqual(["Uh", "ildan eun", "na"]);
    expect(
      legacyWords(timedSyllables(backgroundTrack(aligned)), aligned.languages, "bg")?.map(
        (word) => word.transliteration,
      ),
    ).toEqual(["geurae", "yeah"]);
  });

  it("writes the plan status for each track onto the transliteration", () => {
    const aligned = withAlignedWords(koreanLine, DEFAULT_SPLIT_CHARACTER);
    expect(aligned.languages?.transliteration?.main.alignmentStatus).toBe("inferred");
    expect(aligned.languages?.transliteration?.bg?.alignmentStatus).toBe("inferred");
    expect(aligned.languages?.transliteration?.main.text).toBe("Uh  ildan eun  na");
  });

  it("regression: a mapping that needs review keeps its readings after the lyrics gain a syllable", () => {
    const syllable = (id: string, text: string, begin: number, transliteration?: string): LegacyWord => ({
      id,
      text,
      sep: " ",
      begin,
      end: begin + 1,
      joinsNext: false,
      ...(transliteration !== undefined && { transliteration, transliterationJoinerAfter: " " }),
    });
    const line = legacyLine({
      id: "line",
      agentId: "v1",
      text: "ほし の こえ を きく よ",
      words: [
        syllable("w30", "ほし", 0, "hoshi"),
        syllable("w31", "の", 1, "no"),
        syllable("w32", "こえ", 2, "koe"),
        syllable("w33", "を", 3, "wo"),
        syllable("w34", "きく", 4, "kiku"),
        { ...syllable("w35", "よ", 5), sep: "" },
      ],
      transliteration: {
        language: "ja-Latn",
        text: "hoshi no koe wo kiku",
        origin: "manual",
        sourceFingerprint: "",
        alignmentStatus: "needs-review",
      },
    });
    const pieces = line.languages?.transliteration?.main.pieces;
    const track = line.languages?.transliteration;
    const exported = track && alignTrackToLine(line, track, DEFAULT_SPLIT_CHARACTER);
    const shown = withAlignedTransliteration(line, DEFAULT_SPLIT_CHARACTER);
    expect(exported?.languages?.transliteration?.main).toMatchObject({ pieces, alignmentStatus: "needs-review" });
    expect(shown.languages?.transliteration?.main.pieces).toEqual(pieces);
  });

  it("does not mutate the input line", () => {
    const before = structuredClone(koreanLine);
    withAlignedWords(koreanLine, DEFAULT_SPLIT_CHARACTER);
    expect(koreanLine).toEqual(before);
  });

  it("moves readings held without a romanization into a newly typed one, and clears background ones as before", () => {
    const line = legacyLine({
      id: "l1",
      agentId: "v1",
      text: "하|늘",
      words: [
        {
          id: "w1",
          text: "하",
          sep: "",
          begin: 0,
          end: 0.5,
          transliteration: "h",
          transliterationJoinerAfter: "",
          joinsNext: true,
        },
        { id: "w2", text: "늘", sep: "", begin: 0.5, end: 1, transliteration: "aneul", joinsNext: false },
      ],
      backgroundText: "바다",
      backgroundWords: [
        { id: "w3", text: "바다", sep: "", begin: 0, end: 1, transliteration: "bada", joinsNext: false },
      ],
    });
    const typed: LineLanguage = {
      language: "ko-Latn",
      main: { text: "haneul" },
      origin: "manual",
      sourceFingerprint: "",
    };
    const { languages } = alignTrackToLine(line, typed, DEFAULT_SPLIT_CHARACTER);
    expect(languages?.transliteration?.main.pieces).toEqual({
      w1: { text: "h", joinerAfter: "" },
      w2: { text: "aneul" },
    });
    expect(languages?.heldReadings).toBeUndefined();
  });
});
