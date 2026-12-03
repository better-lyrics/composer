import type { LyricLine } from "@braccato/insync/line";
import { withSeededBackground } from "@braccato/insync/line-background";
import { mainBounds } from "@braccato/insync/line-bounds";
import { fieldsOfLine } from "@braccato/insync/line-from-fields";
import { lineText } from "@braccato/insync/line-text";
import { backgroundTrack, mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { withBackgroundTrack, withTrackSpan } from "@braccato/insync/line-track-writes";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import {
  commitGesture,
  type GestureCommit,
  type GestureContext,
  planGesture,
  type SyncGesture,
} from "@braccato/insync/sync-commit-gesture";
import { isSyncComplete } from "@braccato/insync/sync-slot-close";
import { wordFromSpaced } from "@braccato/insync/word-spaced-words";
import { describe, expect, it } from "vitest";
import { linesFromSavedV3 } from "@/lib/saved-project-v3";
import { createLine } from "@/test/factories";
import { changedFields, updatedLine } from "@/test/field-updates";

const word = (text: string, begin: number, end: number) => wordFromSpaced({ text, begin, end });
const DUR = 0.3;

function ctxAt(cursor: [number, number], time: number, jumped = false): GestureContext {
  return {
    cursor: { lineIndex: cursor[0], wordIndex: cursor[1] },
    jumped,
    time,
    defaultWordDuration: DUR,
    splitChar: DEFAULT_SPLIT_CHARACTER,
  };
}

function run(lines: LyricLine[], gesture: SyncGesture, cursor: [number, number], time: number, jumped = false) {
  return commitGesture(lines, gesture, ctxAt(cursor, time, jumped));
}

function apply(lines: LyricLine[], commit: GestureCommit | null): LyricLine[] {
  if (!commit) return lines;
  return lines.map((line) => {
    const update = commit.lineUpdates.find((u) => u.id === line.id);
    return update ? { ...line, ...update.updates } : line;
  });
}

function flatTimings(lines: LyricLine[]) {
  return lines.flatMap((l) => {
    const span = mainBounds(l);
    return (
      roleWords(l, "main") ??
      (span ? [{ text: lineText(l, DEFAULT_SPLIT_CHARACTER), begin: span.begin, end: span.end }] : [])
    );
  });
}

function expectMonotonic(lines: LyricLine[]) {
  const flat = flatTimings(lines);
  flat.forEach((w, i) => {
    expect(w.end, `${w.text} end >= begin`).toBeGreaterThanOrEqual(w.begin);
    if (i > 0) expect(w.begin, `${w.text} begins after previous end`).toBeGreaterThanOrEqual(flat[i - 1].end);
  });
}

describe("tap-word", () => {
  it("writes the first word of an untimed line with a provisional end", () => {
    const lines = [createLine({ id: "l0", text: "one two" })];
    const commit = run(lines, "tap-word", [0, 0], 1);
    expect(changedFields(commit!.lineUpdates, lines)).toEqual([
      { id: "l0", updates: { words: [word("one ", 1, 1 + DUR)] } },
    ]);
    expect(commit?.nextCursor).toEqual({ lineIndex: 0, wordIndex: 1 });
    expect(commit?.nextJumped).toBe(false);
    expect(commit?.clampedTo).toBeNull();
  });

  it("regression: a tap after a reload joins the syllable before it again", () => {
    const lines = linesFromSavedV3([
      { id: "l0", text: "hel|lo you", agentId: "v1", words: [{ text: "hel", begin: 1, end: 1.3 }] },
    ]);
    const words = roleWords(apply(lines, run(lines, "tap-word", [0, 1], 2))[0], "main");
    expect(words?.map((w) => [w.text, w.joinsNext])).toEqual([
      ["hel", true],
      ["lo", false],
    ]);
  });

  it("closes the previous word in the same line with one update", () => {
    const lines = [createLine({ id: "l0", text: "one two", words: [word("one ", 1, 1.3)] })];
    const commit = run(lines, "tap-word", [0, 1], 2);
    expect(changedFields(commit!.lineUpdates, lines)).toEqual([
      { id: "l0", updates: { words: [word("one ", 1, 2), word("two", 2, 2.3)] } },
    ]);
  });

  it("closes the previous line's last word across a blank line", () => {
    const lines = [
      createLine({ id: "l0", text: "a", words: [word("a", 1, 1.3)] }),
      createLine({ id: "blank", text: "" }),
      createLine({ id: "l2", text: "b" }),
    ];
    const commit = run(lines, "tap-word", [2, 0], 2);
    expect(changedFields(commit!.lineUpdates, lines)).toContainEqual({
      id: "l0",
      updates: { words: [word("a", 1, 2)] },
    });
    expect(changedFields(commit!.lineUpdates, lines)).toContainEqual({
      id: "l2",
      updates: { words: [word("b", 2, 2.3)] },
    });
    expect(commit?.lineUpdates).toHaveLength(2);
  });

  it("regression D5: a tap behind the previous word is clamped to its end and flagged", () => {
    const lines = [createLine({ id: "l0", text: "a b c", words: [word("a ", 5, 6), word("b ", 6, 6.3)] })];
    const commit = run(lines, "tap-word", [0, 2], 1);
    expect(commit?.clampedTo).toBe(6.3);
    expectMonotonic(apply(lines, commit));
  });

  it("regression: early taps one after another never leave a word without length", () => {
    let lines = [createLine({ id: "l0", text: "wait for the morning", words: [word("wait ", 24.2, 24.5)] })];
    for (const wordIndex of [1, 2, 3]) lines = apply(lines, run(lines, "tap-word", [0, wordIndex], 20));
    const words = timedSyllables(mainTrack(lines[0]));
    expect(words).toHaveLength(4);
    for (const w of words) expect(w.end, w.text).toBeGreaterThan(w.begin);
    expectMonotonic(lines);
  });

  it("refuses an early tap when the previous word leaves it no room", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 5, 5)] })];
    expect(planGesture(lines, "tap-word", ctxAt([0, 1], 1))).toBe("no-room");
  });

  it("opens an early hold at the previous word's end even when the next word starts there", () => {
    const lines = [
      createLine({ id: "l0", text: "a b c", words: [word("a ", 5, 6), word("b ", 6, 6), word("c", 6, 7)] }),
    ];
    const commit = commitGesture(lines, "hold-start", ctxAt([0, 1], 4));
    expect(timedSyllables(mainTrack(apply(lines, commit)[0]))[1]).toEqual(word("b ", 6, 6));
    expect(commit?.clampedTo).toBe(6);
  });

  it("starts a line before the previous line's last word and leaves that word alone", () => {
    const lines = [
      createLine({ id: "l0", text: "a b", words: [word("a ", 5, 6), word("b", 6, 6.3)] }),
      createLine({ id: "l1", text: "c d" }),
    ];
    const commit = run(lines, "tap-word", [1, 0], 2);
    expect(commit?.clampedTo).toBeNull();
    expect(changedFields(commit!.lineUpdates, lines)).toEqual([
      { id: "l1", updates: { words: [word("c ", 2, 2 + DUR)] } },
    ]);
  });

  it("gives a held last word the default length when the next line starts before it", () => {
    const lines = [
      createLine({ id: "l0", text: "a b", words: [word("a ", 5, 6), word("b", 6, 6)] }),
      createLine({ id: "l1", text: "c d" }),
    ];
    const commit = run(lines, "tap-word", [1, 0], 2);
    expect(changedFields(commit!.lineUpdates, lines)).toContainEqual({
      id: "l0",
      updates: { words: [word("a ", 5, 6), word("b", 6, 6 + DUR)] },
    });
    expect(commit?.clampedTo).toBeNull();
  });

  it("regression D3: a jumped re-record leaves earlier words intact and clamps to the previous end", () => {
    const texts = ["I ", "heard ", "the ", "rumors ", "going ", "round"];
    const lines = [
      createLine({
        id: "l0",
        text: "I heard the rumors going round",
        words: texts.map((t, i) => word(t, 1 + i, 2 + i)),
      }),
    ];
    const commit = run(lines, "tap-word", [0, 3], 2.6, true);
    const after = apply(lines, commit);
    expect(commit?.clampedTo).toBe(4);
    for (const w of roleWords(after[0], "main")?.slice(0, 3) ?? []) expect(w.end - w.begin).toBeGreaterThan(0);
    expect(timedSyllables(mainTrack(after[0])).map((w) => w.text + w.sep)).toEqual(texts);
  });

  it("a jumped tap after the previous end leaves the previous word untouched", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 3, 4)] })];
    const after = apply(lines, run(lines, "tap-word", [0, 1], 2.5, true));
    expect(timedSyllables(mainTrack(after[0]))[0]).toEqual(word("a ", 1, 2));
    expect(timedSyllables(mainTrack(after[0]))[1].begin).toBe(2.5);
  });

  it("caps a re-recorded word's end at the next word's begin instead of pushing it", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 2.1, 3)] })];
    const after = apply(lines, run(lines, "tap-word", [0, 0], 2, true));
    expect(timedSyllables(mainTrack(after[0]))).toEqual([word("a ", 2, 2.1), word("b", 2.1, 3)]);
  });

  it("keeps existing word fields when re-recording in place", () => {
    const lines = [
      createLine({ id: "l0", text: "a b", words: [{ ...word("a ", 1, 2), explicit: true }, word("b", 2, 3)] }),
    ];
    const after = apply(lines, run(lines, "tap-word", [0, 0], 1.5, true));
    expect(timedSyllables(mainTrack(after[0]))[0]).toMatchObject({ explicit: true, begin: 1.5 });
  });

  it("invariant: never writes text or backgroundText", () => {
    const lines = [createLine({ id: "l0", text: "a b", backgroundText: "oh" })];
    const commit = run(lines, "tap-word", [0, 0], 1);
    for (const u of commit?.lineUpdates ?? []) {
      expect(u.updates).not.toHaveProperty("text");
      expect(u.updates).not.toHaveProperty("backgroundText");
    }
  });

  it("invariant: at most one update per line id", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 1, 1.3)] })];
    const ids = run(lines, "tap-word", [0, 1], 2)?.lineUpdates.map((u) => u.id) ?? [];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("rule 8: does not re-seed an untimed line that already has background words", () => {
    const lines = [createLine({ id: "l0", text: "a", backgroundText: "oh", backgroundWords: [word("oh", 7, 8)] })];
    const updates = run(lines, "tap-word", [0, 0], 1)?.lineUpdates[0].updates;
    expect(updates).not.toHaveProperty("backgroundWords");
  });

  it("seeds background words when a line gets its first timing", () => {
    const lines = [createLine({ id: "l0", text: "a", backgroundText: "oh" })];
    const updates = run(lines, "tap-word", [0, 0], 1)?.lineUpdates[0].updates;
    expect(roleWords(updatedLine(updates), "bg")?.[0].begin).toBe(1);
  });

  it("regression: a tap near the song end seeds the background no later than the song end", () => {
    const lines = [createLine({ id: "l0", text: "Over the river", backgroundText: "oh oh yeah" })];
    const commit = commitGesture(lines, "tap-word", {
      cursor: { lineIndex: 0, wordIndex: 0 },
      jumped: false,
      time: 29.6,
      defaultWordDuration: DUR,
      splitChar: DEFAULT_SPLIT_CHARACTER,
      songEnd: 30,
    });
    const background = roleWords(updatedLine(commit?.lineUpdates[0].updates), "bg") ?? [];
    expect(background).toHaveLength(3);
    expect(Math.max(...background.map((syllable) => syllable.end))).toBeCloseTo(30, 9);
  });

  it("regression: re-writing slot 0 of a timed line seeds background words it never stored", () => {
    const lines = [createLine({ id: "l0", text: "a", words: [word("a", 20, 21)], backgroundText: "oh" })];
    const updates = run(lines, "tap-word", [0, 0], 5)?.lineUpdates[0].updates;
    expect(roleWords(updatedLine(updates), "bg")?.[0].begin).toBe(5);
  });

  it("regression: the first tap times the untimed background syllables in place, keeping their ids", () => {
    const lines = [createLine({ id: "l0", text: "hello world", backgroundText: "oh yeah" })];
    const before = backgroundTrack(lines[0])!.syllables.map((syllable) => syllable.id);
    const after = apply(lines, run(lines, "tap-word", [0, 0], 1));
    expect(timedSyllables(backgroundTrack(after[0])).map((syllable) => syllable.id)).toEqual(before);
  });

  it("P3: re-writing slot 0 of a timed line shifts background words by the main delta", () => {
    const lines = [
      createLine({
        id: "l0",
        text: "hello world",
        begin: 26,
        end: 28,
        backgroundText: "oh oh",
        backgroundWords: [word("oh ", 26.5, 27.25), word("oh", 27.25, 28)],
      }),
    ];
    const after = apply(lines, run(lines, "tap-word", [0, 0], 5));
    expect(timedSyllables(backgroundTrack(after[0]))).toEqual([word("oh ", 5.5, 6.25), word("oh", 6.25, 7)]);
    expect(mainTrack(after[0]).begin).toBeUndefined();
  });

  it("returns null when the cursor was not resolved and points past the timed words", () => {
    const lines = [createLine({ id: "l0", text: "a b c", words: [word("a ", 1, 2)] })];
    expect(run(lines, "tap-word", [0, 2], 3)).toBeNull();
  });

  it("returns null past the end, on a blank line, and past the text", () => {
    const lines = [createLine({ id: "l0", text: "a" }), createLine({ id: "blank", text: "" })];
    expect(run(lines, "tap-word", [2, 0], 1)).toBeNull();
    expect(run(lines, "tap-word", [1, 0], 1)).toBeNull();
    expect(run(lines, "tap-word", [0, 1], 1)).toBeNull();
  });
});

