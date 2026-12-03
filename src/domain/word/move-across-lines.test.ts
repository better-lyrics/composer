/**
 * @vitest-environment node
 */

import type { BackgroundSeparator } from "@braccato/insync/background-vocal-brackets";
import { shownEditText } from "@braccato/insync/edit-text-shown-row";
import type { TimeRange } from "@braccato/insync/group-shared-timing";
import type { LineUpdate, LyricLine } from "@braccato/insync/line";
import { lineText } from "@braccato/insync/line-text";
import { backgroundTrack, mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { newBackgroundTrack, withBackgroundTrack } from "@braccato/insync/line-track-writes";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { generateTTML } from "@braccato/insync/ttml/write";
import { newWordId } from "@braccato/insync/word-id";
import { applyWordMoveAcrossLines, type WordMove } from "@braccato/insync/word-move-across-lines";
import type { WordTiming } from "@braccato/insync/word-timing";
import { describe, expect, it } from "vitest";
import { createLine, type FactoryLineOptions } from "@/test/factories";
import { updatedLine } from "@/test/field-updates";

// -- Helpers ------------------------------------------------------------------

const DURATION = 60;
const METADATA = { title: "Song", artists: [], album: "", duration: DURATION };
const wholeSong = (): TimeRange => ({ min: 0, max: DURATION });

function applyUpdates(lines: LyricLine[], updates: LineUpdate[]): LyricLine[] {
  return lines.map((line) => {
    const update = updates.find((u) => u.id === line.id);
    return update ? { ...line, ...update.updates } : line;
  });
}

function linesWithBackground(
  backgroundWords: FactoryLineOptions["backgroundWords"],
  backgroundText: string,
): LyricLine[] {
  const lineA = createLine({
    id: "A",
    words: [
      { text: "the", sep: " ", begin: 0, end: 0.3 },
      { text: "lantern", sep: " ", begin: 0.3, end: 0.8 },
      { text: "glows", begin: 0.8, end: 1.2 },
    ],
    backgroundWords,
    backgroundText,
    backgroundTextSource: "manual",
  });
  const lineB = createLine({
    id: "B",
    words: [
      { text: "we", sep: " ", begin: 2, end: 2.3 },
      { text: "glide", begin: 2.3, end: 2.8 },
    ],
  });
  return [lineA, lineB, createLine({ id: "C", words: [{ text: "home", begin: 4, end: 4.5 }] })];
}

function shownAfterMove(lines: LyricLine[], move: WordMove, separator: BackgroundSeparator = "comma"): string[] {
  const result = applyWordMoveAcrossLines(lines, [move], wholeSong, DEFAULT_SPLIT_CHARACTER, separator);
  if (!result.ok) throw new Error("expected ok");
  return shownEditText(applyUpdates(lines, result.updates), DEFAULT_SPLIT_CHARACTER).text.split("\n");
}

// Drags a background word of line A two seconds later.
function shownAfterBackgroundDrag(
  lines: LyricLine[],
  sourceWordIndex: number,
  targetLineId: string,
  targetTrack: "word" | "bg",
  separator: BackgroundSeparator = "comma",
): string[] {
  const source = timedSyllables(backgroundTrack(lines[0]))[sourceWordIndex];
  const word = { ...source, begin: source.begin + 2, end: source.end + 2 };
  return shownAfterMove(
    lines,
    { sourceLineId: "A", sourceWordIndex, sourceTrack: "bg", targetLineId, targetTrack, word },
    separator,
  );
}

function findById(lines: LyricLine[], id: string): LyricLine {
  const line = lines.find((l) => l.id === id);
  if (!line) throw new Error(`line ${id} not found`);
  return line;
}

// -- Happy paths --------------------------------------------------------------

describe("applyWordMoveAcrossLines: happy paths", () => {
  it("moves a main word from line A to line B (main -> main)", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "hello", sep: " ", begin: 0, end: 0.5 },
        { text: "world", begin: 0.5, end: 1 },
      ],
    });
    const lineB = createLine({
      id: "B",
      words: [
        { text: "foo", sep: " ", begin: 2, end: 2.5 },
        { text: "bar", begin: 2.5, end: 3 },
      ],
    });
    const moved: WordTiming = { id: "w1", text: "world", sep: "", begin: 5, end: 5.5, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const a = findById(applyUpdates([lineA, lineB], result.updates), "A");
    const b = findById(applyUpdates([lineA, lineB], result.updates), "B");
    expect(timedSyllables(mainTrack(a)).map((w) => w.text.trimEnd())).toEqual(["hello"]);
    expect(timedSyllables(mainTrack(b)).map((w) => w.text.trimEnd())).toEqual(["foo", "bar", "world"]);
  });

  it("moves a main word into the background track (main -> bg)", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "hello", sep: " ", begin: 0, end: 0.5 },
        { text: "world", begin: 0.5, end: 1 },
      ],
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "main", begin: 2, end: 2.5 }],
      backgroundWords: [{ text: "ooh", begin: 3, end: 3.5 }],
      backgroundText: "ooh",
      backgroundTextSource: "manual",
    });
    const moved: WordTiming = { id: "w2", text: "world", sep: "", begin: 5, end: 5.5, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "bg",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const a = findById(applyUpdates([lineA, lineB], result.updates), "A");
    const b = findById(applyUpdates([lineA, lineB], result.updates), "B");
    expect(timedSyllables(mainTrack(a)).map((w) => w.text.trimEnd())).toEqual(["hello"]);
    expect(timedSyllables(backgroundTrack(b)).map((w) => w.text.trimEnd())).toEqual(["ooh", "world"]);
    expect(backgroundTrack(b)?.source).toBe("manual");
  });

  it("moves a background word from line A to line B (bg -> bg)", () => {
    const lineA = createLine({
      id: "A",
      words: [{ text: "main", begin: 0, end: 0.5 }],
      backgroundWords: [
        { text: "ooh", sep: " ", begin: 0.6, end: 0.9 },
        { text: "ahh", begin: 0.9, end: 1.2 },
      ],
      backgroundText: "ooh ahh",
      backgroundTextSource: "manual",
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "other", begin: 2, end: 2.5 }],
      backgroundWords: [{ text: "yeah", begin: 3, end: 3.5 }],
      backgroundText: "yeah",
      backgroundTextSource: "manual",
    });
    const moved: WordTiming = { id: "w3", text: "ahh", sep: "", begin: 5, end: 5.5, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "bg",
          targetLineId: "B",
          targetTrack: "bg",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const a = findById(applyUpdates([lineA, lineB], result.updates), "A");
    const b = findById(applyUpdates([lineA, lineB], result.updates), "B");
    expect(timedSyllables(backgroundTrack(a)).map((w) => w.text.trimEnd())).toEqual(["ooh"]);
    expect(timedSyllables(backgroundTrack(b)).map((w) => w.text.trimEnd())).toEqual(["yeah", "ahh"]);
  });

  it("moves a background word into the main track (bg -> main)", () => {
    const lineA = createLine({
      id: "A",
      words: [{ text: "main", begin: 0, end: 0.5 }],
      backgroundWords: [
        { text: "ooh", sep: " ", begin: 0.6, end: 0.9 },
        { text: "ahh", begin: 0.9, end: 1.2 },
      ],
      backgroundText: "ooh ahh",
      backgroundTextSource: "manual",
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "first", begin: 2, end: 2.5 }],
    });
    const moved: WordTiming = { id: "w4", text: "ahh", sep: "", begin: 5, end: 5.5, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "bg",
          targetLineId: "B",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const a = findById(applyUpdates([lineA, lineB], result.updates), "A");
    const b = findById(applyUpdates([lineA, lineB], result.updates), "B");
    expect(timedSyllables(backgroundTrack(a)).map((w) => w.text.trimEnd())).toEqual(["ooh"]);
    expect(timedSyllables(mainTrack(b)).map((w) => w.text.trimEnd())).toEqual(["first", "ahh"]);
  });

  it("regression: a word dragged out of a bracketed background leaves both lines' brackets balanced", () => {
    const lines = linesWithBackground(
      [
        { text: "(oh", sep: " ", begin: 1.2, end: 1.5 },
        { text: "ah)", begin: 1.5, end: 1.8 },
      ],
      "(oh ah)",
    );
    const dragged = (sourceWordIndex: number, targetLineId: string, targetTrack: "word" | "bg") =>
      shownAfterBackgroundDrag(lines, sourceWordIndex, targetLineId, targetTrack);

    expect(dragged(1, "B", "word")).toEqual(["the lantern glows (oh)", "we glide ah", "home"]);
    expect(dragged(0, "B", "word")).toEqual(["the lantern glows (ah)", "we glide oh", "home"]);
    expect(dragged(1, "B", "bg")).toEqual(["the lantern glows (oh)", "we glide (ah)", "home"]);
    expect(dragged(1, "A", "word")).toEqual(["the lantern glows (oh) ah", "we glide", "home"]);
  });

  it("regression: a word dragged out of a comma-joined bracketed background takes no comma and leaves none behind", () => {
    const lines = linesWithBackground(
      [
        { text: "(oh,", sep: " ", begin: 1.2, end: 1.5 },
        { text: "ah)", begin: 1.5, end: 1.8 },
      ],
      "(oh, ah)",
    );

    expect(shownAfterBackgroundDrag(lines, 1, "B", "word")).toEqual(["the lantern glows (oh)", "we glide ah", "home"]);
    expect(shownAfterBackgroundDrag(lines, 0, "B", "word")).toEqual(["the lantern glows (ah)", "we glide oh", "home"]);
    const glide = { ...timedSyllables(mainTrack(lines[1]))[1], begin: 1.8, end: 2.2 };
    const intoBackground = {
      sourceLineId: "B",
      sourceWordIndex: 1,
      sourceTrack: "word" as const,
      targetLineId: "A",
      targetTrack: "bg" as const,
      word: glide,
    };
    expect(shownAfterMove(lines, intoBackground)).toEqual(["the lantern glows (oh, ah, glide)", "we", "home"]);
  });

  it("regression: with the space separator a comma inside a bracketed background stays lyric text", () => {
    const lines = linesWithBackground(
      [
        { text: "(well,", sep: " ", begin: 1.2, end: 1.5 },
        { text: "I", sep: " ", begin: 1.5, end: 1.7 },
        { text: "know)", begin: 1.7, end: 1.9 },
      ],
      "(well, I know)",
    );
    const glide = { ...timedSyllables(mainTrack(lines[1]))[1], begin: 1.9, end: 2.2 };
    const intoBackground = {
      sourceLineId: "B",
      sourceWordIndex: 1,
      sourceTrack: "word" as const,
      targetLineId: "A",
      targetTrack: "bg" as const,
      word: glide,
    };

    expect(shownAfterMove(lines, intoBackground, "space")).toEqual([
      "the lantern glows (well, I know glide)",
      "we",
      "home",
    ]);
    expect(shownAfterMove(lines, intoBackground, "comma")).toEqual([
      "the lantern glows (well, I know, glide)",
      "we",
      "home",
    ]);
    expect(shownAfterBackgroundDrag(lines, 0, "B", "word", "space")).toEqual([
      "the lantern glows (I know)",
      "we glide well,",
      "home",
    ]);
    expect(shownAfterBackgroundDrag(lines, 0, "B", "word", "comma")).toEqual([
      "the lantern glows (I know)",
      "we glide well",
      "home",
    ]);
  });

  it("regression: a word moved later inside its own comma-joined background starts a part of its own", () => {
    const lines = linesWithBackground(
      [
        { text: "(oh,", sep: " ", begin: 1.2, end: 1.5 },
        { text: "ah)", begin: 1.5, end: 1.8 },
      ],
      "(oh, ah)",
    );
    const ohLater = {
      sourceLineId: "A",
      sourceWordIndex: 0,
      sourceTrack: "bg" as const,
      targetLineId: "A",
      targetTrack: "bg" as const,
      word: { ...timedSyllables(backgroundTrack(lines[0]))[0], begin: 1.9, end: 2.1 },
    };
    const unmoved = linesWithBackground(
      [
        { text: "(oh", sep: " ", begin: 1.2, end: 1.3 },
        { text: "ah,", sep: " ", begin: 1.4, end: 1.6 },
        { text: "yeah)", begin: 1.6, end: 1.8 },
      ],
      "(oh ah, yeah)",
    );
    const ohInPlace = {
      ...ohLater,
      word: { ...timedSyllables(backgroundTrack(unmoved[0]))[0], begin: 1.3, end: 1.4 },
    };

    expect(shownAfterMove(lines, ohLater, "comma")[0]).toBe("the lantern glows (ah, oh)");
    expect(shownAfterMove(lines, ohLater, "space")[0]).toBe("the lantern glows (ah oh,)");
    expect(shownAfterMove(unmoved, ohInPlace, "comma")[0]).toBe("the lantern glows (oh ah, yeah)");
  });

  it("regression: a word dragged out of a bracketed background with an untimed rest leaves the rest bracketed and untimed", () => {
    const lines = linesWithBackground([{ text: "(oh", sep: " ", begin: 1.2, end: 1.5 }], "(oh ah)");
    const move = {
      sourceLineId: "A",
      sourceWordIndex: 0,
      sourceTrack: "bg" as const,
      targetLineId: "B",
      targetTrack: "word" as const,
      word: { ...timedSyllables(backgroundTrack(lines[0]))[0], begin: 3.2, end: 3.5 },
    };
    const result = applyWordMoveAcrossLines(lines, [move], wholeSong, DEFAULT_SPLIT_CHARACTER, "comma");
    if (!result.ok) throw new Error("expected ok");
    const moved = applyUpdates(lines, result.updates);

    expect(shownEditText(moved, DEFAULT_SPLIT_CHARACTER).text.split("\n")).toEqual([
      "the lantern glows (ah)",
      "we glide oh",
      "home",
    ]);
    expect(timedSyllables(backgroundTrack(moved[0]))).toEqual([]);
  });

  it("regression: a word dragged from a bracketed main row into its own background keeps both brackets balanced", () => {
    const row = createLine({ id: "A", text: "(oh yeah)", words: [{ text: "(oh", sep: " ", begin: 6.9, end: 7.2 }] });
    const lines = [row, createLine({ id: "B", words: [{ text: "home", begin: 9, end: 9.5 }] })];
    const word = { ...timedSyllables(mainTrack(row))[0], begin: 7.1, end: 7.4 };
    expect(
      shownAfterMove(lines, {
        sourceLineId: "A",
        sourceWordIndex: 0,
        sourceTrack: "word",
        targetLineId: "A",
        targetTrack: "bg",
        word,
      }),
    ).toEqual(["(yeah) (oh)", "home"]);
  });

  it("regression: a word dropped from another line into the gap inside a word lands after that word", () => {
    const lineA = createLine({ id: "A", words: [{ text: "spark", begin: 0, end: 0.4 }] });
    const lineB = createLine({
      id: "B",
      words: [
        { text: "we", sep: " ", begin: 2, end: 2.2 },
        { text: "glid", sep: "", joinsNext: true, begin: 2.2, end: 2.4 },
        { text: "ing", sep: " ", begin: 2.6, end: 2.9 },
        { text: "home", begin: 3.2, end: 3.6 },
      ],
    });
    const spark = timedSyllables(mainTrack(lineA))[0];
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 0,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: { ...spark, begin: 2.42, end: 2.52 },
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    if (!result.ok) throw new Error("expected ok");
    const b = findById(applyUpdates([lineA, lineB], result.updates), "B");
    const syllables = timedSyllables(mainTrack(b));
    expect(syllables.map((syllable) => syllable.text.trimEnd())).toEqual(["we", "glid", "ing", "spark", "home"]);
    expect(syllables[1].joinsNext).toBe(true);
  });

  it("regression: a background word dropped on a line with an empty background track brings only itself", () => {
    const [lineA, lineB, lineC] = linesWithBackground(
      [
        { text: "(ah,", sep: " ", begin: 1.2, end: 1.5 },
        { text: "yeah)", begin: 1.5, end: 1.8 },
      ],
      "ah, yeah",
    );
    const withEmptyBackground = withBackgroundTrack(lineB, newBackgroundTrack(lineB.id));
    expect(shownAfterBackgroundDrag([lineA, withEmptyBackground, lineC], 1, "B", "bg")).toEqual([
      "the lantern glows (ah)",
      "we glide (yeah)",
      "home",
    ]);
  });

  it("regression: framed words from two lines dropped on one empty lane keep a comma between them", () => {
    const [lineA, lineB, lineC] = linesWithBackground(
      [
        { text: "(oh", sep: " ", begin: 1.2, end: 1.5 },
        { text: "yeah)", begin: 1.5, end: 1.8 },
      ],
      "oh yeah",
    );
    const lineD = createLine({
      id: "D",
      words: [{ text: "far", begin: 6, end: 6.5 }],
      backgroundWords: [
        { text: "(hey,", sep: " ", begin: 6.5, end: 6.8 },
        { text: "ho)", begin: 6.8, end: 7.1 },
      ],
      backgroundText: "hey, ho",
      backgroundTextSource: "manual",
    });
    const lines = [lineA, lineB, lineC, lineD];
    const yeah = timedSyllables(backgroundTrack(lineA))[1];
    const ho = timedSyllables(backgroundTrack(lineD))[1];
    const result = applyWordMoveAcrossLines(
      lines,
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "bg",
          targetLineId: "B",
          targetTrack: "bg",
          word: { ...yeah, begin: 2.3, end: 2.5 },
        },
        {
          sourceLineId: "D",
          sourceWordIndex: 1,
          sourceTrack: "bg",
          targetLineId: "B",
          targetTrack: "bg",
          word: { ...ho, begin: 2.5, end: 2.7 },
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    if (!result.ok) throw new Error("expected ok");
    const shown = shownEditText(applyUpdates(lines, result.updates), DEFAULT_SPLIT_CHARACTER).text.split("\n");
    expect(shown[1]).toBe("we glide (yeah, ho)");
  });

  it("regression: background words dragged onto a line with no background stay one bracketed pair there", () => {
    const starLines = (backgroundWords: FactoryLineOptions["backgroundWords"], backgroundText: string) => [
      createLine({
        id: "A",
        words: [
          { text: "Hold", sep: " ", begin: 0, end: 0.5 },
          { text: "me", sep: " ", begin: 0.5, end: 1 },
          { text: "close", begin: 1, end: 1.5 },
        ],
        backgroundWords,
        backgroundText,
        backgroundTextSource: "manual",
      }),
      createLine({
        id: "B",
        words: [
          { text: "Under", sep: " ", begin: 4, end: 4.5 },
          { text: "every", sep: " ", begin: 4.5, end: 5 },
          { text: "falling", sep: " ", begin: 5, end: 5.5 },
          { text: "star", begin: 5.5, end: 6 },
        ],
      }),
    ];
    const dragOntoStarBackground = (lines: LyricLine[], sourceWordIndexes: number[]) => {
      const moves = sourceWordIndexes.map((sourceWordIndex) => {
        const source = timedSyllables(backgroundTrack(lines[0]))[sourceWordIndex];
        return {
          sourceLineId: "A",
          sourceWordIndex,
          sourceTrack: "bg" as const,
          targetLineId: "B",
          targetTrack: "bg" as const,
          word: { ...source, begin: source.begin + 1.5, end: source.end + 1.5 },
        };
      });
      const result = applyWordMoveAcrossLines(lines, moves, wholeSong, DEFAULT_SPLIT_CHARACTER, "comma");
      if (!result.ok) throw new Error("expected ok");
      const moved = applyUpdates(lines, result.updates);
      const backgroundTexts = moved.map((line) => backgroundTrack(line)?.syllables.map((syllable) => syllable.text));
      const exported = generateTTML({
        metadata: METADATA,
        agents: [],
        lines: moved,
        splitChar: DEFAULT_SPLIT_CHARACTER,
      });
      const exportedStarBackground = exported
        .split("<p ")[2]
        .match(/ttm:role="x-bg">(.*?)<\/span><\/p>/)?.[1]
        .replace(/<[^>]+>/g, "");
      const shown = shownEditText(moved, DEFAULT_SPLIT_CHARACTER).text.split("\n");
      return { backgroundTexts, exportedStarBackground, shown };
    };
    const spaced = starLines(
      [
        { text: "(hold", sep: " ", begin: 1.5, end: 1.8 },
        { text: "me", sep: " ", begin: 1.8, end: 2 },
        { text: "close)", begin: 2, end: 2.4 },
      ],
      "(hold me close)",
    );
    const commaJoined = starLines(
      [
        { text: "(hold,", sep: " ", begin: 1.5, end: 1.8 },
        { text: "me,", sep: " ", begin: 1.8, end: 2 },
        { text: "close)", begin: 2, end: 2.4 },
      ],
      "(hold, me, close)",
    );

    expect(dragOntoStarBackground(spaced, [0])).toEqual({
      backgroundTexts: [["(me", "close)"], ["(hold)"]],
      exportedStarBackground: "(hold)",
      shown: ["Hold me close (me close)", "(hold) Under every falling star"],
    });
    expect(dragOntoStarBackground(spaced, [0, 1]).backgroundTexts).toEqual([["(close)"], ["(hold", "me)"]]);
    expect(dragOntoStarBackground(commaJoined, [0]).backgroundTexts).toEqual([["(me,", "close)"], ["(hold)"]]);
    expect(dragOntoStarBackground(commaJoined, [0, 1]).backgroundTexts).toEqual([["(close)"], ["(hold,", "me)"]]);
  });

  it("moves two main words from one source into one target", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "one", sep: " ", begin: 0, end: 0.5 },
        { text: "two", sep: " ", begin: 0.5, end: 1 },
        { text: "three", begin: 1, end: 1.5 },
      ],
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "alpha", begin: 3, end: 3.5 }],
    });
    const moveW1: WordTiming = { id: "w5", text: "one", sep: "", begin: 5, end: 5.4, joinsNext: true };
    const moveW2: WordTiming = { id: "w6", text: "two", sep: "", begin: 5.5, end: 5.9, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 0,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moveW1,
        },
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moveW2,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const a = findById(applyUpdates([lineA, lineB], result.updates), "A");
    const b = findById(applyUpdates([lineA, lineB], result.updates), "B");
    expect(timedSyllables(mainTrack(a)).map((w) => w.text.trimEnd())).toEqual(["three"]);
    expect(timedSyllables(mainTrack(b)).map((w) => w.text.trimEnd())).toEqual(["alpha", "one", "two"]);
  });

  it("moves words from two different source lines into one target line", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "a1", sep: " ", begin: 0, end: 0.5 },
        { text: "a2", begin: 0.5, end: 1 },
      ],
    });
    const lineB = createLine({
      id: "B",
      words: [
        { text: "b1", sep: " ", begin: 2, end: 2.5 },
        { text: "b2", begin: 2.5, end: 3 },
      ],
    });
    const lineC = createLine({
      id: "C",
      words: [{ text: "c1", begin: 4, end: 4.5 }],
    });
    const fromA: WordTiming = { id: "w7", text: "a2", sep: "", begin: 6, end: 6.4, joinsNext: true };
    const fromB: WordTiming = { id: "w8", text: "b1", sep: "", begin: 7, end: 7.4, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB, lineC],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "C",
          targetTrack: "word",
          word: fromA,
        },
        {
          sourceLineId: "B",
          sourceWordIndex: 0,
          sourceTrack: "word",
          targetLineId: "C",
          targetTrack: "word",
          word: fromB,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const a = findById(applyUpdates([lineA, lineB, lineC], result.updates), "A");
    const b = findById(applyUpdates([lineA, lineB, lineC], result.updates), "B");
    const c = findById(applyUpdates([lineA, lineB, lineC], result.updates), "C");
    expect(timedSyllables(mainTrack(a)).map((w) => w.text.trimEnd())).toEqual(["a1"]);
    expect(timedSyllables(mainTrack(b)).map((w) => w.text.trimEnd())).toEqual(["b2"]);
    expect(timedSyllables(mainTrack(c)).map((w) => w.text.trimEnd())).toEqual(["c1", "a2", "b1"]);
  });
});

