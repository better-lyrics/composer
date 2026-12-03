/**
 * @vitest-environment node
 */

import { applyAlignedTimings } from "@braccato/insync/commands/alignment";
import { lineEditCommand } from "@braccato/insync/commands/line-edits";
import { isRefused } from "@braccato/insync/commands/outcome";
import { snapSyllablesFlush } from "@braccato/insync/commands/word-edits";
import type { LinkGroup } from "@braccato/insync/group";
import type { LineUpdate, LyricLine } from "@braccato/insync/line";
import { mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import type { WordTiming } from "@braccato/insync/word-timing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { subscribeSharedTimingCopied } from "@/lib/shared-timing-signals";
import { useProjectStore } from "@/stores/project";
import { createGroup, createLine } from "@/test/factories";
import { fieldUpdates } from "@/test/field-updates";

const chorus = (instanceIdx: number, begin: number) =>
  createLine({
    id: `c${instanceIdx}`,
    text: "I want",
    words: [
      { text: "I", sep: " ", begin, end: begin + 0.4 },
      { text: "want", begin: begin + 0.5, end: begin + 1 },
    ],
    groupId: "g1",
    instanceIdx,
    templateLineIdx: 0,
  });

function seed(group: LinkGroup, lines: LyricLine[] = [chorus(0, 10), chorus(1, 40)]) {
  useProjectStore.setState({ groups: [group], lines, isDirtySinceHistory: true });
}

function nudgedSecondWord(delta: number): WordTiming[] {
  const words = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
  return words.map((word, i) => (i === 1 ? { ...word, begin: word.begin + delta, end: word.end + delta } : word));
}

function secondWordBegin(id: string) {
  return roleWords(
    useProjectStore.getState().lines.find((line) => line.id === id),
    "main",
  )?.[1]?.begin;
}

const timingWrite = (updates: LineUpdate[]) => lineEditCommand({ command: "edit lines", args: [] }, () => updates);
let unsubscribe: (() => void) | undefined;

beforeEach(() => {
  useProjectStore.getState().reset();
  useProjectStore.getState().clearHistory();
});

afterEach(() => {
  unsubscribe?.();
  unsubscribe = undefined;
});

describe("shared timing in history writes", () => {
  it("updateLinesWithHistory copies a timing edit to the placed sibling", () => {
    seed(createGroup({ id: "g1", sharesTiming: true }));
    useProjectStore
      .getState()
      .commit(timingWrite(fieldUpdates([{ id: "c0", updates: { words: nudgedSecondWord(0.2) } }])));
    expect(secondWordBegin("c1")).toBeCloseTo(40.7, 6);
  });

  it("updateLineWithHistory copies a timing edit to the placed sibling", () => {
    seed(createGroup({ id: "g1", sharesTiming: true }));
    useProjectStore
      .getState()
      .commit(timingWrite(fieldUpdates([{ id: "c0", updates: { words: nudgedSecondWord(0.2) } }])));
    expect(secondWordBegin("c1")).toBeCloseTo(40.7, 6);
  });

  it("makes the edit and its copies one undo step", () => {
    seed(createGroup({ id: "g1", sharesTiming: true }));
    useProjectStore
      .getState()
      .commit(timingWrite(fieldUpdates([{ id: "c0", updates: { words: nudgedSecondWord(0.2) } }])));
    useProjectStore.getState().undo();
    expect(secondWordBegin("c0")).toBeCloseTo(10.5, 6);
    expect(secondWordBegin("c1")).toBeCloseTo(40.5, 6);
  });

  it("notifies once with the touched group ids", () => {
    seed(createGroup({ id: "g1", sharesTiming: true }));
    const notified: (readonly string[])[] = [];
    unsubscribe = subscribeSharedTimingCopied((groupIds) => notified.push(groupIds));
    useProjectStore
      .getState()
      .commit(timingWrite(fieldUpdates([{ id: "c0", updates: { words: nudgedSecondWord(0.2) } }])));
    expect(notified).toEqual([["g1"]]);
  });

  describe("edge cases", () => {
    it("leaves the sibling of an old group where it was", () => {
      seed(createGroup({ id: "g1" }));
      useProjectStore
        .getState()
        .commit(timingWrite(fieldUpdates([{ id: "c0", updates: { words: nudgedSecondWord(0.2) } }])));
      expect(secondWordBegin("c1")).toBeCloseTo(40.5, 6);
    });

    it("keeps a batch that would move a copy below zero and moves that copy alone", () => {
      seed(createGroup({ id: "g1", sharesTiming: true }), [chorus(0, 10), chorus(1, 0.05)]);
      const before = useProjectStore.getState();
      const words = timedSyllables(mainTrack(before.lines[0])).map((word, i) =>
        i === 0 ? { ...word, begin: 9.8 } : word,
      );
      before.commit(timingWrite(fieldUpdates([{ id: "c0", updates: { words } }])));
      const [source, copy] = useProjectStore.getState().lines;
      expect(timedSyllables(mainTrack(source))[0].begin).toBeCloseTo(9.8, 9);
      expect(timedSyllables(mainTrack(copy))[0].begin).toBeCloseTo(0, 9);
      expect(useProjectStore.getState().history).not.toBe(before.history);
    });

    it("never refuses an alignment that would move a copy below zero", () => {
      seed(createGroup({ id: "g1", sharesTiming: true }), [chorus(0, 10), chorus(1, 0.05)]);
      const before = useProjectStore.getState();
      const words = timedSyllables(mainTrack(before.lines[0])).map((word, i) =>
        i === 0 ? { ...word, begin: 9.8 } : word,
      );
      const outcome = before.commit(applyAlignedTimings(fieldUpdates([{ id: "c0", updates: { words } }])));
      expect(isRefused(outcome)).toBe(false);
      expect(timedSyllables(mainTrack(useProjectStore.getState().lines[1]))[0].begin).toBeCloseTo(0, 9);
    });

    it("does not notify when nothing is copied", () => {
      seed(createGroup({ id: "g1" }));
      const notified: (readonly string[])[] = [];
      unsubscribe = subscribeSharedTimingCopied((groupIds) => notified.push(groupIds));
      useProjectStore
        .getState()
        .commit(timingWrite(fieldUpdates([{ id: "c0", updates: { words: nudgedSecondWord(0.2) } }])));
      expect(notified).toEqual([]);
    });
  });
});

describe("shared timing in structural word writes", () => {
  const syllables = (instanceIdx: number, begin: number) =>
    createLine({
      id: `s${instanceIdx}`,
      text: "a|way",
      words: [
        { text: "a", begin, end: begin + 0.2, syllableGroupId: "s" },
        { text: "way", begin: begin + 0.4, end: begin + 0.8, syllableGroupId: "s" },
      ],
      groupId: "g1",
      instanceIdx,
      templateLineIdx: 0,
    });

  it("regression: snapping syllables flush reaches the placed sibling", () => {
    seed(createGroup({ id: "g1", sharesTiming: true }), [syllables(0, 10), syllables(1, 40)]);
    useProjectStore.getState().commit(snapSyllablesFlush("s0", "words"));
    const sibling = useProjectStore.getState().lines.find((line) => line.id === "s1");
    expect(timedSyllables(mainTrack(sibling!))[1]?.begin).toBeCloseTo(
      (sibling && roleWords(sibling, "main"))?.[0]?.end ?? Number.NaN,
      6,
    );
  });

  it("keeps an old group's sibling where it was", () => {
    seed(createGroup({ id: "g1" }), [syllables(0, 10), syllables(1, 40)]);
    useProjectStore.getState().commit(snapSyllablesFlush("s0", "words"));
    expect(
      timedSyllables(mainTrack(useProjectStore.getState().lines.find((line) => line.id === "s1")!))[1]?.begin,
    ).toBeCloseTo(40.4, 6);
  });

  it("makes a snap and its copy one undo step", () => {
    seed(createGroup({ id: "g1", sharesTiming: true }), [syllables(0, 10), syllables(1, 40)]);
    useProjectStore.getState().commit(snapSyllablesFlush("s0", "words"));
    useProjectStore.getState().undo();
    const lines = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(lines.find((line) => line.id === "s0")!))[1]?.begin).toBeCloseTo(10.4, 6);
    expect(timedSyllables(mainTrack(lines.find((line) => line.id === "s1")!))[1]?.begin).toBeCloseTo(40.4, 6);
  });
});
