import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import {
  keptReRecording,
  reRecordingAt,
  skippedSharedInstances,
  syncPositionPastSkipped,
} from "@braccato/insync/sync-skipped-instances";
import { describe, expect, it } from "vitest";
import { createGroup, createLine } from "@/test/factories";
import { withFields } from "@/test/field-updates";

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

const verse = (id: string) => createLine({ id, text: "Walking home" });
const sharing = [createGroup({ id: "g1", sharesTiming: true })];
const song = (secondBegin?: number, thirdBegin?: number) => [
  chorus(0, 0, 10),
  chorus(0, 1, 11),
  verse("v1"),
  chorus(1, 0, secondBegin),
  chorus(1, 1, secondBegin === undefined ? undefined : secondBegin + 1),
  verse("v2"),
  chorus(2, 0, thirdBegin),
  chorus(2, 1, thirdBegin === undefined ? undefined : thirdBegin + 1),
];

describe("skippedSharedInstances", () => {
  it("lists a placed later instance with its lines", () => {
    expect(skippedSharedInstances(song(40), sharing, DEFAULT_SPLIT_CHARACTER)).toEqual([
      {
        groupId: "g1",
        instanceIdx: 1,
        lineIds: ["c1-0", "c1-1"],
        syncableLineCount: 2,
        firstLineIndex: 3,
        lastLineIndex: 4,
      },
    ]);
  });

  it("lists every placed later instance in line order", () => {
    expect(
      skippedSharedInstances(song(40, 70), sharing, DEFAULT_SPLIT_CHARACTER).map((skipped) => skipped.instanceIdx),
    ).toEqual([1, 2]);
  });

  it("never lists the first instance, which is synced word by word", () => {
    expect(
      skippedSharedInstances(song(40), sharing, DEFAULT_SPLIT_CHARACTER).some((skipped) => skipped.instanceIdx === 0),
    ).toBe(false);
  });

  describe("edge cases", () => {
    it("is empty when no later instance is placed", () => {
      expect(skippedSharedInstances(song(), sharing, DEFAULT_SPLIT_CHARACTER)).toEqual([]);
    });

    it("is empty for an old group", () => {
      expect(skippedSharedInstances(song(40), [createGroup({ id: "g1" })], DEFAULT_SPLIT_CHARACTER)).toEqual([]);
    });

    it("leaves out an own-timing instance", () => {
      const groups = [createGroup({ id: "g1", sharesTiming: true, ownTimingInstances: [1] })];
      expect(skippedSharedInstances(song(40), groups, DEFAULT_SPLIT_CHARACTER)).toEqual([]);
    });

    it("leaves out a placed instance when no other instance is fully timed", () => {
      const lines = [chorus(0, 0, 10), chorus(0, 1), chorus(1, 0, 40), chorus(1, 1)];
      expect(skippedSharedInstances(lines, sharing, DEFAULT_SPLIT_CHARACTER)).toEqual([]);
    });

    it("leaves out a detached line and counts only syncable lines", () => {
      const lines = [
        ...song(40).slice(0, 3),
        chorus(1, 0, 40),
        withFields(chorus(1, 1, 41), { text: "", words: undefined }),
        { ...chorus(1, 2), detached: true },
      ];
      const [skipped] = skippedSharedInstances(lines, sharing, DEFAULT_SPLIT_CHARACTER);
      expect(skipped).toMatchObject({ lineIds: ["c1-0", "c1-1"], syncableLineCount: 1, lastLineIndex: 4 });
    });

    it("is empty for a song with no lines", () => {
      expect(skippedSharedInstances([], sharing, DEFAULT_SPLIT_CHARACTER)).toEqual([]);
    });
  });
});