describe("tap-line", () => {
  it("opens an untimed line at the tap and closes the previous line", () => {
    const lines = [createLine({ id: "l0", text: "first", begin: 5, end: 5 }), createLine({ id: "l1", text: "second" })];
    const commit = run(lines, "tap-line", [1, 0], 7);
    expect(changedFields(commit!.lineUpdates, lines)).toContainEqual({ id: "l0", updates: { end: 7 } });
    expect(changedFields(commit!.lineUpdates, lines)).toContainEqual({ id: "l1", updates: { begin: 7, end: 7 } });
    expect(commit?.nextCursor).toEqual({ lineIndex: 2, wordIndex: 0 });
  });

  it("regression: a tap after the song's last line ends that line instead of leaving it zero length", () => {
    const lines = [createLine({ id: "l0", text: "first", begin: 2, end: 5 }), createLine({ id: "l1", text: "last" })];
    const opened = apply(lines, run(lines, "tap-line", [1, 0], 5));
    const commit = run(opened, "tap-line", [2, 0], 7.2);
    expect(changedFields(commit!.lineUpdates, opened)).toEqual([{ id: "l1", updates: { end: 7.2 } }]);
    expect(commit?.nextCursor).toEqual({ lineIndex: 2, wordIndex: 0 });
  });

  it("regression: a tap after a re-recorded zero-length word-synced last line ends its word", () => {
    const lines = [
      createLine({ id: "l0", text: "first", begin: 2, end: 5 }),
      createLine({ id: "l1", text: "last", words: [word("last", 8, 8)] }),
    ];
    const opened = apply(lines, run(lines, "tap-line", [1, 0], 5));
    const commit = run(opened, "tap-line", [2, 0], 7.2);
    expect(changedFields(commit!.lineUpdates, opened)).toEqual([
      { id: "l1", updates: { words: [word("last", 5, 7.2)] } },
    ]);
    expect(isSyncComplete(apply(opened, commit), { lineIndex: 2, wordIndex: 0 }, "line", DEFAULT_SPLIT_CHARACTER)).toBe(
      true,
    );
  });

  it("regression D5: a backwards line tap behind a line with no length yet is refused", () => {
    const lines = [createLine({ id: "l0", text: "first", begin: 5, end: 5 }), createLine({ id: "l1", text: "second" })];
    expect(planGesture(lines, "tap-line", ctxAt([1, 0], 2))).toBe("no-room");
  });

  it("regression T10: a word-synced line moves as a whole instead of being discarded", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 20, 21), word("b", 21, 22)] })];
    const after = apply(lines, run(lines, "tap-line", [0, 0], 3));
    expect(timedSyllables(mainTrack(after[0]))).toEqual([word("a ", 3, 4), word("b", 4, 5)]);
  });

  it("P3: a line-synced line moves with its background words", () => {
    const lines = [
      createLine({
        id: "l0",
        text: "a",
        begin: 10,
        end: 12,
        backgroundText: "oh",
        backgroundWords: [word("oh", 11, 12)],
      }),
    ];
    const after = apply(lines, run(lines, "tap-line", [0, 0], 4));
    expect(fieldsOfLine(after[0], DEFAULT_SPLIT_CHARACTER)).toMatchObject({
      begin: 4,
      end: 6,
      backgroundWords: [word("oh", 5, 6)],
    });
  });

  it("regression: moving a line-synced line seeds a background span it never stored", () => {
    const lines = [createLine({ id: "l0", text: "a", begin: 10, end: 12, backgroundText: "oh" })];
    const after = apply(lines, run(lines, "tap-line", [0, 0], 4));
    expect(fieldsOfLine(after[0], DEFAULT_SPLIT_CHARACTER)).toMatchObject({ begin: 4, end: 6, backgroundText: "oh" });
    expect(backgroundTrack(after[0])).toMatchObject({ begin: 5, end: 6 });
  });

  it("regression: a word-mode tap never moves a background span before zero", () => {
    const seeded = withSeededBackground(
      createLine({ id: "l0", text: "a", begin: 10, end: 14, backgroundText: "oh" }),
      DEFAULT_SPLIT_CHARACTER,
    );
    const lines = [withBackgroundTrack(seeded, withTrackSpan(backgroundTrack(seeded)!, 6, 8))];
    const after = apply(lines, run(lines, "tap-word", [0, 0], 1));
    expect(backgroundTrack(after[0])).toMatchObject({ begin: 0, end: 2 });
  });

  it("a word-mode tap moves a line-synced background span with its line", () => {
    const lines = [
      withSeededBackground(
        createLine({ id: "l0", text: "a", begin: 10, end: 12, backgroundText: "oh" }),
        DEFAULT_SPLIT_CHARACTER,
      ),
    ];
    const after = apply(lines, run(lines, "tap-word", [0, 0], 4));
    expect(backgroundTrack(after[0])).toMatchObject({ begin: 5, end: 6 });
  });

  it("closes a word-synced previous line's last word in line mode", () => {
    const lines = [
      createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 2, 2.3)] }),
      createLine({ id: "l1", text: "c" }),
    ];
    const commit = run(lines, "tap-line", [1, 0], 4);
    expect(changedFields(commit!.lineUpdates, lines)).toContainEqual({
      id: "l0",
      updates: { words: [word("a ", 1, 2), word("b", 2, 4)] },
    });
  });

  it("regression I1: after a word-synced line, the floor is its last word's end, never its first word", () => {
    const lines = [
      createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 5, 6)] }),
      createLine({ id: "l1", text: "c" }),
    ];
    const commit = run(lines, "tap-line", [1, 0], 3);
    expect(commit?.clampedTo).toBe(6);
    expectMonotonic(apply(lines, commit));
  });

  it("rule 2: after a jump, a tap before the previous line begins is clamped to that line's end", () => {
    const lines = [createLine({ id: "l0", text: "first", begin: 2, end: 4 }), createLine({ id: "l1", text: "second" })];
    const commit = run(lines, "tap-line", [1, 0], 1, true);
    expect(commit?.clampedTo).toBe(4);
    expect(changedFields(commit!.lineUpdates, lines)).toEqual([{ id: "l1", updates: { begin: 4, end: 4 } }]);
  });

  it("after a jump, a tap inside the previous line trims that line's end", () => {
    const lines = [createLine({ id: "l0", text: "first", begin: 1, end: 4 }), createLine({ id: "l1", text: "second" })];
    const commit = run(lines, "tap-line", [1, 0], 3, true);
    expect(commit?.clampedTo).toBeNull();
    expect(apply(lines, commit).map((l) => [mainTrack(l).begin, mainTrack(l).end])).toEqual([
      [1, 3],
      [3, 3],
    ]);
  });

  it("after a jump the previous line is untouched", () => {
    const lines = [createLine({ id: "l0", text: "first", begin: 1, end: 2 }), createLine({ id: "l1", text: "second" })];
    const ids = run(lines, "tap-line", [1, 0], 3, true)?.lineUpdates.map((u) => u.id);
    expect(ids).toEqual(["l1"]);
  });
});