// -- Rejections ---------------------------------------------------------------

describe("applyWordMoveAcrossLines: across instances", () => {
  it("a move between instances makes both lines their instance's own", () => {
    const lineA = createLine({
      id: "A",
      groupId: "g1",
      instanceIdx: 0,
      words: [{ text: "word", begin: 0, end: 0.5 }],
    });
    const lineB = createLine({
      id: "B",
      groupId: "g1",
      instanceIdx: 1,
      words: [{ text: "other", begin: 2, end: 2.5 }],
    });
    const moved: WordTiming = { id: "w9", text: "word", sep: "", begin: 5, end: 5.5, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 0,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    if (!result.ok) throw new Error(`expected a move, got ${result.reject}`);
    expect(result.detachedIds).toEqual(["A", "B"]);
    expect(result.updates.every((update) => update.updates.detached === true)).toBe(true);
  });
});

describe("applyWordMoveAcrossLines: rejections", () => {
  it("rejects when target is line-synced and target track is word", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "hello", sep: " ", begin: 0, end: 0.5 },
        { text: "world", begin: 0.5, end: 1 },
      ],
    });
    const lineB = createLine({
      id: "B",
      text: "this is line synced",
      begin: 10,
      end: 12,
    });
    const moved: WordTiming = { id: "w10", text: "world", sep: "", begin: 5, end: 5.5, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected reject");
    expect(result.reject).toBe("line-synced-target");
  });

  it("rejects when moved word overlaps an existing word on the target track", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "hello", sep: " ", begin: 0, end: 0.5 },
        { text: "world", begin: 0.5, end: 1 },
      ],
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "blocker", begin: 5, end: 6 }],
    });
    const moved: WordTiming = { id: "w11", text: "world", sep: "", begin: 5.3, end: 5.7, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected reject");
    expect(result.reject).toBe("overlap");
  });

  it("rejects when two incoming moves overlap each other on the target track", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "one", sep: " ", begin: 0, end: 0.5 },
        { text: "two", begin: 0.5, end: 1 },
      ],
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "anchor", begin: 2, end: 2.5 }],
    });
    const moveW1: WordTiming = { id: "w12", text: "one", sep: "", begin: 5, end: 5.5, joinsNext: true };
    const moveW2: WordTiming = { id: "w13", text: "two", sep: "", begin: 5.3, end: 5.8, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 0,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moveW1,
        },
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moveW2,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected reject");
    expect(result.reject).toBe("overlap");
  });
});

