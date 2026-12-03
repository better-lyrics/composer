import type { LyricLine } from "@braccato/insync/line";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { type SyncAddress, syncAddressAt } from "@braccato/insync/sync-address";
import {
  type AnchorUndo,
  anchorGesture,
  placingEntries,
  storedSyncPosition,
} from "@braccato/insync/sync-anchor-gesture";
import { commitGesture, type SyncGesture } from "@braccato/insync/sync-commit-gesture";
import type { SyncCursor } from "@braccato/insync/sync-cursor";
import { describe, expect, it } from "vitest";
import { createGroup, createLine } from "@/test/factories";

const chorus = (instanceIdx: number, templateLineIdx: number, begin?: number) =>
  createLine({
    id: `c${instanceIdx}-${templateLineIdx}`,
    text: "I want",
    groupId: "g1",
    instanceIdx,
    templateLineIdx,
    ...(begin === undefined
      ? {}
      : {
          words: [
            { text: "I", sep: " ", begin, end: begin + 0.4 },
            { text: "want", begin: begin + 0.5, end: begin + 1 },
          ],
        }),
  });

const verse = (id: string, begin?: number) =>
  createLine({
    id,
    text: "Walking home",
    ...(begin === undefined
      ? {}
      : {
          words: [
            { text: "Walking", sep: " ", begin, end: begin + 0.5 },
            { text: "home", begin: begin + 0.6, end: begin + 1 },
          ],
        }),
  });

const sharing = [createGroup({ id: "g1", sharesTiming: true })];
const song = (secondBegin?: number): LyricLine[] => [
  chorus(0, 0, 10),
  chorus(0, 1, 11),
  verse("v1", 20),
  chorus(1, 0, secondBegin),
  chorus(1, 1, secondBegin === undefined ? undefined : secondBegin + 1),
  verse("v2"),
];

function gestureAt(lines: LyricLine[], gesture: SyncGesture, cursor: SyncCursor, time: number) {
  const ctx = { cursor, jumped: false, time, defaultWordDuration: 0.5, groups: sharing };
  return {
    commit: commitGesture(lines, gesture, { ...ctx, splitChar: DEFAULT_SPLIT_CHARACTER }),
    anchor: anchorGesture(lines, gesture, { ...ctx, splitChar: DEFAULT_SPLIT_CHARACTER }),
  };
}

describe("anchorGesture", () => {
  it("places the instance at the tapped time and resumes after it", () => {
    const { anchor } = gestureAt(song(), "tap-word", { lineIndex: 3, wordIndex: 0 }, 40);
    expect(anchor).toMatchObject({
      groupId: "g1",
      instanceIdx: 1,
      start: 40,
      anchorCursor: { lineIndex: 3, wordIndex: 0 },
      resumeCursor: { lineIndex: 5, wordIndex: 0 },
    });
  });

  it("keeps the closing update of the previous slot and drops the anchor line's own write", () => {
    const tappedVerse = createLine({
      id: "v1",
      text: "Walking home",
      words: [
        { text: "Walking ", begin: 20, end: 20.6 },
        { text: "home", begin: 20.6, end: 21.1 },
      ],
    });
    const lines = song().map((line) => (line.id === "v1" ? tappedVerse : line));
    const { anchor } = gestureAt(lines, "tap-word", { lineIndex: 3, wordIndex: 0 }, 40);
    expect(anchor?.precedingUpdates.map((update) => update.id)).toEqual(["v1"]);
  });

  it("uses the line begin in line mode", () => {
    const { anchor } = gestureAt(song(), "tap-line", { lineIndex: 3, wordIndex: 0 }, 41);
    expect(anchor?.start).toBe(41);
  });

  it("anchors a hold at the held begin", () => {
    const { anchor } = gestureAt(song(), "hold-start", { lineIndex: 3, wordIndex: 0 }, 42);
    expect(anchor?.start).toBe(42);
  });

  it("anchors a hold-tap at the word it opens", () => {
    const heldVerse = createLine({
      id: "v1",
      text: "Walking home",
      words: [
        { text: "Walking", sep: " ", begin: 20, end: 20.5 },
        { text: "home", begin: 38, end: 38 },
      ],
    });
    const held = song().map((line) => (line.id === "v1" ? heldVerse : line));
    const { anchor } = gestureAt(held, "hold-tap", { lineIndex: 2, wordIndex: 1 }, 39);
    expect(anchor).toMatchObject({ start: 39, anchorCursor: { lineIndex: 3, wordIndex: 0 } });
    expect(anchor?.precedingUpdates.map((update) => update.id)).toEqual(["v1"]);
  });

  it("moves an instance that is already placed", () => {
    const { anchor } = gestureAt(song(50), "tap-word", { lineIndex: 3, wordIndex: 0 }, 44);
    expect(anchor?.start).toBe(44);
  });

  describe("edge cases", () => {
    it("is null for a hold release", () => {
      const held = createLine({
        id: "c1-0",
        text: "I want",
        groupId: "g1",
        instanceIdx: 1,
        templateLineIdx: 0,
        words: [{ text: "I", sep: " ", begin: 40, end: 40 }],
      });
      const lines = song().map((line) => (line.id === "c1-0" ? held : line));
      expect(gestureAt(lines, "hold-end", { lineIndex: 3, wordIndex: 0 }, 41).anchor).toBeNull();
    });

    it("is null away from an anchor slot", () => {
      expect(gestureAt(song(), "tap-word", { lineIndex: 5, wordIndex: 0 }, 60).anchor).toBeNull();
    });

    it("is null for the first pass over the first instance", () => {
      const lines = [chorus(0, 0), chorus(0, 1), verse("v1"), chorus(1, 0), chorus(1, 1)];
      expect(gestureAt(lines, "tap-word", { lineIndex: 0, wordIndex: 0 }, 10).anchor).toBeNull();
    });

    it("places an early tap before the previous line where it lands", () => {
      const { anchor } = gestureAt(song(), "tap-word", { lineIndex: 3, wordIndex: 0 }, 5);
      expect(anchor?.clampedTo).toBeNull();
      expect(anchor?.start).toBe(5);
    });
  });

  describe("regressions", () => {
    it("regression: a tap inside the background echo of the line above still moves a placed instance there", () => {
      const verseWithBackground = createLine({
        id: "v1",
        text: "Walking home",
        backgroundText: "(home)",
        words: [
          { text: "Walking", sep: " ", begin: 20, end: 20.5 },
          { text: "home", begin: 20.6, end: 20.6 },
        ],
        backgroundWords: [{ text: "(home)", begin: 20.8, end: 21.6 }],
      });
      const lines = song(22).map((line) => (line.id === "v1" ? verseWithBackground : line));
      const { anchor } = gestureAt(lines, "tap-word", { lineIndex: 3, wordIndex: 0 }, 21.2);
      expect(anchor).toMatchObject({ keepsPlacement: false, start: 21.2 });
      expect(anchor?.precedingUpdates.map((update) => update.id)).toEqual(["v1"]);
    });

    it("regression: moves a placed instance earlier than the room its old position leaves", () => {
      const { commit, anchor } = gestureAt(song(60), "tap-word", { lineIndex: 3, wordIndex: 0 }, 40);
      expect(commit?.clampedTo).toBe(50);
      expect(anchor).toMatchObject({ start: 40, clampedTo: null });
    });
  });
});