describe("hold gestures", () => {
  it("hold-start opens the word with end = begin and keeps the cursor", () => {
    const lines = [createLine({ id: "l0", text: "a b" })];
    const commit = run(lines, "hold-start", [0, 0], 1);
    expect(changedFields(commit!.lineUpdates, lines)).toEqual([{ id: "l0", updates: { words: [word("a ", 1, 1)] } }]);
    expect(commit?.nextCursor).toEqual({ lineIndex: 0, wordIndex: 0 });
  });

  it("regression T3: hold-start on the next line closes a tapped previous word", () => {
    const lines = [
      createLine({ id: "l0", text: "a b", words: [word("a ", 5, 6), word("b", 6, 6.3)] }),
      createLine({ id: "l1", text: "c d" }),
    ];
    const after = apply(lines, run(lines, "hold-start", [1, 0], 6.1));
    expect(timedSyllables(mainTrack(after[0]))[1].end).toBe(6.1);
  });

  it("a forward hold-start mid-line trims an overlapping previous word in the same line", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 1, 1.3)] })];
    const commit = run(lines, "hold-start", [0, 1], 1.2);
    expect(changedFields(commit!.lineUpdates, lines)).toEqual([
      { id: "l0", updates: { words: [word("a ", 1, 1.2), word("b", 1.2, 1.2)] } },
    ]);
  });

  it("a forward hold-start closes a previous word that is still open", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 1, 1)] })];
    const after = apply(lines, run(lines, "hold-start", [0, 1], 2));
    expect(timedSyllables(mainTrack(after[0]))[0]).toEqual(word("a ", 1, 2));
  });

  it("a forward hold-start closes an open line-synced previous line", () => {
    const lines = [createLine({ id: "l0", text: "a", begin: 1, end: 1 }), createLine({ id: "l1", text: "b" })];
    const after = apply(lines, run(lines, "hold-start", [1, 0], 2));
    expect(mainTrack(after[0]).end).toBe(2);
  });

  it("hold-start keeps the jumped flag until the hold ends", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 2, 3)] })];
    expect(run(lines, "hold-start", [0, 1], 2, true)?.nextJumped).toBe(true);
  });

  it("hold-end closes the held word at the release time and advances", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 1, 1)] })];
    const commit = run(lines, "hold-end", [0, 0], 2);
    expect(timedSyllables(mainTrack(apply(lines, commit)[0]))[0]).toEqual(word("a ", 1, 2));
    expect(commit?.nextCursor).toEqual({ lineIndex: 0, wordIndex: 1 });
  });

  it("regression: a hold released before its snapped start keeps a tap's length", () => {
    const lines = [createLine({ id: "l0", text: "a b c", words: [word("a ", 5, 5.3), word("b ", 5.3, 5.3)] })];
    const commit = run(lines, "hold-end", [0, 1], 5.1);
    expect(timedSyllables(mainTrack(apply(lines, commit)[0]))[1]).toEqual(word("b ", 5.3, 5.3 + DUR));
    expect(commit?.clampedTo).toBe(5.3);
  });

  it("regression: a hold-tap before the held word's start never leaves it without length", () => {
    const lines = [createLine({ id: "l0", text: "a b c", words: [word("a ", 5, 5.3), word("b ", 5.3, 5.3)] })];
    const commit = run(lines, "hold-tap", [0, 1], 5.1);
    const words = timedSyllables(mainTrack(apply(lines, commit)[0]));
    expect(words[1]).toEqual(word("b ", 5.3, 5.3 + DUR));
    expect(words[2].begin).toBe(5.3 + DUR);
    expect(commit?.nextCursor).toEqual({ lineIndex: 0, wordIndex: 2 });
  });

  it("hold-end never ends a word before it begins", () => {
    const lines = [createLine({ id: "l0", text: "a", words: [word("a", 3, 3)] })];
    const commit = run(lines, "hold-end", [0, 0], 1);
    expect(timedSyllables(mainTrack(apply(lines, commit)[0]))[0]).toEqual(word("a", 3, 3 + DUR));
    expect(commit?.clampedTo).toBe(3);
  });

  it("hold-tap closes the held word and opens the next one in the same line with one update", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 1, 1)] })];
    const commit = run(lines, "hold-tap", [0, 0], 2);
    expect(changedFields(commit!.lineUpdates, lines)).toEqual([
      { id: "l0", updates: { words: [word("a ", 1, 2), word("b", 2, 2)] } },
    ]);
    expect(commit?.nextCursor).toEqual({ lineIndex: 0, wordIndex: 1 });
  });

  it("regression T3 sibling: hold-tap into an already synced line keeps that line's other words", () => {
    const lines = [
      createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 2, 2)] }),
      createLine({ id: "l1", text: "c d", words: [word("c ", 10, 11), word("d", 11, 12)] }),
    ];
    const after = apply(lines, run(lines, "hold-tap", [0, 1], 3));
    expect(timedSyllables(mainTrack(after[1])).map((w) => w.text + w.sep)).toEqual(["c ", "d"]);
    expect(timedSyllables(mainTrack(after[1]))[0]).toEqual(word("c ", 3, 3));
    expect(timedSyllables(mainTrack(after[0]))[1]).toEqual(word("b", 2, 3));
  });

  it("hold-end and hold-tap return null when no word is held at the cursor", () => {
    const lines = [createLine({ id: "l0", text: "a b" })];
    expect(run(lines, "hold-end", [0, 0], 1)).toBeNull();
    expect(run(lines, "hold-tap", [0, 0], 1)).toBeNull();
  });
});