// -- Invariants ---------------------------------------------------------------

describe("applyWordMoveAcrossLines: invariants", () => {
  it("re-derives source-line text from remaining words", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "alpha", sep: " ", begin: 0, end: 0.5 },
        { text: "beta", sep: " ", begin: 0.5, end: 1 },
        { text: "gamma", begin: 1, end: 1.5 },
      ],
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "x", begin: 2, end: 2.5 }],
    });
    const moved: WordTiming = { id: "w14", text: "beta", sep: "", begin: 5, end: 5.5, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const a = findById(applyUpdates([lineA, lineB], result.updates), "A");
    expect(lineText(a, DEFAULT_SPLIT_CHARACTER)).toBe("alpha gamma");
  });

  it("re-derives target-line text after merge", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "hello", sep: " ", begin: 0, end: 0.5 },
        { text: "world", begin: 0.5, end: 1 },
      ],
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "foo", begin: 2, end: 2.5 }],
    });
    const moved: WordTiming = { id: "w15", text: "world", sep: "", begin: 5, end: 5.5, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const b = findById(applyUpdates([lineA, lineB], result.updates), "B");
    expect(lineText(b, DEFAULT_SPLIT_CHARACTER)).toBe("foo world");
  });

  it("keeps syllables joined on inserted words", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "ti", begin: 0, end: 0.4, syllableGroupId: "shared" },
        { text: "tle", begin: 0.4, end: 0.8, syllableGroupId: "shared" },
      ],
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "anchor", begin: 2, end: 2.5 }],
    });
    const moveW1: WordTiming = { id: "w16", text: "ti", sep: "", begin: 5, end: 5.4, joinsNext: true };
    const moveW2: WordTiming = { id: "w17", text: "tle", sep: "", begin: 5.4, end: 5.8, joinsNext: false };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 0,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moveW1,
        },
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moveW2,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const b = findById(applyUpdates([lineA, lineB], result.updates), "B");
    const inserted = roleWords(b, "main")?.filter((w) => w.text.trimEnd() === "ti" || w.text.trimEnd() === "tle") ?? [];
    expect(inserted).toHaveLength(2);
    expect(inserted.map((w) => w.joinsNext)).toEqual([true, false]);
  });

  it("does not mutate the input lines array", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "hello", sep: " ", begin: 0, end: 0.5 },
        { text: "world", begin: 0.5, end: 1 },
      ],
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "foo", begin: 2, end: 2.5 }],
    });
    const input = [lineA, lineB];
    const snapshot = JSON.stringify(input);
    applyWordMoveAcrossLines(
      input,
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: { id: "w18", text: "world", sep: "", begin: 5, end: 5.5, joinsNext: true },
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it("applying the returned updates changes the lines", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "hello", sep: " ", begin: 0, end: 0.5 },
        { text: "world", begin: 0.5, end: 1 },
      ],
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "foo", begin: 2, end: 2.5 }],
    });
    const input = [lineA, lineB];
    const result = applyWordMoveAcrossLines(
      input,
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: { id: "w19", text: "world", sep: "", begin: 5, end: 5.5, joinsNext: true },
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    expect(applyUpdates(input, result.updates)).not.toEqual(input);
  });

  it("source line that becomes empty has no words and undefined begin/end via reconcileLine", () => {
    const lineA = createLine({
      id: "A",
      words: [{ text: "only", begin: 0, end: 0.5 }],
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "anchor", begin: 2, end: 2.5 }],
    });
    const moved: WordTiming = { id: "w20", text: "only", sep: "", begin: 5, end: 5.5, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 0,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const a = findById(applyUpdates([lineA, lineB], result.updates), "A");
    expect(roleWords(a, "main")).toBeUndefined();
    expect(mainTrack(a).begin).toBeUndefined();
    expect(mainTrack(a).end).toBeUndefined();
  });
});

