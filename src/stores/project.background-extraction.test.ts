/**
 * @vitest-environment node
 */

import { extractInlineFromLine } from "@braccato/insync/background-vocal-extraction";
import { pasteLines } from "@braccato/insync/commands/instance-rows";
import { type LineFields, lineFromFields } from "@braccato/insync/line-from-fields";
import { manualBackgroundWordEdit } from "@braccato/insync/line-lane-word-edits";
import { backgroundText, lineText } from "@braccato/insync/line-text";
import { backgroundTrack, mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { beforeEach, describe, expect, it } from "vitest";
import { useProjectStore } from "@/stores/project";
import { fieldUpdates } from "@/test/field-updates";

beforeEach(() => {
  useProjectStore.getState().reset();
  useProjectStore.getState().clearHistory();
});

const CHORUS_GROUP = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 } as const;

// -- Per-line "Pull from ( )" action through the real store -------------------
//
// Replicates handleExtractLine from src/views/edit.tsx: classify the target
// line, extract its inline parentheses, and write { text, words, backgroundText }
// via updateLineWithHistory. The reviewer claimed this desyncs linked instance
// siblings. These tests run the real mutator and assert siblings stay in sync.

describe("project store · background extraction on linked lines", () => {
  function seedLinkedChorus(lines: LineFields[]) {
    useProjectStore.setState({
      groups: [CHORUS_GROUP],
      lines: lines.map((line) => lineFromFields(line, DEFAULT_SPLIT_CHARACTER)),
    });
    useProjectStore.getState().clearHistory();
  }

  function applyPullFromParens(lineId: string) {
    const target = useProjectStore.getState().lines.find((l) => l.id === lineId);
    if (!target) throw new Error(`line ${lineId} not found`);
    const extracted = extractInlineFromLine(
      target,
      { mergeStandaloneLines: false, preserveBrackets: false, separator: "space" },
      DEFAULT_SPLIT_CHARACTER,
    );
    useProjectStore.getState().commit(
      pasteLines(
        fieldUpdates([
          {
            id: target.id,
            updates: {
              text: lineText(extracted, DEFAULT_SPLIT_CHARACTER),
              words: roleWords(extracted, "main"),
              backgroundText: backgroundText(extracted, DEFAULT_SPLIT_CHARACTER),
            },
          },
        ]),
      ),
    );
  }

  it("propagates an untimed inline extraction to the linked sibling", () => {
    seedLinkedChorus([
      { id: "a0", text: "Hello (ooh)", agentId: "v1", groupId: "g1", instanceIdx: 0, templateLineIdx: 0 },
      { id: "a1", text: "Hello (ooh)", agentId: "v1", groupId: "g1", instanceIdx: 1, templateLineIdx: 0 },
    ]);

    applyPullFromParens("a0");

    const lines = useProjectStore.getState().lines;
    const a0 = lines.find((l) => l.id === "a0");
    const a1 = lines.find((l) => l.id === "a1");

    expect(lineText(a0!, DEFAULT_SPLIT_CHARACTER)).toBe("Hello");
    expect(backgroundText(a0!, DEFAULT_SPLIT_CHARACTER)).toBe("ooh");
    expect(lineText(a1!, DEFAULT_SPLIT_CHARACTER)).toBe("Hello");
    expect(backgroundText(a1!, DEFAULT_SPLIT_CHARACTER)).toBe("ooh");
    expect(a0 && lineText(a0, DEFAULT_SPLIT_CHARACTER)).not.toContain("(");
    expect(a1 && lineText(a1, DEFAULT_SPLIT_CHARACTER)).not.toContain("(");
  });

  it("keeps link metadata on both siblings after an untimed extraction", () => {
    seedLinkedChorus([
      { id: "a0", text: "Hello (ooh)", agentId: "v1", groupId: "g1", instanceIdx: 0, templateLineIdx: 0 },
      { id: "a1", text: "Hello (ooh)", agentId: "v1", groupId: "g1", instanceIdx: 1, templateLineIdx: 0 },
    ]);

    applyPullFromParens("a0");

    const lines = useProjectStore.getState().lines;
    for (const id of ["a0", "a1"]) {
      const line = lines.find((l) => l.id === id);
      expect(line?.groupId).toBe("g1");
      expect(line?.templateLineIdx).toBe(0);
    }
    expect(lines.find((l) => l.id === "a0")?.instanceIdx).toBe(0);
    expect(lines.find((l) => l.id === "a1")?.instanceIdx).toBe(1);
  });

  it("propagates a word-synced inline extraction to the linked sibling, preserving sibling timing", () => {
    seedLinkedChorus([
      {
        id: "a0",
        text: "Hello (ooh)",
        agentId: "v1",
        groupId: "g1",
        instanceIdx: 0,
        templateLineIdx: 0,
        words: [
          { id: "w1", text: "Hello", sep: " ", begin: 0, end: 1, joinsNext: false },
          { id: "w2", text: "(ooh)", sep: "", begin: 1, end: 2, joinsNext: false },
        ],
      },
      {
        id: "a1",
        text: "Hello (ooh)",
        agentId: "v1",
        groupId: "g1",
        instanceIdx: 1,
        templateLineIdx: 0,
        words: [
          { id: "w3", text: "Hello", sep: " ", begin: 30, end: 31.5, joinsNext: false },
          { id: "w4", text: "(ooh)", sep: "", begin: 31.5, end: 33, joinsNext: false },
        ],
      },
    ]);

    applyPullFromParens("a0");

    const lines = useProjectStore.getState().lines;
    const a0 = lines.find((l) => l.id === "a0");
    const a1 = lines.find((l) => l.id === "a1");

    expect(lineText(a0!, DEFAULT_SPLIT_CHARACTER)).toBe("Hello");
    expect(lineText(a1!, DEFAULT_SPLIT_CHARACTER)).toBe("Hello");
    expect(backgroundText(a0!, DEFAULT_SPLIT_CHARACTER)).toBe("ooh");
    expect(backgroundText(a1!, DEFAULT_SPLIT_CHARACTER)).toBe("ooh");

    expect(timedSyllables(mainTrack(a0!)).map((w) => w.text)).toEqual(["Hello"]);
    expect(timedSyllables(mainTrack(a1!)).map((w) => w.text)).toEqual(["Hello"]);

    expect(timedSyllables(mainTrack(a0!))[0].begin).toBe(0);
    expect(timedSyllables(mainTrack(a0!))[0].end).toBe(1);
    expect(timedSyllables(mainTrack(a1!))[0].begin).toBe(30);
    expect(timedSyllables(mainTrack(a1!))[0].end).toBe(31.5);
  });

  it("leaves a detached sibling untouched when extracting on the source", () => {
    seedLinkedChorus([
      { id: "a0", text: "Hello (ooh)", agentId: "v1", groupId: "g1", instanceIdx: 0, templateLineIdx: 0 },
      {
        id: "a1",
        text: "Hello (ooh)",
        agentId: "v1",
        groupId: "g1",
        instanceIdx: 1,
        templateLineIdx: 0,
        detached: true,
      },
    ]);

    applyPullFromParens("a0");

    const lines = useProjectStore.getState().lines;
    expect(lineText(lines.find((l) => l.id === "a0")!, DEFAULT_SPLIT_CHARACTER)).toBe("Hello");
    expect(lineText(lines.find((l) => l.id === "a1")!, DEFAULT_SPLIT_CHARACTER)).toBe("Hello (ooh)");
  });

  it("propagates the background provenance flag to the linked sibling", () => {
    seedLinkedChorus([
      { id: "a0", text: "Hello (ooh)", agentId: "v1", groupId: "g1", instanceIdx: 0, templateLineIdx: 0 },
      { id: "a1", text: "Hello (ooh)", agentId: "v1", groupId: "g1", instanceIdx: 1, templateLineIdx: 0 },
    ]);

    useProjectStore.getState().commit(
      pasteLines(
        fieldUpdates([
          {
            id: "a0",
            updates: {
              text: "Hello",
              backgroundText: "ooh",
              backgroundTextSource: "extraction",
            },
          },
        ]),
      ),
    );

    const lines = useProjectStore.getState().lines;
    const a0 = lines.find((l) => l.id === "a0");
    const a1 = lines.find((l) => l.id === "a1");

    expect(backgroundText(a0!, DEFAULT_SPLIT_CHARACTER)).toBe("ooh");
    expect(backgroundTrack(a0!)?.source).toBe("extraction");
    expect(backgroundText(a1!, DEFAULT_SPLIT_CHARACTER)).toBe("ooh");
    expect(backgroundTrack(a1!)?.source).toBe("extraction");
  });

  it("propagates a cleared background provenance flag to the linked sibling", () => {
    seedLinkedChorus([
      {
        id: "a0",
        text: "Hello",
        agentId: "v1",
        groupId: "g1",
        instanceIdx: 0,
        templateLineIdx: 0,
        backgroundText: "ooh",
        backgroundTextSource: "extraction",
      },
      {
        id: "a1",
        text: "Hello",
        agentId: "v1",
        groupId: "g1",
        instanceIdx: 1,
        templateLineIdx: 0,
        backgroundText: "ooh",
        backgroundTextSource: "extraction",
      },
    ]);

    useProjectStore.getState().commit(
      pasteLines(
        fieldUpdates([
          {
            id: "a0",
            updates: {
              backgroundText: undefined,
              backgroundTextSource: undefined,
            },
          },
        ]),
      ),
    );

    const lines = useProjectStore.getState().lines;
    const a0 = lines.find((l) => l.id === "a0");
    const a1 = lines.find((l) => l.id === "a1");

    expect(a0 && backgroundText(a0, DEFAULT_SPLIT_CHARACTER)).toBeUndefined();
    expect(a0 && backgroundTrack(a0)?.source).toBeUndefined();
    expect(a1 && backgroundText(a1, DEFAULT_SPLIT_CHARACTER)).toBeUndefined();
    expect(a1 && backgroundTrack(a1)?.source).toBeUndefined();
  });

  it("flips the linked sibling's provenance to manual when bg words are edited in the timeline", () => {
    seedLinkedChorus([
      {
        id: "a0",
        text: "Hello",
        agentId: "v1",
        groupId: "g1",
        instanceIdx: 0,
        templateLineIdx: 0,
        words: [{ id: "w5", text: "Hello", sep: "", begin: 0, end: 1, joinsNext: false }],
        backgroundText: "ooh aah",
        backgroundWords: [
          { id: "w6", text: "ooh", sep: " ", begin: 1, end: 1.5, joinsNext: false },
          { id: "w7", text: "aah", sep: "", begin: 1.5, end: 2, joinsNext: false },
        ],
        backgroundTextSource: "extraction",
      },
      {
        id: "a1",
        text: "Hello",
        agentId: "v1",
        groupId: "g1",
        instanceIdx: 1,
        templateLineIdx: 0,
        words: [{ id: "w8", text: "Hello", sep: "", begin: 30, end: 31, joinsNext: false }],
        backgroundText: "ooh aah",
        backgroundWords: [
          { id: "w9", text: "ooh", sep: " ", begin: 31, end: 31.5, joinsNext: false },
          { id: "w10", text: "aah", sep: "", begin: 31.5, end: 32, joinsNext: false },
        ],
        backgroundTextSource: "extraction",
      },
    ]);

    const edited = [
      { id: "w11", text: "ooh", sep: " ", begin: 1, end: 1.5, joinsNext: false },
      { id: "w12", text: "aah", sep: "", begin: 1.5, end: 1.8, joinsNext: false },
    ];
    const a0Before = useProjectStore.getState().lines.find((line) => line.id === "a0")!;
    useProjectStore
      .getState()
      .commit(pasteLines([{ id: "a0", updates: manualBackgroundWordEdit(a0Before, edited, DEFAULT_SPLIT_CHARACTER) }]));

    const lines = useProjectStore.getState().lines;
    const a0 = lines.find((l) => l.id === "a0");
    const a1 = lines.find((l) => l.id === "a1");

    expect(backgroundTrack(a0!)?.source).toBe("manual");
    expect(backgroundTrack(a1!)?.source).toBe("manual");
    expect(timedSyllables(backgroundTrack(a0!))[1].end).toBe(1.8);
    // Sibling keeps its own instance-local timing, only the word structure mirrors.
    expect(timedSyllables(backgroundTrack(a1!))[0].begin).toBe(31);
    expect(timedSyllables(backgroundTrack(a1!)).map((w) => w.text + w.sep)).toEqual(["ooh ", "aah"]);
  });

  it("produces a single undoable history entry covering source + sibling", () => {
    seedLinkedChorus([
      { id: "a0", text: "Hello (ooh)", agentId: "v1", groupId: "g1", instanceIdx: 0, templateLineIdx: 0 },
      { id: "a1", text: "Hello (ooh)", agentId: "v1", groupId: "g1", instanceIdx: 1, templateLineIdx: 0 },
    ]);

    applyPullFromParens("a0");
    expect(useProjectStore.getState().canUndo()).toBe(true);

    useProjectStore.getState().undo();
    const lines = useProjectStore.getState().lines;
    expect(lineText(lines.find((l) => l.id === "a0")!, DEFAULT_SPLIT_CHARACTER)).toBe("Hello (ooh)");
    expect(lineText(lines.find((l) => l.id === "a1")!, DEFAULT_SPLIT_CHARACTER)).toBe("Hello (ooh)");
  });
});