describe("ported behaviour", () => {
  it("re-syncs from the middle: overwrites in place, closes the prior word, and preserves later words", () => {
    const lines = [
      createLine({
        id: "l0",
        text: "one two three",
        words: [word("one ", 0, 1), word("two ", 1, 2), word("three", 2, 3)],
      }),
    ];
    const after = apply(lines, run(lines, "tap-word", [0, 1], 1.2));
    expect(timedSyllables(mainTrack(after[0]))).toEqual([
      word("one ", 0, 1.2),
      word("two ", 1.2, 1.5),
      word("three", 2, 3),
    ]);
  });

  it("squeezes later words forward when a redo lands past the next word", () => {
    const lines = [
      createLine({
        id: "l0",
        text: "one two three",
        words: [word("one ", 0, 1), word("two ", 1, 2), word("three", 2, 3)],
      }),
    ];
    const after = apply(lines, run(lines, "tap-word", [0, 1], 5));
    expect(timedSyllables(mainTrack(after[0]))).toEqual([
      word("one ", 0, 5),
      word("two ", 5, 5 + DUR),
      // Squeezed words keep their length instead of collapsing to zero.
      word("three", 5 + DUR, 6 + DUR),
    ]);
  });

  it("invariant: keeps every word chronologically ordered whatever the redo time", () => {
    const base = createLine({
      id: "l0",
      text: "one two three",
      words: [word("one ", 0, 1), word("two ", 1, 2), word("three", 2, 3)],
    });
    for (const wordIndex of [0, 1, 2]) {
      for (const time of [0, 0.5, 1.5, 2.5, 10]) {
        expectMonotonic(apply([base], run([base], "tap-word", [0, wordIndex], time, true)));
      }
    }
  });

  it("invariant: does not mutate the input lines array or its line objects", () => {
    const line = createLine({ id: "l0", text: "one two", words: [word("one ", 1, 1.3)] });
    const lines = [line];
    const snapshot = structuredClone(lines);
    run(lines, "tap-word", [0, 1], 2);
    run(lines, "hold-start", [0, 1], 2);
    expect(lines).toEqual(snapshot);
  });

  it("opens the first word at the held time without leaving it ending before it begins", () => {
    const lines = [createLine({ id: "l0", text: "one", words: [word("one", 0, 1)] })];
    const after = apply(lines, run(lines, "hold-start", [0, 0], 5));
    expect(timedSyllables(mainTrack(after[0]))).toEqual([word("one", 5, 5)]);
  });

  it("redo at a mid-line word overwrites it in place and preserves later words", () => {
    const lines = [
      createLine({
        id: "l0",
        text: "one two three",
        words: [word("one ", 0, 1), word("two ", 1, 2), word("three", 2, 3)],
      }),
    ];
    const after = apply(lines, run(lines, "hold-start", [0, 1], 1.5, true));
    expect(timedSyllables(mainTrack(after[0]))).toEqual([
      word("one ", 0, 1),
      word("two ", 1.5, 1.5),
      word("three", 2, 3),
    ]);
  });

  it("squeezes later words forward when a re-held word lands past them", () => {
    const lines = [
      createLine({
        id: "l0",
        text: "one two three",
        words: [word("one ", 0, 1), word("two ", 1, 2), word("three", 2, 3)],
      }),
    ];
    const after = apply(lines, run(lines, "hold-start", [0, 1], 5, true));
    // Squeezed words keep their length instead of collapsing to zero.
    expect(timedSyllables(mainTrack(after[0]))).toEqual([word("one ", 0, 1), word("two ", 5, 5), word("three", 5, 6)]);
  });

  it("regression: preserves explicit and joinsNext when re-holding a mid-line word", () => {
    const lines = [
      createLine({
        id: "l0",
        text: "one two three|teen",
        words: [word("one ", 0, 1), word("two ", 1, 2), { ...word("three", 2, 3), explicit: true, joinsNext: true }],
      }),
    ];
    const after = apply(lines, run(lines, "hold-start", [0, 2], 5, true));
    expect(timedSyllables(mainTrack(after[0]))[2]).toMatchObject({ explicit: true, joinsNext: true });
  });

  it("regression: hold and tap agree on which metadata survives a mid-line redo", () => {
    const lines = [
      createLine({
        id: "l0",
        text: "one two",
        words: [word("one ", 0, 1), { ...word("two ", 1, 2), explicit: true, joinsNext: true }],
      }),
    ];
    const held = roleWords(apply(lines, run(lines, "hold-start", [0, 1], 5, true))[0], "main")?.[1];
    const tapped = roleWords(apply(lines, run(lines, "tap-word", [0, 1], 5, true))[0], "main")?.[1];
    expect(held?.explicit).toBe(tapped?.explicit);
    expect(held?.joinsNext).toBe(tapped?.joinsNext);
  });

  it("squeezes later words forward when the closed word overruns them", () => {
    const lines = [
      createLine({
        id: "l0",
        text: "one two three",
        words: [word("one ", 0, 1), word("two ", 1, 1), word("three", 3, 4)],
      }),
    ];
    const after = apply(lines, run(lines, "hold-end", [0, 1], 5));
    // Squeezed words keep their length instead of collapsing to zero.
    expect(timedSyllables(mainTrack(after[0]))).toEqual([word("one ", 0, 1), word("two ", 1, 5), word("three", 5, 6)]);
  });

  it("preserves explicit and joinsNext on the word hold-end closes", () => {
    const lines = [
      createLine({ id: "l0", text: "one|der", words: [{ ...word("one", 5, 5), explicit: true, joinsNext: true }] }),
    ];
    const after = apply(lines, run(lines, "hold-end", [0, 0], 6));
    expect(timedSyllables(mainTrack(after[0]))[0]).toEqual({
      text: "one",
      sep: "",
      begin: 5,
      end: 6,
      explicit: true,
      joinsNext: true,
    });
  });
});

