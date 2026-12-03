/**
 * @vitest-environment node
 */

import { deleteWords } from "@braccato/insync/commands/word-structure";
import type { LyricLine } from "@braccato/insync/line";
import { fieldsOfLine, lineFromFields } from "@braccato/insync/line-from-fields";
import { lineText } from "@braccato/insync/line-text";
import { backgroundTrack, mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { addressAt } from "@braccato/insync/selection-resolve";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import type { DeletionSelection } from "@braccato/insync/word-apply-word-deletion";
import { newWordId } from "@braccato/insync/word-id";
import type { WordTiming } from "@braccato/insync/word-timing";
import { beforeEach, describe, expect, it } from "vitest";
import { useProjectStore } from "@/stores/project";

// -- Fixtures -----------------------------------------------------------------

function chorusLine(
  instanceIdx: number,
  offset: number,
  opts: { templateLineIdx?: number; words?: WordTiming[]; detached?: boolean; id?: string } = {},
): LyricLine {
  const templateLineIdx = opts.templateLineIdx ?? 0;
  const words = opts.words ?? [
    { id: newWordId(), text: "hold", sep: " ", begin: offset, end: offset + 0.5, joinsNext: false },
    { id: newWordId(), text: "me", sep: " ", begin: offset + 0.5, end: offset + 1, joinsNext: false },
    { id: newWordId(), text: "now", sep: "", begin: offset + 1, end: offset + 1.5, joinsNext: false },
  ];
  return lineFromFields(
    {
      id: opts.id ?? `c${instanceIdx}-${templateLineIdx}`,
      text: words.map((word) => word.text + word.sep).join(""),
      agentId: "v1",
      groupId: "g1",
      instanceIdx,
      templateLineIdx,
      ...(opts.detached ? { detached: true } : {}),
      words,
    },
    DEFAULT_SPLIT_CHARACTER,
  );
}

const del = (lineId: string, wordIndex: number, type: "word" | "bg" = "word"): DeletionSelection => ({
  lineId,
  type,
  wordIndex,
});

// A delete as the Timeline commits it: other instances take it from the template.
function applyWordDeletion(lines: LyricLine[], selections: readonly DeletionSelection[]): LyricLine[] {
  useProjectStore.getState().restoreLyrics({
    lines,
    groups: [{ id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 }],
  });
  const addresses = selections.flatMap(
    ({ lineId, type, wordIndex }) => addressAt(lines, lineId, type, wordIndex, DEFAULT_SPLIT_CHARACTER) ?? [],
  );
  useProjectStore.getState().commit(deleteWords(addresses));
  return useProjectStore.getState().lines;
}

const texts = (line: LyricLine | undefined) => (line && roleWords(line, "main"))?.map((word) => word.text + word.sep);
const byId = (lines: LyricLine[], id: string) => lines.find((line) => line.id === id);

// -- Tests --------------------------------------------------------------------

beforeEach(() => {
  useProjectStore.getState().reset();
});

describe("applyWordDeletion · linked instances", () => {
  it("removes the word from every linked instance", () => {
    const lines = [chorusLine(0, 10), chorusLine(1, 40), chorusLine(2, 70)];

    const result = applyWordDeletion(lines, [del("c1-0", 1)]);

    for (const id of ["c0-0", "c1-0", "c2-0"]) {
      expect(texts(byId(result, id))).toEqual(["hold ", "now"]);
      expect(lineText(byId(result, id)!, DEFAULT_SPLIT_CHARACTER)).toBe("hold now");
    }
  });

  it("keeps each instance's own timing for the words that remain", () => {
    const lines = [chorusLine(0, 10), chorusLine(1, 40)];

    const result = applyWordDeletion(lines, [del("c0-0", 0)]);

    expect(timedSyllables(mainTrack(byId(result, "c1-0")!))).toEqual([
      { text: "me", sep: " ", begin: 40.5, end: 41, joinsNext: false },
      { text: "now", sep: "", begin: 41, end: 41.5, joinsNext: false },
    ]);
  });

  it("removes background words from every linked instance", () => {
    const withBg = (instanceIdx: number, offset: number): LyricLine =>
      lineFromFields(
        {
          ...fieldsOfLine(chorusLine(instanceIdx, offset), DEFAULT_SPLIT_CHARACTER),
          backgroundText: "oh yeah",
          backgroundWords: [
            { id: newWordId(), text: "oh", sep: " ", begin: offset, end: offset + 0.5, joinsNext: false },
            { id: newWordId(), text: "yeah", sep: "", begin: offset + 0.5, end: offset + 1, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      );
    const lines = [withBg(0, 10), withBg(1, 40)];

    const result = applyWordDeletion(lines, [del("c0-0", 0, "bg")]);

    expect(timedSyllables(backgroundTrack(byId(result, "c1-0")!)).map((word) => word.text)).toEqual(["yeah"]);
    expect(texts(byId(result, "c1-0"))).toHaveLength(3);
  });

  it("absorbs a deleted syllable into its neighbor inside each instance", () => {
    const syllables = (offset: number): WordTiming[] => [
      { id: newWordId(), text: "hel", sep: "", begin: offset, end: offset + 0.5, joinsNext: true },
      { id: newWordId(), text: "lo", sep: "", begin: offset + 0.5, end: offset + 1, joinsNext: false },
    ];
    const lines = [chorusLine(0, 10, { words: syllables(10) }), chorusLine(1, 40, { words: syllables(40) })];

    const result = applyWordDeletion(lines, [del("c0-0", 1)]);

    expect(timedSyllables(mainTrack(byId(result, "c1-0")!))).toHaveLength(1);
    expect(timedSyllables(mainTrack(byId(result, "c1-0")!))[0]).toMatchObject({ begin: 40, end: 41 });
  });

  describe("an instance the delete empties", () => {
    it("clears and unlinks only that instance", () => {
      const lines = [chorusLine(0, 10), chorusLine(1, 40)];

      const result = applyWordDeletion(lines, [del("c1-0", 0), del("c1-0", 1), del("c1-0", 2)]);

      expect(roleWords(byId(result, "c1-0"), "main")).toBeUndefined();
      expect(byId(result, "c1-0")?.groupId).toBeUndefined();
      expect(byId(result, "c0-0")).toBe(lines[0]);
    });

    it("still spreads a partial delete from another instance in the same pass", () => {
      const lines = [chorusLine(0, 10), chorusLine(1, 40), chorusLine(2, 70)];

      const result = applyWordDeletion(lines, [del("c1-0", 0), del("c1-0", 1), del("c1-0", 2), del("c0-0", 2)]);

      expect(byId(result, "c1-0")?.groupId).toBeUndefined();
      expect(texts(byId(result, "c0-0"))).toEqual(["hold ", "me"]);
      expect(texts(byId(result, "c2-0"))).toEqual(["hold ", "me"]);
    });

    it("spreads a delete on one line of a multi-line instance when the instance keeps other words", () => {
      const lines = [
        chorusLine(0, 10, {
          templateLineIdx: 0,
          words: [{ id: "w1", text: "hey", sep: "", begin: 10, end: 11, joinsNext: false }],
        }),
        chorusLine(0, 12, { templateLineIdx: 1 }),
        chorusLine(1, 40, {
          templateLineIdx: 0,
          words: [{ id: "w2", text: "hey", sep: "", begin: 40, end: 41, joinsNext: false }],
        }),
        chorusLine(1, 42, { templateLineIdx: 1 }),
      ];

      const result = applyWordDeletion(lines, [del("c0-0", 0)]);

      expect(roleWords(byId(result, "c0-0"), "main")).toBeUndefined();
      expect(roleWords(byId(result, "c1-0"), "main")).toBeUndefined();
      expect(byId(result, "c0-0")?.groupId).toBe("g1");
      expect(byId(result, "c1-1")).toBe(lines[3]);
    });
  });

  describe("regressions", () => {
    it("regression: keeps an instance the delete only reached through its link", () => {
      const secondLine = { text: "la", agentId: "v1", groupId: "g1", templateLineIdx: 1 };
      const timedSecond: LyricLine = lineFromFields(
        { ...secondLine, id: "b0", instanceIdx: 0, begin: 12, end: 13 },
        DEFAULT_SPLIT_CHARACTER,
      );
      const untimedSecond: LyricLine = lineFromFields(
        { ...secondLine, id: "b1", instanceIdx: 1 },
        DEFAULT_SPLIT_CHARACTER,
      );
      const lines = [chorusLine(0, 10), timedSecond, chorusLine(1, 40), untimedSecond];

      const result = applyWordDeletion(lines, [del("c0-0", 0), del("c0-0", 1), del("c0-0", 2)]);

      expect(roleWords(byId(result, "c1-0"), "main")).toBeUndefined();
      expect(byId(result, "c1-0")?.groupId).toBe("g1");
      expect(byId(result, "b1")?.groupId).toBe("g1");
    });
  });

  describe("edge cases", () => {
    it("keeps every instance linked when partial deletes in two instances add up to all the words", () => {
      const lines = [chorusLine(0, 10), chorusLine(1, 40), chorusLine(2, 70)];

      const result = applyWordDeletion(lines, [del("c0-0", 0), del("c0-0", 1), del("c1-0", 2)]);

      for (const id of ["c0-0", "c1-0", "c2-0"]) {
        expect(roleWords(byId(result, id), "main")).toBeUndefined();
        expect(byId(result, id)?.groupId).toBe("g1");
      }
    });

    it("deletes a word once when the same word is selected in two instances", () => {
      const lines = [chorusLine(0, 10), chorusLine(1, 40), chorusLine(2, 70)];

      const result = applyWordDeletion(lines, [del("c0-0", 1), del("c1-0", 1)]);

      for (const id of ["c0-0", "c1-0", "c2-0"]) expect(texts(byId(result, id))).toEqual(["hold ", "now"]);
    });

    it("applies the words selected across instances to every instance", () => {
      const lines = [chorusLine(0, 10), chorusLine(1, 40), chorusLine(2, 70)];

      const result = applyWordDeletion(lines, [del("c0-0", 0), del("c1-0", 2)]);

      for (const id of ["c0-0", "c1-0", "c2-0"]) expect(texts(byId(result, id))).toEqual(["me"]);
    });

    it("clears a linked line-synced line in every instance", () => {
      const synced = (instanceIdx: number, offset: number): LyricLine =>
        lineFromFields(
          {
            id: `s${instanceIdx}`,
            text: "la la",
            agentId: "v1",
            groupId: "g1",
            instanceIdx,
            templateLineIdx: 1,
            begin: offset,
            end: offset + 2,
          },
          DEFAULT_SPLIT_CHARACTER,
        );
      const lines = [chorusLine(0, 10), synced(0, 12), chorusLine(1, 40), synced(1, 42)];

      const result = applyWordDeletion(lines, [del("s0", 0)]);

      expect(mainTrack(byId(result, "s1")!).begin).toBeUndefined();
      expect(byId(result, "s1")?.groupId).toBe("g1");
      expect(byId(result, "c1-0")).toBe(lines[2]);
    });

    it("leaves a detached instance alone", () => {
      const lines = [chorusLine(0, 10), chorusLine(1, 40, { detached: true })];

      const result = applyWordDeletion(lines, [del("c0-0", 1)]);

      expect(byId(result, "c1-0")).toBe(lines[1]);
    });

    it("leaves other template lines and other groups alone", () => {
      const otherGroup: LyricLine = { ...chorusLine(1, 40), id: "other", groupId: "g2" };
      const lines = [chorusLine(0, 10), chorusLine(0, 12, { templateLineIdx: 1 }), otherGroup];

      const result = applyWordDeletion(lines, [del("c0-0", 1)]);

      expect(byId(result, "c0-1")).toBe(lines[1]);
      expect(byId(result, "other")).toBe(lines[2]);
    });

    it("gives an instance whose words no longer line up the template's words, spread over its own span", () => {
      const lines = [
        chorusLine(0, 10),
        chorusLine(1, 40, {
          words: [{ id: "w3", text: "hold me now", sep: "", begin: 40, end: 41, joinsNext: false }],
        }),
      ];

      const result = applyWordDeletion(lines, [del("c0-0", 1)]);

      const copy = byId(result, "c1-0");
      expect(texts(copy)).toEqual(["hold ", "now"]);
      const timed = copy ? timedSyllables(mainTrack(copy)) : [];
      expect([timed[0]?.begin, timed.at(-1)?.end]).toEqual([40, 41]);
    });
  });

  describe("invariants", () => {
    it("does not mutate the input lines", () => {
      const lines = [chorusLine(0, 10), chorusLine(1, 40)];
      const snapshot = structuredClone(lines);

      applyWordDeletion(lines, [del("c0-0", 1)]);

      expect(lines).toEqual(snapshot);
    });

    it("keeps every linked instance's words identical in text after a delete", () => {
      const lines = [chorusLine(0, 10), chorusLine(1, 40), chorusLine(2, 70)];

      const result = applyWordDeletion(lines, [del("c2-0", 0), del("c0-0", 2)]);

      const shapes = new Set(result.map((line) => JSON.stringify(texts(line))));
      expect(shapes.size).toBe(1);
    });
  });
});
