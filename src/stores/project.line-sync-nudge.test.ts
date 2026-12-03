import { pasteLyrics } from "@braccato/insync/commands/edit-text";
import { pasteLines } from "@braccato/insync/commands/instance-rows";
import { lineFromFields } from "@braccato/insync/line-from-fields";
import { mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it } from "vitest";
import { INITIAL_STATE, useProjectStore } from "@/stores/project";
import { fieldUpdates } from "@/test/field-updates";

// These tests pin the contract that nudging a line-synced row by writing
// only `begin/end` (without `words`) keeps it line-synced. The previous bug
// was that the keyboard handler synthesized a single-word update for line-synced
// rows; the store then cleared `begin/end` and flipped the row to word-synced.

describe("project store · line-sync nudge granularity", () => {
  beforeEach(() => useProjectStore.setState(INITIAL_STATE));

  it("preserves line-sync when only begin/end change", () => {
    const store = useProjectStore.getState();
    store.restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "verse", agentId: "v1", begin: 5, end: 7 }, DEFAULT_SPLIT_CHARACTER)],
    });
    store.commit(pasteLines(fieldUpdates([{ id: "L1", updates: { begin: 5.05, end: 7.05 } }])));
    const after = useProjectStore.getState().lines[0];
    expect(roleWords(after, "main")).toBeUndefined();
    expect(mainTrack(after).begin).toBeCloseTo(5.05);
    expect(mainTrack(after).end).toBeCloseTo(7.05);
  });

  it("preserves line-sync across multiple consecutive nudges (no drift to word-sync)", () => {
    const store = useProjectStore.getState();
    store.restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "verse", agentId: "v1", begin: 5, end: 7 }, DEFAULT_SPLIT_CHARACTER)],
    });
    for (let i = 0; i < 5; i++) {
      const cur = useProjectStore.getState().lines[0];
      store.commit(
        pasteLines(
          fieldUpdates([
            {
              id: "L1",
              updates: { begin: (mainTrack(cur).begin as number) + 0.1, end: (mainTrack(cur).end as number) + 0.1 },
            },
          ]),
        ),
      );
    }
    const after = useProjectStore.getState().lines[0];
    expect(roleWords(after, "main")).toBeUndefined();
    expect(mainTrack(after).begin).toBeCloseTo(5.5);
    expect(mainTrack(after).end).toBeCloseTo(7.5);
  });

  it("undo restores prior line-sync state with no synthetic words appearing", () => {
    const store = useProjectStore.getState();
    store.commit(
      pasteLyrics(useProjectStore.getState().lines, [
        lineFromFields({ id: "L1", text: "verse", agentId: "v1", begin: 5, end: 7 }, DEFAULT_SPLIT_CHARACTER),
      ]),
    );
    store.commit(pasteLines(fieldUpdates([{ id: "L1", updates: { begin: 5.05, end: 7.05 } }])));
    store.undo();
    const after = useProjectStore.getState().lines[0];
    expect(roleWords(after, "main")).toBeUndefined();
    expect(mainTrack(after).begin).toBe(5);
    expect(mainTrack(after).end).toBe(7);
  });

  it("flips to word-sync only when an explicit words array is written", () => {
    const store = useProjectStore.getState();
    store.restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "verse", agentId: "v1", begin: 5, end: 7 }, DEFAULT_SPLIT_CHARACTER)],
    });
    store.commit(
      pasteLines(
        fieldUpdates([
          { id: "L1", updates: { words: [{ id: "w1", text: "verse", sep: "", begin: 5, end: 7, joinsNext: false }] } },
        ]),
      ),
    );
    const after = useProjectStore.getState().lines[0];
    expect(roleWords(after, "main")?.length).toBe(1);
    // store auto-clears begin/end when words appear on a previously line-synced row
    expect(mainTrack(after).begin).toBeUndefined();
    expect(mainTrack(after).end).toBeUndefined();
  });
});

// -- Instance shift via "select all words and nudge" ---------------------------
//
// User mental model: clicking a banner selects all the words in that instance.
// Pressing arrow then nudges all those words by the same delta. The user
// experiences this as "the whole instance shifted", but the underlying code
// is just the regular nudge handler operating on every selected word at once.
// These tests pin that behavior so future refactors of the nudge path can't
// silently break the instance-shift use case.

describe("instance shift = nudging every selected word at once", () => {
  beforeEach(() => useProjectStore.setState(INITIAL_STATE));

  it("nudging all words in an instance shifts every word by the same delta", () => {
    const store = useProjectStore.getState();
    store.commit(
      pasteLyrics(useProjectStore.getState().lines, [
        lineFromFields(
          {
            id: "A",
            text: "I love",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 0,
            words: [
              { id: "w2", text: "I", sep: " ", begin: 10, end: 10.3, joinsNext: false },
              { id: "w3", text: "love", sep: "", begin: 10.3, end: 10.8, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "B",
            text: "all night",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 1,
            words: [
              { id: "w4", text: "all", sep: " ", begin: 11, end: 11.4, joinsNext: false },
              { id: "w5", text: "night", sep: "", begin: 11.4, end: 12, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ]),
    );
    // Simulating what nudgeSelectedWords would output with all-instance selected:
    store.commit(
      pasteLines(
        fieldUpdates([
          {
            id: "A",
            updates: {
              words: [
                { id: "w6", text: "I", sep: " ", begin: 10.5, end: 10.8, joinsNext: false },
                { id: "w7", text: "love", sep: "", begin: 10.8, end: 11.3, joinsNext: false },
              ],
            },
          },
          {
            id: "B",
            updates: {
              words: [
                { id: "w8", text: "all", sep: " ", begin: 11.5, end: 11.9, joinsNext: false },
                { id: "w9", text: "night", sep: "", begin: 11.9, end: 12.5, joinsNext: false },
              ],
            },
          },
        ]),
      ),
    );
    const after = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(after.find((l) => l.id === "A")!))[0].begin).toBeCloseTo(10.5);
    expect(timedSyllables(mainTrack(after.find((l) => l.id === "B")!))[1].end).toBeCloseTo(12.5);
    // group structure preserved
    expect(after.find((l) => l.id === "A")?.groupId).toBe("g1");
    expect(after.find((l) => l.id === "B")?.instanceIdx).toBe(0);
  });

  it("only one instance shifts even when other instances exist", () => {
    const store = useProjectStore.getState();
    store.commit(
      pasteLyrics(useProjectStore.getState().lines, [
        lineFromFields(
          {
            id: "A1",
            text: "x",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 0,
            words: [{ id: "w10", text: "x", sep: "", begin: 10, end: 11, joinsNext: false }],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "A2",
            text: "x",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 1,
            templateLineIdx: 0,
            words: [{ id: "w11", text: "x", sep: "", begin: 30, end: 31, joinsNext: false }],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ]),
    );
    // Only nudge instance 0
    store.commit(
      pasteLines(
        fieldUpdates([
          {
            id: "A1",
            updates: { words: [{ id: "w12", text: "x", sep: "", begin: 10.5, end: 11.5, joinsNext: false }] },
          },
        ]),
      ),
    );
    const after = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(after.find((l) => l.id === "A1")!))[0].begin).toBeCloseTo(10.5);
    // Instance 1 unchanged, proving shift is per-selection, not group-wide
    expect(timedSyllables(mainTrack(after.find((l) => l.id === "A2")!))[0].begin).toBe(30);
  });
});