describe("hold gestures · regressions", () => {
  it("regression: hold-start keeps the gap a release left in the same line", () => {
    const lines = [createLine({ id: "l0", text: "oh my", words: [word("oh ", 1, 2)] })];
    const after = apply(lines, run(lines, "hold-start", [0, 1], 3));
    expect(timedSyllables(mainTrack(after[0]))).toEqual([word("oh ", 1, 2), word("my", 3, 3)]);
  });

  it("regression: hold-start keeps the gap a release left on the previous line", () => {
    const lines = [
      createLine({ id: "l0", text: "beau|ti", words: [word("beau", 1, 2), word("ti", 2, 3)] }),
      createLine({ id: "l1", text: "x y" }),
    ];
    const after = apply(lines, run(lines, "hold-start", [1, 0], 4));
    expect(timedSyllables(mainTrack(after[0]))[1]).toEqual(word("ti", 2, 3));
    expect(timedSyllables(mainTrack(after[1]))[0]).toEqual(word("x ", 4, 4));
  });

  it("regression: hold-start keeps a tapped word's provisional end when it ends before the hold", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 1, 1.3)] })];
    const after = apply(lines, run(lines, "hold-start", [0, 1], 2));
    expect(timedSyllables(mainTrack(after[0]))[0]).toEqual(word("a ", 1, 1.3));
  });

  it("gapless holds stay monotonic across a release and a new hold", () => {
    let lines = [createLine({ id: "l0", text: "beau|ti|ful day" })];
    lines = apply(lines, run(lines, "hold-start", [0, 0], 5));
    lines = apply(lines, run(lines, "hold-tap", [0, 0], 6));
    lines = apply(lines, run(lines, "hold-tap", [0, 1], 7));
    lines = apply(lines, run(lines, "hold-end", [0, 2], 8));
    lines = apply(lines, run(lines, "hold-start", [0, 3], 9));
    lines = apply(lines, run(lines, "hold-end", [0, 3], 10));
    expect(timedSyllables(mainTrack(lines[0])).map((w) => [w.begin, w.end])).toEqual([
      [5, 6],
      [6, 7],
      [7, 8],
      [9, 10],
    ]);
    expectMonotonic(lines);
  });
});

