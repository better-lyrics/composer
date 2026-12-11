import type { LyricLine } from "@braccato/insync/line";
import { fieldsOfLine, lineFromFields } from "@braccato/insync/line-from-fields";
import { lineText } from "@braccato/insync/line-text";
import { mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { newWordId } from "@braccato/insync/word-id";
import { describe, expect, it } from "vitest";
import { fingerprintChanged, readAlignedTimings, timingFingerprint } from "@/domain/alignment/fingerprint";
import { alignmentBreakdown, alignmentReview } from "@/domain/alignment/review-state";
import { createLine } from "@/test/factories";
import { withFields } from "@/test/field-updates";

// -- Fixtures -----------------------------------------------------------------

function alignedLine(id: string, offset: number): LyricLine {
  return createLine({
    id,
    text: "Is this the real life?",
    words: [
      { text: "Is", sep: " ", begin: 12.41 + offset, end: 12.77 + offset },
      { text: "this", sep: " ", begin: 12.77 + offset, end: 13.02 + offset },
      { text: "the", sep: " ", begin: 13.02 + offset, end: 13.39 + offset },
      { text: "real", sep: " ", begin: 13.39 + offset, end: 14.11 + offset },
      { text: "life?", begin: 14.11 + offset, end: 15.88 + offset },
    ],
  });
}

function fingerprintsOf(lines: LyricLine[]): Record<string, string> {
  return Object.fromEntries(lines.map((line) => [line.id, timingFingerprint(line)]));
}

function nudged(line: LyricLine, by: number): LyricLine {
  const [first, ...rest] = timedSyllables(mainTrack(line));
  return createLine({
    id: line.id,
    text: lineText(line, DEFAULT_SPLIT_CHARACTER),
    words: [{ ...first, begin: first.begin + by }, ...rest],
  });
}

const SONG = Array.from({ length: 8 }, (_, i) => alignedLine(`L${i + 1}`, i * 4));

// -- alignmentReview ----------------------------------------------------------

describe("alignmentReview", () => {
  it("is untouched when every timed line still has its aligned timing", () => {
    const review = alignmentReview(SONG, fingerprintsOf(SONG));
    expect(review).toEqual({ tier: "untouched", untouchedCount: 8, timedCount: 8, firstUntouchedLineId: "L1" });
  });

  it("is mostly untouched while 75% or more of timed lines are unchanged", () => {
    const edited = SONG.map((line, i) => (i < 2 ? nudged(line, 0.05) : line));
    const review = alignmentReview(edited, fingerprintsOf(SONG));
    expect(review.tier).toBe("mostly-untouched");
    expect(review.untouchedCount).toBe(6);
    expect(review.firstUntouchedLineId).toBe("L3");
  });

  it("is reviewed once fewer than 75% of timed lines are unchanged", () => {
    const edited = SONG.map((line, i) => (i < 3 ? nudged(line, 0.05) : line));
    expect(alignmentReview(edited, fingerprintsOf(SONG)).tier).toBe("reviewed");
  });

  it("counts lines Auto-align never touched as reviewed lines", () => {
    const tapped = createLine({ id: "T1", text: "Caught in a landslide", begin: 50, end: 52 });
    const review = alignmentReview([...SONG, tapped], fingerprintsOf(SONG));
    expect(review).toMatchObject({ tier: "mostly-untouched", untouchedCount: 8, timedCount: 9 });
  });

  it("ignores text and metadata changes", () => {
    const retexted = SONG.map((line) => withFields(line, { agentId: "v2", backgroundText: "ooh" }));
    expect(alignmentReview(retexted, fingerprintsOf(SONG)).tier).toBe("untouched");
  });

  it("counts a background vocal timing edit as review", () => {
    const withBackground = SONG.map((line) =>
      createLine({
        ...fieldsOfLine(line, DEFAULT_SPLIT_CHARACTER),
        words: roleWords(line, "main"),
        backgroundText: "ooh",
        backgroundWords: [{ text: "ooh", begin: 15, end: 15.5 }],
      }),
    );
    const edited = withBackground.map((line, i) =>
      i < 3
        ? withFields(line, {
            backgroundWords: [{ id: newWordId(), text: "ooh", sep: "", begin: 15.1, end: 15.5, joinsNext: false }],
          })
        : line,
    );
    expect(alignmentReview(edited, fingerprintsOf(withBackground)).tier).toBe("reviewed");
  });

  it("is reviewed after the alignment is undone", () => {
    const beforeAlign = SONG.map((line) => nudged(line, -0.2));
    expect(alignmentReview(beforeAlign, fingerprintsOf(SONG)).tier).toBe("reviewed");
  });

  describe("edge cases", () => {
    it("is reviewed when no line is timed", () => {
      const untimed = [createLine({ id: "U1", text: "Open your eyes" })];
      expect(alignmentReview(untimed, {})).toEqual({
        tier: "reviewed",
        untouchedCount: 0,
        timedCount: 0,
        firstUntouchedLineId: null,
      });
    });

    it("ignores fingerprints of deleted lines", () => {
      const fingerprints = { ...fingerprintsOf(SONG), gone: "0.000-1.000" };
      expect(alignmentReview(SONG, fingerprints).tier).toBe("untouched");
    });
  });
});

// -- fingerprintChanged ------------------------------------------------------------

describe("fingerprintChanged", () => {
  it("is true only when the timing differs", () => {
    const line = SONG[0];
    expect(fingerprintChanged(line, nudged(line, 0.1))).toBe(true);
    expect(fingerprintChanged(undefined, line)).toBe(false);
  });

  it("regression: a linked sibling replaced with the same timing is not recorded as aligned", () => {
    const line = SONG[0];
    expect(
      fingerprintChanged(
        line,
        lineFromFields(
          { ...fieldsOfLine(line, DEFAULT_SPLIT_CHARACTER), text: "Is this the real life?" },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ),
    ).toBe(false);
  });
});

// -- readAlignedTimings -------------------------------------------------------

describe("readAlignedTimings", () => {
  it("keeps string entries and drops everything else", () => {
    expect(readAlignedTimings({ L1: "1.000-2.000", L2: 4, L3: null })).toEqual({ L1: "1.000-2.000" });
  });

  it("reads a missing or malformed record as empty", () => {
    expect(readAlignedTimings(undefined)).toEqual({});
    expect(readAlignedTimings("nope")).toEqual({});
    expect(readAlignedTimings([1, 2])).toEqual({});
  });
});

// -- alignmentBreakdown -------------------------------------------------------

describe("alignmentBreakdown", () => {
  it("splits timed lines into untouched, played, fixed and hand-synced", () => {
    const lines = SONG.map((line, i) => (i === 4 || i === 5 ? nudged(line, 0.05) : line));
    const { counts, untouchedIds, lineStates } = alignmentBreakdown(lines, fingerprintsOf(SONG.slice(0, 6)), [
      [12, 20],
    ]);
    expect(counts).toEqual({ untouched: 4, played: 2, fixed: 2, handSynced: 2 });
    expect(lineStates).toBe("ppuuffhh");
    expect([...untouchedIds]).toEqual(["L1", "L2", "L3", "L4"]);
  });

  it("regression: a line an agent timed is never counted as reviewed by a person, until a person changes it", () => {
    const agentTimed = SONG.map((line, i) => (i < 2 ? nudged(line, 0.05) : line));
    const agentTimings = fingerprintsOf(agentTimed.slice(0, 2));
    const { counts, untouchedIds, lineStates } = alignmentBreakdown(agentTimed, fingerprintsOf(SONG), [], agentTimings);
    expect(lineStates).toBe("aauuuuuu");
    expect(counts.fixed).toBe(0);
    expect(untouchedIds.has("L1")).toBe(true);
    expect(alignmentReview(agentTimed, fingerprintsOf(SONG), agentTimings).tier).toBe("untouched");

    const personEdited = agentTimed.map((line, i) => (i === 0 ? nudged(line, 0.05) : line));
    expect(alignmentBreakdown(personEdited, fingerprintsOf(SONG), [], agentTimings).lineStates).toBe("fauuuuuu");
  });

  it("counts only lines the export writes", () => {
    const blank = createLine({ id: "B1", text: "", begin: 60, end: 61 });
    expect(alignmentBreakdown([...SONG, blank], fingerprintsOf(SONG), []).counts.handSynced).toBe(0);
  });

  it("regression: a line timed only by its background counts as exported, played by the background's span", () => {
    const backgroundOnly = createLine({
      id: "H1",
      text: "Low tide",
      backgroundText: "hush now",
      backgroundWords: [
        { text: "hush", sep: " ", begin: 60.5, end: 60.8 },
        { text: "now", begin: 60.8, end: 61.1 },
      ],
    });
    const lines = [...SONG, backgroundOnly];
    const fingerprints = fingerprintsOf(lines);

    expect(alignmentBreakdown(lines, fingerprints, [[60, 62]]).lineStates).toBe("uuuuuuuup");
    expect(alignmentReview(lines, fingerprints).timedCount).toBe(
      alignmentBreakdown(lines, fingerprints, []).untouchedIds.size,
    );
  });
});