// -- Edge cases ---------------------------------------------------------------

describe("applyWordMoveAcrossLines: edge cases", () => {
  it("accepts a move into an empty target line (no words, no begin/end)", () => {
    const lineA = createLine({
      id: "A",
      words: [
        { text: "hello", sep: " ", begin: 0, end: 0.5 },
        { text: "world", begin: 0.5, end: 1 },
      ],
    });
    const lineB = createLine({ id: "B", text: "" });
    const moved: WordTiming = { id: "w21", text: "world", sep: "", begin: 5, end: 5.5, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 1,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const b = findById(applyUpdates([lineA, lineB], result.updates), "B");
    expect(timedSyllables(mainTrack(b)).map((w) => w.text.trimEnd())).toEqual(["world"]);
  });

  it("rejects when target line is line-synced and target track is word", () => {
    const lineA = createLine({
      id: "A",
      words: [{ text: "moved", begin: 0, end: 0.5 }],
    });
    const lineB = createLine({
      id: "B",
      text: "synced line",
      begin: 8,
      end: 9,
    });
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 0,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: { id: "w22", text: "moved", sep: "", begin: 5, end: 5.5, joinsNext: true },
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected reject");
    expect(result.reject).toBe("line-synced-target");
  });

  it("does not falsely overlap an adjacent zero-width-boundary word", () => {
    const lineA = createLine({
      id: "A",
      words: [{ text: "moved", begin: 0, end: 0.5 }],
    });
    const lineB = createLine({
      id: "B",
      words: [{ text: "neighbor", begin: 2, end: 5 }],
    });
    const moved: WordTiming = { id: "w23", text: "moved", sep: "", begin: 5, end: 5, joinsNext: true };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 0,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    expect(result.ok).toBe(true);
  });

  it("returns ok with no changes when moves is empty", () => {
    const lineA = createLine({
      id: "A",
      words: [{ text: "only", begin: 0, end: 0.5 }],
    });
    const input = [lineA];
    const result = applyWordMoveAcrossLines(input, [], wholeSong, DEFAULT_SPLIT_CHARACTER, "comma");
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    expect(result.updates).toEqual([]);
  });
});

// -- Drawn lines --------------------------------------------------------------

describe("applyWordMoveAcrossLines: drawn lines", () => {
  const moveAlphaTo = (targetLineId: string) => ({
    sourceLineId: "A",
    sourceWordIndex: 0,
    sourceTrack: "word" as const,
    targetLineId,
    targetTrack: "word" as const,
    word: { id: newWordId(), text: "alpha", sep: "", begin: 6, end: 6.3, joinsNext: true },
  });

  it("returns updates for exactly the source and target lines", () => {
    const lines = [
      createLine({
        id: "A",
        words: [
          { text: "alpha", sep: " ", begin: 0.1, end: 0.4 },
          { text: "beta", begin: 0.4, end: 0.7 },
        ],
      }),
      createLine({ id: "B", text: "delta", words: [{ text: "delta", begin: 5, end: 5.4 }] }),
      createLine({ id: "U", text: "untouched", words: [{ text: "untouched", begin: 9, end: 10 }] }),
    ];
    const result = applyWordMoveAcrossLines(lines, [moveAlphaTo("B")], wholeSong, DEFAULT_SPLIT_CHARACTER, "comma");
    if (!result.ok) throw new Error("expected ok");
    expect(result.updates.map((u) => u.id)).toEqual(["A", "B"]);
  });

  it("regression D6: never includes an unrelated line-synced line", () => {
    const lines = [
      createLine({
        id: "A",
        words: [
          { text: "alpha", sep: " ", begin: 0.1, end: 0.4 },
          { text: "beta", begin: 0.4, end: 0.7 },
        ],
      }),
      createLine({ id: "B", text: "delta", words: [{ text: "delta", begin: 5, end: 5.4 }] }),
      createLine({ id: "C", text: "Line synced only", begin: 17, end: 20 }),
    ];
    const result = applyWordMoveAcrossLines(lines, [moveAlphaTo("B")], wholeSong, DEFAULT_SPLIT_CHARACTER, "comma");
    if (!result.ok) throw new Error("expected ok");
    expect(result.updates.some((u) => u.id === "C")).toBe(false);
  });

  it("regression D6 sibling: rejects a word-track target that is a line-synced source", () => {
    const lines = [
      createLine({
        id: "A",
        words: [
          { text: "alpha", sep: " ", begin: 0.1, end: 0.4 },
          { text: "beta", begin: 0.4, end: 0.7 },
        ],
      }),
      createLine({ id: "B", text: "delta", begin: 5, end: 5.4 }),
    ];
    const result = applyWordMoveAcrossLines(lines, [moveAlphaTo("B")], wholeSong, DEFAULT_SPLIT_CHARACTER, "comma");
    expect(result).toEqual({ ok: false, reject: "line-synced-target" });
  });

  it("rejects moving the only synthetic word out of a line-synced source", () => {
    const lines = [
      createLine({ id: "A", text: "Line synced only", begin: 1, end: 2 }),
      createLine({ id: "B", text: "delta", words: [{ text: "delta", begin: 5, end: 5.4 }] }),
    ];
    const result = applyWordMoveAcrossLines(lines, [moveAlphaTo("B")], wholeSong, DEFAULT_SPLIT_CHARACTER, "comma");
    expect(result).toEqual({ ok: false, reject: "line-synced-source" });
  });

  it("a background move onto a line-synced row leaves its main timing line-synced", () => {
    const lines = [
      createLine({ id: "A", text: "lead", words: [{ text: "lead", begin: 0, end: 1 }] }),
      createLine({ id: "B", text: "Line synced", begin: 5, end: 8 }),
    ];
    const result = applyWordMoveAcrossLines(
      lines,
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 0,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "bg",
          word: { id: "w24", text: "lead", sep: "", begin: 6, end: 7, joinsNext: true },
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    if (!result.ok) throw new Error("expected ok");
    const toB = result.updates.find((u) => u.id === "B")?.updates;
    expect(roleWords(updatedLine(toB), "main")).toBeUndefined();
    expect(roleWords(updatedLine(toB), "bg")?.map((w) => w.text)).toEqual(["lead"]);
  });
});

describe("applyWordMoveAcrossLines: partly synced lines", () => {
  it("regression: a word moved into a partly synced line keeps its untimed rest", () => {
    const lineA = createLine({ id: "A", words: [{ text: "lanterns", begin: 0, end: 0.5 }] });
    const lineB = createLine({
      id: "B",
      text: "Paper boats drift away",
      words: [{ text: "Paper", sep: " ", begin: 2, end: 2.5 }],
    });
    const moved: WordTiming = { id: "w99", text: "lanterns", sep: "", begin: 2.6, end: 3, joinsNext: false };
    const result = applyWordMoveAcrossLines(
      [lineA, lineB],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 0,
          sourceTrack: "word",
          targetLineId: "B",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    if (!result.ok) throw new Error("expected ok");
    const b = findById(applyUpdates([lineA, lineB], result.updates), "B");
    expect(mainTrack(b).syllables.map((syllable) => syllable.text)).toEqual([
      "Paper",
      "lanterns",
      "boats",
      "drift",
      "away",
    ]);
  });

  it("regression: moving the only timed background word keeps the background's untimed rest", () => {
    const line = createLine({
      id: "A",
      words: [{ text: "Forever", begin: 1, end: 2 }],
      backgroundText: "ooh the wind",
      backgroundWords: [{ text: "ooh", sep: " ", begin: 1.2, end: 1.5 }],
    });
    const moved: WordTiming = { id: "w98", text: "ooh", sep: "", begin: 2.2, end: 2.5, joinsNext: false };
    const result = applyWordMoveAcrossLines(
      [line],
      [
        {
          sourceLineId: "A",
          sourceWordIndex: 0,
          sourceTrack: "bg",
          targetLineId: "A",
          targetTrack: "word",
          word: moved,
        },
      ],
      wholeSong,
      DEFAULT_SPLIT_CHARACTER,
      "comma",
    );
    if (!result.ok) throw new Error("expected ok");
    const after = findById(applyUpdates([line], result.updates), "A");
    expect(backgroundTrack(after)?.syllables.map((syllable) => syllable.text)).toEqual(["the", "wind"]);
  });
});