describe("re-record after a jump · regressions", () => {
  it("regression: moves a late tapped word earlier and trims the word before it", () => {
    const lines = [
      createLine({ id: "l0", text: "a b c", words: [word("a ", 1, 2), word("b ", 2, 3), word("c", 3, 3.3)] }),
    ];
    const commit = run(lines, "tap-word", [0, 1], 1.6, true);
    expect(commit?.clampedTo).toBeNull();
    expect(timedSyllables(mainTrack(apply(lines, commit)[0]))).toEqual([
      word("a ", 1, 1.6),
      word("b ", 1.6, 1.6 + DUR),
      word("c", 3, 3.3),
    ]);
  });

  it("regression: moves the first word of a line earlier into the previous line's last word", () => {
    const lines = [
      createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 2, 3)] }),
      createLine({ id: "l1", text: "c", words: [word("c", 3, 4)] }),
    ];
    const after = apply(lines, run(lines, "tap-word", [1, 0], 2.5, true));
    expect(timedSyllables(mainTrack(after[0]))[1]).toEqual(word("b", 2, 2.5));
    expect(timedSyllables(mainTrack(after[1]))[0].begin).toBe(2.5);
  });

  it("regression: a re-held word can start earlier too", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 2, 3)] })];
    const after = apply(lines, run(lines, "hold-start", [0, 1], 1.5, true));
    expect(timedSyllables(mainTrack(after[0]))).toEqual([word("a ", 1, 1.5), word("b", 1.5, 1.5)]);
  });

  it("a re-record tap at the previous word's begin is early and snaps to that word's end", () => {
    const lines = [createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 2, 3)] })];
    const commit = run(lines, "tap-word", [0, 1], 1, true);
    expect(commit?.clampedTo).toBe(2);
    expect(timedSyllables(mainTrack(apply(lines, commit)[0]))[0]).toEqual(word("a ", 1, 2));
  });

  it("regression: leaves a zero-length word on the previous line alone after a jump", () => {
    const lines = [
      createLine({ id: "l0", text: "a b", words: [word("a ", 10, 14), word("b", 14, 14)] }),
      createLine({ id: "l1", text: "d", words: [word("d", 30, 31)] }),
    ];
    const commit = run(lines, "tap-word", [1, 0], 30, true);
    expect(commit?.lineUpdates.map((u) => u.id)).toEqual(["l1"]);
  });

  it("regression: leaves a zero-length word in the same line alone after a jump", () => {
    const lines = [
      createLine({ id: "l0", text: "a b c", words: [word("a ", 1, 1), word("b ", 1, 2), word("c", 2, 3)] }),
    ];
    const after = apply(lines, run(lines, "tap-word", [0, 1], 1.5, true));
    expect(timedSyllables(mainTrack(after[0]))[0]).toEqual(word("a ", 1, 1));
  });

  it("regression: leaves an open previous line alone after a line-mode jump", () => {
    const lines = [createLine({ id: "l0", text: "first", begin: 1, end: 1 }), createLine({ id: "l1", text: "second" })];
    expect(run(lines, "tap-line", [1, 0], 3, true)?.lineUpdates.map((u) => u.id)).toEqual(["l1"]);
  });

  it("leaves the previous line out of the update when a re-record does not overlap it", () => {
    const lines = [
      createLine({ id: "l0", text: "a", words: [word("a", 1, 2)] }),
      createLine({ id: "l1", text: "b", words: [word("b", 3, 4)] }),
    ];
    expect(run(lines, "tap-word", [1, 0], 2.5, true)?.lineUpdates.map((u) => u.id)).toEqual(["l1"]);
  });
});