describe("storedSyncPosition", () => {
  const lines = song();
  const resume: SyncAddress = syncAddressAt(lines, { lineIndex: 5, wordIndex: 0 });
  const anchorSlot: SyncAddress = syncAddressAt(lines, { lineIndex: 3, wordIndex: 0 });
  const before = { name: "before placing" };
  const placed = { name: "placed" };
  const anchorUndo: AnchorUndo = {
    resume,
    anchor: anchorSlot,
    jumped: false,
    placedEntry: placed,
    previousEntry: before,
  };
  const at = (history: object[], historyIndex: number) => ({ history, historyIndex });

  it("returns the anchor slot once the placing is undone", () => {
    expect(
      storedSyncPosition({ position: resume, jumpedToPosition: true, anchorUndo }, lines, at([before, placed], 0)),
    ).toEqual({
      position: anchorSlot,
      jumped: false,
    });
  });

  it("keeps the resume position while the placing stands", () => {
    expect(
      storedSyncPosition({ position: resume, jumpedToPosition: true, anchorUndo }, lines, at([before, placed], 1)),
    ).toEqual({
      position: resume,
      jumped: true,
    });
  });

  it("keeps the resume position after later edits", () => {
    const state = { position: resume, jumpedToPosition: true, anchorUndo };
    expect(storedSyncPosition(state, lines, at([before, placed, { name: "edit" }], 2)).position).toBe(resume);
  });

  describe("regressions", () => {
    it("regression: a placing that changed nothing and wrote no step has nothing to undo", () => {
      expect(placingEntries(placed, at([before, placed], 1))).toBeNull();
      expect(placingEntries(before, at([before, placed], 1))).toEqual({ placedEntry: placed, previousEntry: before });
    });

    it("regression: returns the anchor slot when an edit follows the undo", () => {
      const state = { position: resume, jumpedToPosition: true, anchorUndo };
      expect(storedSyncPosition(state, lines, at([before, { name: "edit" }], 1)).position).toBe(anchorSlot);
    });

    it("regression: keeps the resume position when a full history undoes a later edit", () => {
      const state = { position: resume, jumpedToPosition: true, anchorUndo };
      expect(storedSyncPosition(state, lines, at([placed, { name: "a" }, { name: "b" }], 1)).position).toBe(resume);
    });

    it("regression: returns the anchor slot when the resume position was rebuilt with the same place", () => {
      const rebuilt: SyncAddress = { ...resume, storedAt: { ...resume.storedAt } };
      const state = { position: rebuilt, jumpedToPosition: true, anchorUndo };
      expect(storedSyncPosition(state, lines, at([before, placed], 0)).position).toBe(anchorSlot);
    });

    it("regression: returns the anchor slot after an undone hold made the resume slot a timed word", () => {
      const heldLines = [...lines.slice(0, 5), verse("v2", 60)];
      const held = syncAddressAt(heldLines, { lineIndex: 5, wordIndex: 0 });
      const state = { position: held, jumpedToPosition: true, anchorUndo };
      expect(storedSyncPosition(state, lines, at([before, placed, { name: "held" }], 0)).position).toBe(anchorSlot);
    });

    it("keeps the resume position once the placing is too old to undo", () => {
      const state = { position: resume, jumpedToPosition: true, anchorUndo };
      expect(storedSyncPosition(state, lines, at([{ name: "a" }, { name: "b" }], 0)).position).toBe(resume);
    });
  });

  describe("invariants", () => {
    it("ignores the record once the cursor has moved", () => {
      const moved: SyncAddress = {
        lineId: "bridge",
        syllableId: "y4",
        storedAt: { lineIndex: 6, wordIndex: 1 },
      };
      expect(storedSyncPosition({ position: moved, anchorUndo }, lines, at([before, placed], 0))).toEqual({
        position: moved,
        jumped: false,
      });
    });

    it("reads the stored position when there is no record", () => {
      expect(storedSyncPosition({ position: resume }, lines, at([], 0))).toEqual({ position: resume, jumped: false });
    });
  });
});