describe("syncPositionPastSkipped", () => {
  const at = (lineIndex: number, wordIndex = 0) => ({ lineIndex, wordIndex });
  const past = (
    lines: ReturnType<typeof song>,
    cursor: ReturnType<typeof at>,
    jumped: boolean,
    reRecording?: { lineIds: readonly string[] },
  ) =>
    syncPositionPastSkipped(
      lines,
      skippedSharedInstances(lines, sharing, DEFAULT_SPLIT_CHARACTER),
      cursor,
      jumped,
      DEFAULT_SPLIT_CHARACTER,
      reRecording,
    );

  it("moves a cursor inside a skipped instance to the first syncable line after it, as a jump", () => {
    expect(past(song(40), at(4), false)).toEqual({ cursor: at(5), jumped: true });
  });

  it("moves a cursor in the middle of the first line of a skipped instance", () => {
    expect(past(song(40), at(3, 1), false)).toEqual({ cursor: at(5), jumped: true });
  });

  describe("edge cases", () => {
    it("keeps a cursor on the anchor slot, where a tap places the instance", () => {
      expect(past(song(40), at(3), false)).toEqual({ cursor: at(3), jumped: false });
    });

    it("keeps a cursor inside the instance the user is re-recording", () => {
      expect(past(song(40), at(4), false, { lineIds: ["c1-0", "c1-1"] })).toEqual({ cursor: at(4), jumped: false });
    });

    it("regression: skips a new instance that reuses the group id and index of the one re-recorded", () => {
      const regrouped = song(40).map((line) => (line.id.startsWith("c1") ? { ...line, id: `new-${line.id}` } : line));
      expect(past(regrouped, at(4), false, { lineIds: ["c1-0", "c1-1"] })).toEqual({ cursor: at(5), jumped: true });
    });

    it("still skips an instance other than the one being re-recorded", () => {
      const lines = [...song(40).slice(0, 5), chorus(2, 0, 70), chorus(2, 1, 71), verse("v3")];
      expect(past(lines, at(6), false, { lineIds: ["c1-0", "c1-1"] })).toEqual({ cursor: at(7), jumped: true });
    });

    it("keeps a cursor the user jumped to", () => {
      expect(past(song(40), at(4), true)).toEqual({ cursor: at(4), jumped: true });
    });

    it("keeps a cursor outside every skipped instance", () => {
      expect(past(song(40), at(2), false)).toEqual({ cursor: at(2), jumped: false });
    });

    it("keeps a cursor inside an instance that is not skipped", () => {
      expect(past(song(), at(4), false)).toEqual({ cursor: at(4), jumped: false });
    });

    it("moves past the end when the skipped instance closes the song", () => {
      const lines = song(40).slice(0, 5);
      expect(past(lines, at(4), false)).toEqual({ cursor: at(5), jumped: true });
    });

    it("stops on the anchor slot of a skipped instance that follows", () => {
      const lines = [...song(40).slice(0, 5), chorus(2, 0, 70), chorus(2, 1, 71), verse("v3")];
      expect(past(lines, at(4), false)).toEqual({ cursor: at(5), jumped: true });
    });
  });

  describe("invariants", () => {
    it("returns the same cursor object when it does not move", () => {
      const cursor = at(2);
      expect(past(song(40), cursor, false).cursor).toBe(cursor);
    });
  });
});

describe("reRecordingAt", () => {
  it("names the skipped instance a line belongs to", () => {
    const lines = song(40);
    expect(reRecordingAt(skippedSharedInstances(lines, sharing, DEFAULT_SPLIT_CHARACTER), lines, 4)).toEqual({
      lineIds: ["c1-0", "c1-1"],
    });
  });

  describe("edge cases", () => {
    it("is undefined for a line outside every skipped instance", () => {
      const lines = song(40);
      expect(reRecordingAt(skippedSharedInstances(lines, sharing, DEFAULT_SPLIT_CHARACTER), lines, 2)).toBeUndefined();
    });

    it("is undefined for an instance that is not skipped yet", () => {
      const lines = song();
      expect(reRecordingAt(skippedSharedInstances(lines, sharing, DEFAULT_SPLIT_CHARACTER), lines, 4)).toBeUndefined();
    });

    it("is undefined past the last line", () => {
      const lines = song(40);
      expect(reRecordingAt(skippedSharedInstances(lines, sharing, DEFAULT_SPLIT_CHARACTER), lines, 99)).toBeUndefined();
    });
  });
});

describe("keptReRecording", () => {
  const marker = { lineIds: ["c1-0", "c1-1"] };

  it("keeps the marker while the cursor is on a line of the instance", () => {
    expect(keptReRecording(marker, song(40), { lineIndex: 4, wordIndex: 0 })).toBe(marker);
  });

  it("drops the marker once the cursor leaves the instance", () => {
    expect(keptReRecording(marker, song(40), { lineIndex: 5, wordIndex: 0 })).toBeUndefined();
  });

  describe("edge cases", () => {
    it("drops the marker when the cursor is past the last line", () => {
      expect(keptReRecording(marker, song(40), { lineIndex: 99, wordIndex: 0 })).toBeUndefined();
    });

    it("stays empty without a marker", () => {
      expect(keptReRecording(undefined, song(40), { lineIndex: 4, wordIndex: 0 })).toBeUndefined();
    });
  });
});