describe("how a gesture ends the previous slot", () => {
  it("regression: re-recording a line inside the previous line's set last word leaves that word alone", () => {
    const lines = [
      createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 2, 9)] }),
      createLine({ id: "l1", text: "c d", words: [word("c ", 6, 6.5), word("d", 6.5, 7)] }),
    ];
    expect(run(lines, "tap-word", [1, 0], 5)?.lineUpdates.map((u) => u.id)).toEqual(["l1"]);
    expect(run(lines, "hold-start", [1, 0], 5)?.lineUpdates.map((u) => u.id)).toEqual(["l1"]);
  });

  it("moves a previous end that was joined to the start being re-recorded", () => {
    const lines = [
      createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 2, 6)] }),
      createLine({ id: "l1", text: "c d", words: [word("c ", 6, 6.5), word("d", 6.5, 7)] }),
    ];
    expect(changedFields(run(lines, "tap-word", [1, 0], 5.5)!.lineUpdates, lines)).toContainEqual({
      id: "l0",
      updates: { words: [word("a ", 1, 2), word("b", 2, 5.5)] },
    });
  });

  it("keeps the gap a held word left before the next tap, across lines and inside a line", () => {
    const acrossLines = [
      createLine({ id: "l0", text: "a b", words: [word("a ", 1, 2), word("b", 2, 2.8)] }),
      createLine({ id: "l1", text: "c d" }),
    ];
    expect(run(acrossLines, "tap-word", [1, 0], 3.5)?.lineUpdates.map((u) => u.id)).toEqual(["l1"]);

    const insideLine = [createLine({ id: "l0", text: "a b c", words: [word("a ", 1, 2), word("b ", 2, 2.8)] })];
    const commit = run(insideLine, "tap-word", [0, 2], 3.5);
    expect(roleWords(updatedLine(commit?.lineUpdates[0].updates), "main")?.slice(0, 2)).toEqual([
      word("a ", 1, 2),
      word("b ", 2, 2.8),
    ]);
  });

  it("still cuts a set word inside the same line at the tap, so words never overlap", () => {
    const lines = [createLine({ id: "l0", text: "a b c", words: [word("a ", 1, 2), word("b ", 2, 5)] })];
    const commit = run(lines, "tap-word", [0, 2], 3);
    expect(roleWords(updatedLine(commit?.lineUpdates[0].updates), "main")?.[1]).toEqual(word("b ", 2, 3));
  });

  it("regression: a Line mode pass over timed lines ends each line at the next tap", () => {
    const lines = [
      createLine({ id: "l0", text: "first", begin: 10, end: 12 }),
      createLine({ id: "l1", text: "second", begin: 12, end: 15 }),
    ];
    const shifted = apply(lines, run(lines, "tap-line", [0, 0], 11));
    expect(changedFields(run(shifted, "tap-line", [1, 0], 12.5)!.lineUpdates, shifted)).toContainEqual({
      id: "l0",
      updates: { end: 12.5 },
    });
  });

  it("regression: a held re-record that starts inside the previous line's set word keeps every tap", () => {
    let lines = [
      createLine({
        id: "l0",
        text: "follow the river",
        words: [word("follow ", 1, 2), word("the ", 2, 3), word("river", 3, 4)],
      }),
      createLine({
        id: "l1",
        text: "down to the open sea",
        words: [
          word("down ", 5, 5.5),
          word("to ", 5.5, 6),
          word("the ", 6, 6.5),
          word("open ", 6.5, 7),
          word("sea", 7, 7.5),
        ],
      }),
    ];
    const steps: [SyncGesture, number][] = [
      ["hold-start", 2.5],
      ["hold-tap", 3],
      ["hold-tap", 3.5],
      ["hold-tap", 4],
      ["hold-tap", 4.5],
      ["hold-end", 5],
    ];
    let cursor: [number, number] = [1, 0];
    for (const [gesture, time] of steps) {
      const commit = run(lines, gesture, cursor, time);
      lines = apply(lines, commit);
      if (commit) cursor = [commit.nextCursor.lineIndex, commit.nextCursor.wordIndex];
    }
    expect(timedSyllables(mainTrack(lines[1])).map((w) => [w.begin, w.end])).toEqual([
      [2.5, 3],
      [3, 3.5],
      [3.5, 4],
      [4, 4.5],
      [4.5, 5],
    ]);
    expect(timedSyllables(mainTrack(lines[0]))[2].end).toBe(4);
  });
});

describe("zero-length neighbours", () => {
  const lengths = (line: LyricLine) => timedSyllables(mainTrack(line)).map((w) => w.end - w.begin);

  it("regression: a re-recorded word never squeezes the next timed word to zero length", () => {
    const tapped = [
      createLine({ id: "l0", text: "pel shivo toquolo", words: [word("pel ", 6.5, 6.7), word("shivo ", 6.86, 7.15)] }),
    ];
    for (const length of lengths(apply(tapped, run(tapped, "tap-word", [0, 0], 7.04, true))[0])) {
      expect(length).toBeGreaterThan(0);
    }
    const atNextBegin = [
      createLine({ id: "l0", text: "pel shivo", words: [word("pel ", 6.5, 6.7), word("shivo", 7, 7.2)] }),
    ];
    for (const length of lengths(apply(atNextBegin, run(atNextBegin, "tap-word", [0, 0], 7, true))[0])) {
      expect(length).toBeGreaterThan(0);
    }
    const held = [
      createLine({
        id: "l0",
        text: "nu hiren shi ta",
        words: [word("nu ", 1.2, 1.5), word("hiren ", 1.9, 1.9), word("shi ", 1.9, 2.2)],
      }),
    ];
    for (const length of lengths(apply(held, run(held, "hold-end", [0, 1], 2.3))[0])) {
      expect(length).toBeGreaterThan(0);
    }
  });
});

