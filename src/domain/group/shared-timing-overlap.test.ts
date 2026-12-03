import { lineEditCommand } from "@braccato/insync/commands/line-edits";
import { timeRangeResolver } from "@braccato/insync/group-shared-timing";
import type { LineUpdate, LyricLine } from "@braccato/insync/line";
import { shiftLineTiming } from "@braccato/insync/line-shift";
import { mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { nudgeSelectedWords } from "@braccato/insync/selection-nudge";
import { stretchSelections } from "@braccato/insync/selection-stretch";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { commitGesture } from "@braccato/insync/sync-commit-gesture";
import { clampBoundaryTime } from "@braccato/insync/word-boundary";
import { boundsOverlap } from "@braccato/insync/word-overlap";
import type { WordTiming } from "@braccato/insync/word-timing";
import { beforeEach, describe, expect, it } from "vitest";
import { useProjectStore } from "@/stores/project";
import { createGroup, createLine, createWord, createWords } from "@/test/factories";
import { fieldUpdates } from "@/test/field-updates";

// -- Fixtures -----------------------------------------------------------------

const DURATION = 20;
const MIN_WORD_DURATION = 0.05;
const INSTANCE_STARTS = [2, 10, 17.5];
const SOURCE_INSTANCE = 1;

function chorusLines(instanceIdx: number): LyricLine[] {
  const start = INSTANCE_STARTS[instanceIdx];
  return [
    createLine({
      id: `a${instanceIdx}`,
      text: "I want",
      groupId: "g1",
      instanceIdx,
      templateLineIdx: 0,
      words: createWords([
        { text: "I", sep: " ", begin: start, end: start + 0.4 },
        { text: "want", begin: start + 0.5, end: start + 1 },
      ]),
      backgroundText: "oh",
      backgroundWords: [createWord({ text: "oh", begin: start + 0.2, end: start + 0.8 })],
    }),
    createLine({
      id: `b${instanceIdx}`,
      text: "you now",
      groupId: "g1",
      instanceIdx,
      templateLineIdx: 1,
      words: createWords([
        { text: "you", sep: " ", begin: start + 1.2, end: start + 1.6 },
        { text: "now", begin: start + 1.7, end: start + 2.2 },
      ]),
    }),
  ];
}

function seedSong(): void {
  const verse = createLine({ id: "x", text: "hey", words: [createWord({ text: "hey", begin: 6, end: 7 })] });
  useProjectStore.setState({
    lines: [...chorusLines(0), verse, ...chorusLines(1), ...chorusLines(2)],
    groups: [createGroup({ id: "g1", sharesTiming: true })],
  });
}

// -- Helpers ------------------------------------------------------------------

const store = () => useProjectStore.getState();
const lineById = (id: string): LyricLine => {
  const line = store().lines.find((candidate) => candidate.id === id);
  if (!line) throw new Error(`missing line ${id}`);
  return line;
};
const rangeOf = () => timeRangeResolver(store().lines, store().groups, DURATION);

function commit(updates: LineUpdate[]): void {
  store().commit(lineEditCommand({ command: "edit lines", args: [] }, () => updates));
}

function selectWords(lineId: string, count: number) {
  return Array.from({ length: count }, (_, wordIndex) => ({ lineId, wordIndex, type: "word" as const }));
}

function expectTrackClean(track: readonly WordTiming[] | undefined, label: string): void {
  if (!track) return;
  track.forEach((word, index) => {
    expect(word.begin, `${label} word ${index} starts inside the song`).toBeGreaterThanOrEqual(0);
    expect(word.end, `${label} word ${index} ends inside the song`).toBeLessThanOrEqual(DURATION);
    if (index > 0)
      expect(boundsOverlap(track[index - 1], word), `${label} words ${index - 1} and ${index}`).toBe(false);
  });
}

function expectNoOverlapInSharedInstances(): void {
  for (const line of store().lines.filter((candidate) => candidate.groupId === "g1")) {
    expectTrackClean(roleWords(line, "main"), `${line.id} main`);
    expectTrackClean(roleWords(line, "bg"), `${line.id} background`);
  }
}

function expectCopiesFollowSource(templateLine: "a" | "b"): void {
  const source = timedSyllables(mainTrack(lineById(`${templateLine}${SOURCE_INSTANCE}`)));
  for (const instanceIdx of [0, 2]) {
    const offset = INSTANCE_STARTS[instanceIdx] - INSTANCE_STARTS[SOURCE_INSTANCE];
    const copy = timedSyllables(mainTrack(lineById(`${templateLine}${instanceIdx}`)));
    copy.forEach((word, index) => expect(word.begin).toBeCloseTo(source[index].begin + offset, 6));
  }
}

// -- Tests --------------------------------------------------------------------

describe("shared timing edits leave no overlap in any placed instance", () => {
  beforeEach(seedSong);

  it("word nudge", () => {
    const { updates } = nudgeSelectedWords(
      store().lines,
      selectWords("a1", 2),
      -50,
      rangeOf(),
      DEFAULT_SPLIT_CHARACTER,
    );
    commit(updates);

    expect(timedSyllables(mainTrack(lineById("a1")))[0].begin).toBe(8);
    expectCopiesFollowSource("a");
    expectNoOverlapInSharedInstances();
  });

  it("boundary drag", () => {
    const words = timedSyllables(mainTrack(lineById("b1")));
    const end = clampBoundaryTime({
      words,
      wordIndex: words.length - 1,
      edge: "end",
      time: 50,
      minDuration: MIN_WORD_DURATION,
      rollNeighbour: false,
      range: rangeOf()(lineById("b1")),
    });
    commit(
      fieldUpdates([
        {
          id: "b1",
          updates: { words: words.map((word, index) => (index === words.length - 1 ? { ...word, end } : word)) },
        },
      ]),
    );

    expect(timedSyllables(mainTrack(lineById("b1"))).at(-1)?.end).toBe(12.5);
    expectCopiesFollowSource("b");
    expectNoOverlapInSharedInstances();
  });

  it("stretch", () => {
    const selection = [...selectWords("a1", 2), ...selectWords("b1", 2)];
    const { updates, appliedFactor } = stretchSelections(
      store().lines,
      selection,
      10,
      {
        rangeOf: rangeOf(),
        minWordDuration: MIN_WORD_DURATION,
      },
      DEFAULT_SPLIT_CHARACTER,
    );
    commit(updates);

    expect(appliedFactor).toBeCloseTo((12.5 - 10) / 2.2, 6);
    expectCopiesFollowSource("a");
    expectCopiesFollowSource("b");
    expectNoOverlapInSharedInstances();
  });

  it("line shift", () => {
    const line = lineById("a1");
    commit([{ id: line.id, updates: shiftLineTiming(line, -50, rangeOf()(line)) }]);

    expect(timedSyllables(mainTrack(lineById("a1")))[0].begin).toBe(8);
    expectCopiesFollowSource("a");
    expectNoOverlapInSharedInstances();
  });

  it("sync gesture closing time", () => {
    const gesture = commitGesture(store().lines, "tap-word", {
      cursor: { lineIndex: 3, wordIndex: 0 },
      jumped: false,
      time: 6.5,
      defaultWordDuration: 0.3,
      groups: store().groups,
      splitChar: DEFAULT_SPLIT_CHARACTER,
    });
    if (!gesture) throw new Error("tap produced no commit");
    commit(gesture.lineUpdates);

    expect(timedSyllables(mainTrack(lineById("a1")))[0].begin).toBe(8);
    expect(timedSyllables(mainTrack(lineById("x")))[0].end).toBe(7);
    expectCopiesFollowSource("a");
    expectNoOverlapInSharedInstances();
  });
});
