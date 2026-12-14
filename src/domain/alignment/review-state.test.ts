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
  const alignedTimings = fingerprintsOf(SONG);
  const full: [number, number][] = [[0, 60]];

  it("requires a correction even after every Auto-aligned line has played", () => {
    expect(alignmentReview(SONG, { alignedTimings }, full)).toMatchObject({
      needsEdit: true,
      playedCount: 8,
      timedCount: 8,
      nextLineId: "L1",
    });
  });

  it("one correction still needs playback of every line, including manually timed lines", () => {
    const tapped = createLine({ id: "T1", text: "Caught in a landslide", begin: 50, end: 52 });
    const lines = [nudged(SONG[0], 0.05), ...SONG.slice(1), tapped];
    expect(alignmentReview(lines, { alignedTimings }, [[0, 45]])).toMatchObject({
      needsEdit: false,
      playedCount: 8,
      timedCount: 9,
      nextLineId: "T1",
    });
    expect(alignmentReview(lines, { alignedTimings }, full).nextLineId).toBeNull();
    expect(alignmentReview([...SONG, tapped], { alignedTimings }, full).needsEdit).toBe(true);
  });

  it("only current approvals for every automated line waive the correction, never playback or flags", () => {
    const state = { alignedTimings, timingReviews: fingerprintsOf(SONG.slice(1)) };
    expect(alignmentReview(SONG, state, full).needsEdit).toBe(true);
    const approved = { ...state, timingReviews: alignedTimings };
    expect(alignmentReview(SONG, approved, [[0, 20]])).toMatchObject({ needsEdit: false, nextLineId: "L3" });
    expect(alignmentReview(SONG, { ...approved, reviewFlags: { L4: "check this" } }, full).nextLineId).toBe("L4");
    expect(alignmentReview(SONG, approved, full).nextLineId).toBeNull();
    const changed = [nudged(SONG[0], 0.05), ...SONG.slice(1)];
    const agentTimings = fingerprintsOf(changed.slice(0, 1));
    expect(alignmentReview(changed, { ...approved, agentTimings }, full).needsEdit).toBe(true);
  });

  it("ignores text and metadata changes", () => {
    const retexted = SONG.map((line) => withFields(line, { agentId: "v2", backgroundText: "ooh" }));
    expect(alignmentReview(retexted, { alignedTimings }, full).needsEdit).toBe(true);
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
    expect(alignmentReview(edited, { alignedTimings: fingerprintsOf(withBackground) }, full).nextLineId).toBeNull();
  });

  it("is reviewed after the alignment is undone", () => {
    const beforeAlign = SONG.map((line) => nudged(line, -0.2));
    expect(alignmentReview(beforeAlign, { alignedTimings }, full).nextLineId).toBeNull();
  });

  describe("edge cases", () => {
    it("is reviewed when no line is timed", () => {
      const untimed = [createLine({ id: "U1", text: "Open your eyes" })];
      expect(alignmentReview(untimed, { alignedTimings }, []).nextLineId).toBeNull();
    });

    it("ignores deleted lines and leaves hand-timed songs alone", () => {
      expect(
        alignmentReview(SONG, { alignedTimings: { gone: "0.000-1.000" }, reviewFlags: { gone: "note" } }, [])
          .nextLineId,
      ).toBeNull();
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
    expect(
      alignmentReview(agentTimed, { alignedTimings: fingerprintsOf(SONG), agentTimings }, [[0, 60]]).needsEdit,
    ).toBe(true);

    const personEdited = agentTimed.map((line, i) => (i === 0 ? nudged(line, 0.05) : line));
    expect(alignmentBreakdown(personEdited, fingerprintsOf(SONG), [], agentTimings).lineStates).toBe("Fauuuuuu");
  });

  it("distinguishes playback from a person's correction even when only an agent timed the lines", () => {
    const lines = [SONG[0], SONG[1], nudged(SONG[2], 0.05)];
    const result = alignmentBreakdown(lines, {}, [[16, 24]], fingerprintsOf(SONG));
    expect(result).toEqual({
      lineStates: "aAF",
      counts: { untouched: 2, played: 1, fixed: 1, handSynced: 0 },
      untouchedIds: new Set(["L1", "L2"]),
    });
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
    expect(alignmentReview(lines, { alignedTimings: fingerprints }, []).timedCount).toBe(
      alignmentBreakdown(lines, fingerprints, []).untouchedIds.size,
    );
  });
});