describe("song end", () => {
  const SONG_END = 18;
  const runToEnd = (lines: LyricLine[], gesture: SyncGesture, cursor: [number, number], time: number) =>
    apply(lines, commitGesture(lines, gesture, { ...ctxAt(cursor, time), songEnd: SONG_END }));
  const latestEnd = (lines: LyricLine[]) => Math.max(...flatTimings(lines).map((w) => w.end));

  it("regression: no gesture writes timing past the song end", () => {
    const snapped = [createLine({ id: "l0", text: "vo vin da", words: [word("vo ", 17.5, 17.9)] })];
    expect(latestEnd(runToEnd(snapped, "tap-word", [0, 1], 3))).toBeLessThanOrEqual(SONG_END);

    const shifted = [
      createLine({ id: "l0", text: "first", begin: 10, end: 14 }),
      createLine({ id: "l1", text: "a b", words: [word("a ", 2, 4), word("b", 4, 8)] }),
    ];
    expect(latestEnd(runToEnd(shifted, "tap-line", [1, 0], 15))).toBeLessThanOrEqual(SONG_END);

    const held = [createLine({ id: "l0", text: "vo vin", words: [word("vo ", 17.9, 17.9)] })];
    expect(latestEnd(runToEnd(held, "hold-end", [0, 0], 17.5))).toBeLessThanOrEqual(SONG_END);

    const openAbove = [
      createLine({ id: "l0", text: "vin", begin: 17.9, end: 17.9 }),
      createLine({ id: "l1", text: "ex vin" }),
    ];
    expect(latestEnd(runToEnd(openAbove, "hold-start", [1, 0], 17.5))).toBeLessThanOrEqual(SONG_END);

    const withBackground = [
      createLine({ id: "l0", text: "fen lo", words: [word("fen ", 2, 2.2)], backgroundText: "ta" }),
    ];
    const seeded = runToEnd(withBackground, "tap-word", [0, 0], 2);
    const moved = runToEnd(seeded, "tap-word", [0, 0], 17.8);
    const backgroundEnds = (roleWords(moved[0], "bg") ?? []).map((w) => w.end);
    expect(Math.max(...backgroundEnds)).toBeLessThanOrEqual(SONG_END);
  });

  it("regression: later words with no room left before the song end become untimed instead of zero length", () => {
    const lines = [
      createLine({ id: "l0", text: "ka lo mi", words: [word("ka ", 1, 2), word("lo ", 2, 3), word("mi", 3, 4)] }),
    ];
    const after = apply(lines, commitGesture(lines, "tap-word", { ...ctxAt([0, 0], 17.5, true), songEnd: SONG_END }));
    const timed = timedSyllables(mainTrack(after[0]));
    expect(timed.map((w) => w.text.trim())).toEqual(["ka", "lo"]);
    for (const w of timed) {
      expect(w.end).toBeGreaterThan(w.begin);
      expect(w.end).toBeLessThanOrEqual(SONG_END);
    }
    expect(lineText(after[0], DEFAULT_SPLIT_CHARACTER)).toBe("ka lo mi");
  });

  it("regression: a hold-tap at the song end still ends the held word", () => {
    const lines = [createLine({ id: "l0", text: "vo vin", words: [word("vo ", 17.9, 17.9)] })];
    const after = runToEnd(lines, "hold-tap", [0, 0], 17.5);
    expect(timedSyllables(mainTrack(after[0]))[0]).toMatchObject({ begin: 17.9, end: SONG_END });
  });

  it("regression: a Line mode tap refuses to open a line at the song end", () => {
    const lines = [
      createLine({ id: "l0", text: "first", begin: 16, end: SONG_END }),
      createLine({ id: "l1", text: "second" }),
    ];
    expect(planGesture(lines, "tap-line", { ...ctxAt([1, 0], 15), songEnd: SONG_END })).toBe("no-room");
  });

  it("regression: a Line mode tap refuses a line that no longer fits before the song end", () => {
    const lines = [
      createLine({ id: "l0", text: "first", begin: 10, end: 14 }),
      createLine({ id: "l1", text: "a b", words: [word("a ", 1, 4), word("b", 4, 9)] }),
    ];
    expect(planGesture(lines, "tap-line", { ...ctxAt([1, 0], 15), songEnd: SONG_END })).toBe("no-room");
  });
});

describe("holds in Line mode", () => {
  it("regression: holds time whole lines and never leave a syllable without length", () => {
    let lines = [createLine({ id: "l0", text: "ka lo mi" }), createLine({ id: "l1", text: "vo da" })];
    const steps: [SyncGesture, number][] = [
      ["hold-start", 1],
      ["hold-tap", 1.5],
      ["hold-end", 2],
    ];
    let cursor: [number, number] = [0, 0];
    for (const [gesture, time] of steps) {
      const commit = commitGesture(lines, gesture, { ...ctxAt(cursor, time), granularity: "line" });
      lines = apply(lines, commit);
      if (commit) cursor = [commit.nextCursor.lineIndex, commit.nextCursor.wordIndex];
    }
    expect(lines.flatMap((line) => timedSyllables(mainTrack(line)))).toEqual([]);
    expect(lines.map((line) => mainBounds(line))).toEqual([
      { begin: 1, end: 1.5 },
      { begin: 1.5, end: 2 },
    ]);
  });
});

describe("closing tap on the last line", () => {
  it("regression: an early closing tap is refused like any early tap instead of doing nothing", () => {
    const lines = [createLine({ id: "l0", text: "ren da", begin: 9.9, end: 9.9 })];
    expect(planGesture(lines, "tap-line", ctxAt([1, 0], 9.1))).toBe("no-room");
  });
});
