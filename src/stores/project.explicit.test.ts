import { addInstance } from "@braccato/insync/commands/instance-edits";
import { markWordsExplicit, toggleWordExplicit } from "@braccato/insync/commands/word-edits";
import type { LinkGroup } from "@braccato/insync/group";
import type { LineTemplate } from "@braccato/insync/group-template";
import type { LyricLine } from "@braccato/insync/line";
import { lineFromFields } from "@braccato/insync/line-from-fields";
import { backgroundText } from "@braccato/insync/line-text";
import { backgroundTrack, mainTrack, timedSyllables } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { beforeEach, describe, expect, it } from "vitest";
/**
 * @vitest-environment node
 */
import { useProjectStore } from "@/stores/project";

beforeEach(() => {
  useProjectStore.getState().reset();
  useProjectStore.getState().clearHistory();
});

function seedSingleLine(line: LyricLine) {
  useProjectStore.getState().restoreLyrics({ lines: [line] });
}

describe("toggleWordExplicit · single line", () => {
  it("sets explicit: true on a previously unmarked word", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "I fuck you",
          agentId: "v1",
          words: [
            { id: "w1", text: "I", sep: " ", begin: 0, end: 0.3, joinsNext: false },
            { id: "w2", text: "fuck", sep: " ", begin: 0.3, end: 0.6, joinsNext: false },
            { id: "w3", text: "you", sep: "", begin: 0.6, end: 1, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore.getState().commit(toggleWordExplicit("L1", "words", [1]));
    const updated = useProjectStore.getState().lines[0];
    expect(timedSyllables(mainTrack(updated))[0].explicit).toBeUndefined();
    expect(timedSyllables(mainTrack(updated))[1].explicit).toBe(true);
    expect(timedSyllables(mainTrack(updated))[2].explicit).toBeUndefined();
  });

  it("removes the explicit key (does not store false) when toggling a marked word", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "fuck",
          agentId: "v1",
          words: [{ id: "w4", text: "fuck", sep: "", begin: 0, end: 1, explicit: true, joinsNext: false }],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore.getState().commit(toggleWordExplicit("L1", "words", [0]));
    const word = timedSyllables(mainTrack(useProjectStore.getState().lines[0]))[0];
    expect("explicit" in word).toBe(false);
  });

  it("marks all targeted words when at least one is unmarked", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "a b c",
          agentId: "v1",
          words: [
            { id: "w5", text: "a", sep: " ", begin: 0, end: 0.3, joinsNext: false },
            { id: "w6", text: "b", sep: " ", begin: 0.3, end: 0.6, explicit: true, joinsNext: false },
            { id: "w7", text: "c", sep: "", begin: 0.6, end: 1, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore.getState().commit(toggleWordExplicit("L1", "words", [0, 1, 2]));
    const words = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(words[0].explicit).toBe(true);
    expect(words[1].explicit).toBe(true);
    expect(words[2].explicit).toBe(true);
  });

  it("unmarks all targeted words when every one is already marked", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "a b c",
          agentId: "v1",
          words: [
            { id: "w8", text: "a", sep: " ", begin: 0, end: 0.3, explicit: true, joinsNext: false },
            { id: "w9", text: "b", sep: " ", begin: 0.3, end: 0.6, explicit: true, joinsNext: false },
            { id: "w10", text: "c", sep: "", begin: 0.6, end: 1, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore.getState().commit(toggleWordExplicit("L1", "words", [0, 1]));
    const words = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(words[0].explicit).toBeUndefined();
    expect(words[1].explicit).toBeUndefined();
  });

  it("operates on backgroundWords when field='backgroundWords'", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "main",
          agentId: "v1",
          words: [{ id: "w11", text: "main", sep: "", begin: 0, end: 1, joinsNext: false }],
          backgroundText: "oh shit",
          backgroundWords: [
            { id: "w12", text: "oh", sep: " ", begin: 1, end: 1.25, joinsNext: false },
            { id: "w13", text: "shit", sep: "", begin: 1.25, end: 1.5, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore.getState().commit(toggleWordExplicit("L1", "backgroundWords", [1]));
    const line = useProjectStore.getState().lines[0];
    expect(timedSyllables(mainTrack(line))[0].explicit).toBeUndefined();
    expect(timedSyllables(backgroundTrack(line))[0].explicit).toBeUndefined();
    expect(timedSyllables(backgroundTrack(line))[1].explicit).toBe(true);
  });
});

describe("toggleWordExplicit · linked-line propagation", () => {
  function seedLinkedGroup() {
    const group: LinkGroup = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 };
    useProjectStore.getState().restoreLyrics({ groups: [group] });
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields(
          {
            id: "A",
            text: "I fuck you",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 0,
            words: [
              { id: "w14", text: "I", sep: " ", begin: 0, end: 0.3, joinsNext: false },
              { id: "w15", text: "fuck", sep: " ", begin: 0.3, end: 0.6, joinsNext: false },
              { id: "w16", text: "you", sep: "", begin: 0.6, end: 1, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "B",
            text: "I fuck you",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 1,
            templateLineIdx: 0,
            words: [
              { id: "w17", text: "I", sep: " ", begin: 30, end: 30.4, joinsNext: false },
              { id: "w18", text: "fuck", sep: " ", begin: 30.4, end: 30.7, joinsNext: false },
              { id: "w19", text: "you", sep: "", begin: 30.7, end: 31.2, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ],
    });
  }

  it("propagates the flag to linked siblings while preserving sibling timing", () => {
    seedLinkedGroup();
    useProjectStore.getState().commit(toggleWordExplicit("A", "words", [1]));
    const lines = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(lines[0]))[1].explicit).toBe(true);
    expect(timedSyllables(mainTrack(lines[1]))[1].explicit).toBe(true);
    expect(timedSyllables(mainTrack(lines[1]))[1].begin).toBeCloseTo(30.4);
    expect(timedSyllables(mainTrack(lines[1]))[1].end).toBeCloseTo(30.7);
  });

  it("does not propagate to detached siblings", () => {
    seedLinkedGroup();
    useProjectStore.getState().restoreLyrics({
      lines: useProjectStore.getState().lines.map((l) => (l.id === "B" ? { ...l, detached: true } : l)),
    });
    useProjectStore.getState().commit(toggleWordExplicit("A", "words", [1]));
    const lines = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(lines[0]))[1].explicit).toBe(true);
    expect(timedSyllables(mainTrack(lines[1]))[1].explicit).toBeUndefined();
  });

  it("clears the flag on siblings when source unmarks", () => {
    const group: LinkGroup = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 };
    useProjectStore.getState().restoreLyrics({ groups: [group] });
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields(
          {
            id: "A",
            text: "I fuck you",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 0,
            words: [
              { id: "w20", text: "I", sep: " ", begin: 0, end: 0.3, joinsNext: false },
              { id: "w21", text: "fuck", sep: " ", begin: 0.3, end: 0.6, explicit: true, joinsNext: false },
              { id: "w22", text: "you", sep: "", begin: 0.6, end: 1, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "B",
            text: "I fuck you",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 1,
            templateLineIdx: 0,
            words: [
              { id: "w23", text: "I", sep: " ", begin: 30, end: 30.4, joinsNext: false },
              { id: "w24", text: "fuck", sep: " ", begin: 30.4, end: 30.7, explicit: true, joinsNext: false },
              { id: "w25", text: "you", sep: "", begin: 30.7, end: 31.2, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ],
    });
    useProjectStore.getState().commit(toggleWordExplicit("A", "words", [1]));
    const lines = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(lines[0]))[1].explicit).toBeUndefined();
    expect(timedSyllables(mainTrack(lines[1]))[1].explicit).toBeUndefined();
  });
});

describe("addInstance · template materialization carries explicit", () => {
  it("carries explicit from WordTemplate onto the materialized WordTiming (words)", () => {
    const group: LinkGroup = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 };
    useProjectStore.getState().restoreLyrics({ groups: [group] });
    const structure: LineTemplate[] = [
      {
        text: "I fuck you",
        agentId: "v1",
        relativeBegin: 0,
        relativeEnd: 1,
        words: [
          { text: "I", sep: " ", relativeBegin: 0, relativeEnd: 0.3, joinsNext: false },
          { text: "fuck", sep: " ", relativeBegin: 0.3, relativeEnd: 0.6, explicit: true, joinsNext: false },
          { text: "you", sep: "", relativeBegin: 0.6, relativeEnd: 1, joinsNext: false },
        ],
      },
    ];
    useProjectStore.getState().commit(addInstance("g1", structure, 30));
    const line = useProjectStore.getState().lines.find((l) => l.groupId === "g1");
    expect(line).toBeDefined();
    expect(timedSyllables(mainTrack(line!))[0].explicit).toBeUndefined();
    expect(timedSyllables(mainTrack(line!))[1].explicit).toBe(true);
    expect(timedSyllables(mainTrack(line!))[1].begin).toBeCloseTo(30.3);
    expect(timedSyllables(mainTrack(line!))[2].explicit).toBeUndefined();
  });

  it("carries explicit from WordTemplate onto backgroundWords", () => {
    const group: LinkGroup = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 };
    useProjectStore.getState().restoreLyrics({ groups: [group] });
    const structure: LineTemplate[] = [
      {
        text: "main",
        agentId: "v1",
        relativeBegin: 0,
        relativeEnd: 1,
        words: [{ text: "main", sep: "", relativeBegin: 0, relativeEnd: 1, joinsNext: false }],
        backgroundText: "oh shit",
        backgroundWords: [
          { text: "oh", sep: " ", relativeBegin: 0, relativeEnd: 0.5, joinsNext: false },
          { text: "shit", sep: "", relativeBegin: 0.5, relativeEnd: 1, explicit: true, joinsNext: false },
        ],
      },
    ];
    useProjectStore.getState().commit(addInstance("g1", structure, 10));
    const line = useProjectStore.getState().lines.find((l) => l.groupId === "g1");
    expect(timedSyllables(backgroundTrack(line!))[0].explicit).toBeUndefined();
    expect(timedSyllables(backgroundTrack(line!))[1].explicit).toBe(true);
    expect(timedSyllables(backgroundTrack(line!))[1].begin).toBeCloseTo(10.5);
  });
});

describe("toggleWordExplicit · history", () => {
  it("creates a history entry so undo restores the previous flag state", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "fuck",
          agentId: "v1",
          words: [{ id: "w26", text: "fuck", sep: "", begin: 0, end: 1, joinsNext: false }],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore.getState().commit(toggleWordExplicit("L1", "words", [0]));
    expect(timedSyllables(mainTrack(useProjectStore.getState().lines[0]))[0].explicit).toBe(true);
    useProjectStore.getState().undo();
    expect(timedSyllables(mainTrack(useProjectStore.getState().lines[0]))[0].explicit).toBeUndefined();
  });
});

describe("toggleWordExplicit · syllable expansion (issue #62)", () => {
  it("marks every syllable of a multi-syllable word when one syllable is targeted", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "I fu|cking love it",
          agentId: "v1",
          words: [
            { id: "w27", text: "I", sep: " ", begin: 0, end: 0.3, joinsNext: false },
            { id: "w28", text: "fu", sep: "", begin: 0.3, end: 0.4, joinsNext: true },
            { id: "w29", text: "cking", sep: " ", begin: 0.4, end: 0.6, joinsNext: false },
            { id: "w30", text: "love", sep: " ", begin: 0.6, end: 0.8, joinsNext: false },
            { id: "w31", text: "it", sep: "", begin: 0.8, end: 1, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore.getState().commit(toggleWordExplicit("L1", "words", [1]));
    const words = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(words[1].explicit).toBe(true);
    expect(words[2].explicit).toBe(true);
    expect(words[0].explicit).toBeUndefined();
    expect(words[3].explicit).toBeUndefined();
  });

  it("unmarks every syllable of a multi-syllable word when all are marked", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "fu|cking",
          agentId: "v1",
          words: [
            { id: "w32", text: "fu", sep: "", begin: 0, end: 0.5, explicit: true, joinsNext: true },
            { id: "w33", text: "cking", sep: "", begin: 0.5, end: 1, explicit: true, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore.getState().commit(toggleWordExplicit("L1", "words", [1]));
    const words = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(words[0].explicit).toBeUndefined();
    expect(words[1].explicit).toBeUndefined();
  });

  it("expansion propagates to every syllable on linked siblings", () => {
    const group: LinkGroup = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 };
    useProjectStore.getState().restoreLyrics({ groups: [group] });
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields(
          {
            id: "A",
            text: "fu|cking yeah",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 0,
            words: [
              { id: "w34", text: "fu", sep: "", begin: 0, end: 0.2, joinsNext: true },
              { id: "w35", text: "cking", sep: " ", begin: 0.2, end: 0.5, joinsNext: false },
              { id: "w36", text: "yeah", sep: "", begin: 0.5, end: 1, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "B",
            text: "fu|cking yeah",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 1,
            templateLineIdx: 0,
            words: [
              { id: "w37", text: "fu", sep: "", begin: 30, end: 30.2, joinsNext: true },
              { id: "w38", text: "cking", sep: " ", begin: 30.2, end: 30.5, joinsNext: false },
              { id: "w39", text: "yeah", sep: "", begin: 30.5, end: 31, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ],
    });
    useProjectStore.getState().commit(toggleWordExplicit("A", "words", [0]));
    const lines = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(lines[0]))[0].explicit).toBe(true);
    expect(timedSyllables(mainTrack(lines[0]))[1].explicit).toBe(true);
    expect(timedSyllables(mainTrack(lines[1]))[0].explicit).toBe(true);
    expect(timedSyllables(mainTrack(lines[1]))[1].explicit).toBe(true);
  });
});

describe("markWordsExplicit · syllable + batch (issue #62)", () => {
  it("expands a single syllable target to the whole word", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "fu|cking yeah",
          agentId: "v1",
          words: [
            { id: "w40", text: "fu", sep: "", begin: 0, end: 0.2, joinsNext: true },
            { id: "w41", text: "cking", sep: " ", begin: 0.2, end: 0.5, joinsNext: false },
            { id: "w42", text: "yeah", sep: "", begin: 0.5, end: 1, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore.getState().commit(markWordsExplicit([{ lineId: "L1", field: "words", wordIndex: 0 }], true));
    const words = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(words[0].explicit).toBe(true);
    expect(words[1].explicit).toBe(true);
    expect(words[2].explicit).toBeUndefined();
  });

  it("preserves a previously-set explicit flag on another word when batch-marking across linked siblings", () => {
    const group: LinkGroup = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 };
    useProjectStore.getState().restoreLyrics({ groups: [group] });
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields(
          {
            id: "A",
            text: "fuck this shit",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 0,
            words: [
              { id: "w43", text: "fuck", sep: " ", begin: 0, end: 0.3, joinsNext: false },
              { id: "w44", text: "this", sep: " ", begin: 0.3, end: 0.6, joinsNext: false },
              { id: "w45", text: "shit", sep: "", begin: 0.6, end: 1, explicit: true, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "B",
            text: "fuck this shit",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 1,
            templateLineIdx: 0,
            words: [
              { id: "w46", text: "fuck", sep: " ", begin: 30, end: 30.3, joinsNext: false },
              { id: "w47", text: "this", sep: " ", begin: 30.3, end: 30.6, joinsNext: false },
              { id: "w48", text: "shit", sep: "", begin: 30.6, end: 31, explicit: true, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ],
    });
    useProjectStore.getState().commit(
      markWordsExplicit(
        [
          { lineId: "A", field: "words", wordIndex: 0 },
          { lineId: "B", field: "words", wordIndex: 0 },
        ],
        true,
      ),
    );
    const lines = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(lines[0]))[0].explicit).toBe(true);
    expect(timedSyllables(mainTrack(lines[0]))[2].explicit).toBe(true);
    expect(timedSyllables(mainTrack(lines[1]))[0].explicit).toBe(true);
    expect(timedSyllables(mainTrack(lines[1]))[2].explicit).toBe(true);
  });
});

describe("toggleWordExplicit · background provenance", () => {
  function seedExtractionBgLine() {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "main",
          agentId: "v1",
          words: [{ id: "w49", text: "main", sep: "", begin: 0, end: 1, joinsNext: false }],
          backgroundText: "oh shit",
          backgroundTextSource: "extraction",
          backgroundWords: [
            { id: "w50", text: "oh", sep: " ", begin: 1, end: 1.25, joinsNext: false },
            { id: "w51", text: "shit", sep: "", begin: 1.25, end: 1.5, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
  }

  it("flips backgroundTextSource to manual after a background-word edit", () => {
    seedExtractionBgLine();
    useProjectStore.getState().commit(toggleWordExplicit("L1", "backgroundWords", [1]));
    const line = useProjectStore.getState().lines[0];
    expect(backgroundTrack(line)?.source).toBe("manual");
    expect(timedSyllables(backgroundTrack(line))[1].explicit).toBe(true);
    expect(timedSyllables(backgroundTrack(line))[0].explicit).toBeUndefined();
    expect(backgroundText(line, DEFAULT_SPLIT_CHARACTER)).toBe("oh shit");
  });

  it("leaves backgroundTextSource untouched when editing the main words field", () => {
    seedExtractionBgLine();
    useProjectStore.getState().commit(toggleWordExplicit("L1", "words", [0]));
    const line = useProjectStore.getState().lines[0];
    expect(backgroundTrack(line)?.source).toBe("extraction");
    expect(timedSyllables(mainTrack(line))[0].explicit).toBe(true);
  });

  it("flips linked siblings to manual when a background-word edit propagates", () => {
    const group: LinkGroup = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 };
    useProjectStore.getState().restoreLyrics({ groups: [group] });
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields(
          {
            id: "A",
            text: "main",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 0,
            words: [{ id: "w52", text: "main", sep: "", begin: 0, end: 1, joinsNext: false }],
            backgroundText: "oh shit",
            backgroundTextSource: "extraction",
            backgroundWords: [
              { id: "w53", text: "oh", sep: " ", begin: 1, end: 1.25, joinsNext: false },
              { id: "w54", text: "shit", sep: "", begin: 1.25, end: 1.5, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "B",
            text: "main",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 1,
            templateLineIdx: 0,
            words: [{ id: "w55", text: "main", sep: "", begin: 30, end: 31, joinsNext: false }],
            backgroundText: "oh shit",
            backgroundTextSource: "extraction",
            backgroundWords: [
              { id: "w56", text: "oh", sep: " ", begin: 31, end: 31.25, joinsNext: false },
              { id: "w57", text: "shit", sep: "", begin: 31.25, end: 31.5, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ],
    });
    useProjectStore.getState().commit(toggleWordExplicit("A", "backgroundWords", [1]));
    const lines = useProjectStore.getState().lines;
    expect(backgroundTrack(lines[0])?.source).toBe("manual");
    expect(backgroundTrack(lines[1])?.source).toBe("manual");
    expect(timedSyllables(backgroundTrack(lines[0]))[1].explicit).toBe(true);
    expect(timedSyllables(backgroundTrack(lines[1]))[1].explicit).toBe(true);
    expect(timedSyllables(backgroundTrack(lines[1]))[1].begin).toBeCloseTo(31.25);
  });

  it("undo restores the prior extraction provenance", () => {
    seedExtractionBgLine();
    useProjectStore.getState().commit(toggleWordExplicit("L1", "backgroundWords", [1]));
    expect(backgroundTrack(useProjectStore.getState().lines[0])?.source).toBe("manual");
    useProjectStore.getState().undo();
    expect(backgroundTrack(useProjectStore.getState().lines[0])?.source).toBe("extraction");
  });
});

describe("markWordsExplicit · background provenance", () => {
  it("flips backgroundTextSource to manual after a background-word edit", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "main",
          agentId: "v1",
          words: [{ id: "w58", text: "main", sep: "", begin: 0, end: 1, joinsNext: false }],
          backgroundText: "oh shit",
          backgroundTextSource: "extraction",
          backgroundWords: [
            { id: "w59", text: "oh", sep: " ", begin: 1, end: 1.25, joinsNext: false },
            { id: "w60", text: "shit", sep: "", begin: 1.25, end: 1.5, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore
      .getState()
      .commit(markWordsExplicit([{ lineId: "L1", field: "backgroundWords", wordIndex: 0 }], true));
    const line = useProjectStore.getState().lines[0];
    expect(backgroundTrack(line)?.source).toBe("manual");
    expect(timedSyllables(backgroundTrack(line))[0].explicit).toBe(true);
    expect(backgroundText(line, DEFAULT_SPLIT_CHARACTER)).toBe("oh shit");
  });

  it("leaves backgroundTextSource untouched when marking the main words field", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "main",
          agentId: "v1",
          words: [{ id: "w61", text: "main", sep: "", begin: 0, end: 1, joinsNext: false }],
          backgroundText: "oh shit",
          backgroundTextSource: "extraction",
          backgroundWords: [
            { id: "w62", text: "oh", sep: " ", begin: 1, end: 1.25, joinsNext: false },
            { id: "w63", text: "shit", sep: "", begin: 1.25, end: 1.5, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore.getState().commit(markWordsExplicit([{ lineId: "L1", field: "words", wordIndex: 0 }], true));
    const line = useProjectStore.getState().lines[0];
    expect(backgroundTrack(line)?.source).toBe("extraction");
    expect(timedSyllables(mainTrack(line))[0].explicit).toBe(true);
  });

  it("flips linked siblings to manual when a background-word edit propagates", () => {
    const group: LinkGroup = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 };
    useProjectStore.getState().restoreLyrics({ groups: [group] });
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields(
          {
            id: "A",
            text: "main",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 0,
            words: [{ id: "w64", text: "main", sep: "", begin: 0, end: 1, joinsNext: false }],
            backgroundText: "oh shit",
            backgroundTextSource: "extraction",
            backgroundWords: [
              { id: "w65", text: "oh", sep: " ", begin: 1, end: 1.25, joinsNext: false },
              { id: "w66", text: "shit", sep: "", begin: 1.25, end: 1.5, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "B",
            text: "main",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 1,
            templateLineIdx: 0,
            words: [{ id: "w67", text: "main", sep: "", begin: 30, end: 31, joinsNext: false }],
            backgroundText: "oh shit",
            backgroundTextSource: "extraction",
            backgroundWords: [
              { id: "w68", text: "oh", sep: " ", begin: 31, end: 31.25, joinsNext: false },
              { id: "w69", text: "shit", sep: "", begin: 31.25, end: 31.5, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ],
    });
    useProjectStore
      .getState()
      .commit(markWordsExplicit([{ lineId: "A", field: "backgroundWords", wordIndex: 0 }], true));
    const lines = useProjectStore.getState().lines;
    expect(backgroundTrack(lines[0])?.source).toBe("manual");
    expect(backgroundTrack(lines[1])?.source).toBe("manual");
    expect(timedSyllables(backgroundTrack(lines[0]))[0].explicit).toBe(true);
    expect(timedSyllables(backgroundTrack(lines[1]))[0].explicit).toBe(true);
  });
});

describe("markWordsExplicit · batch action", () => {
  it("applies multiple targets in a single history entry so one undo reverts them all", () => {
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields(
          {
            id: "L1",
            text: "fuck this",
            agentId: "v1",
            words: [
              { id: "w70", text: "fuck", sep: " ", begin: 0, end: 0.5, joinsNext: false },
              { id: "w71", text: "this", sep: "", begin: 0.5, end: 1, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "L2",
            text: "shit happens",
            agentId: "v1",
            words: [
              { id: "w72", text: "shit", sep: " ", begin: 1, end: 1.5, joinsNext: false },
              { id: "w73", text: "happens", sep: "", begin: 1.5, end: 2, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "L3",
            text: "damn cool",
            agentId: "v1",
            words: [
              { id: "w74", text: "damn", sep: " ", begin: 2, end: 2.5, joinsNext: false },
              { id: "w75", text: "cool", sep: "", begin: 2.5, end: 3, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ],
    });

    useProjectStore.getState().commit(
      markWordsExplicit(
        [
          { lineId: "L1", field: "words", wordIndex: 0 },
          { lineId: "L2", field: "words", wordIndex: 0 },
          { lineId: "L3", field: "words", wordIndex: 0 },
        ],
        true,
      ),
    );

    const after = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(after[0]))[0].explicit).toBe(true);
    expect(timedSyllables(mainTrack(after[1]))[0].explicit).toBe(true);
    expect(timedSyllables(mainTrack(after[2]))[0].explicit).toBe(true);

    useProjectStore.getState().undo();
    const undone = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(undone[0]))[0].explicit).toBeUndefined();
    expect(timedSyllables(mainTrack(undone[1]))[0].explicit).toBeUndefined();
    expect(timedSyllables(mainTrack(undone[2]))[0].explicit).toBeUndefined();
  });

  it("propagates to linked siblings for each target", () => {
    const group: LinkGroup = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 };
    useProjectStore.getState().restoreLyrics({ groups: [group] });
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields(
          {
            id: "A",
            text: "I fuck you",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 0,
            words: [
              { id: "w76", text: "I", sep: " ", begin: 0, end: 0.3, joinsNext: false },
              { id: "w77", text: "fuck", sep: " ", begin: 0.3, end: 0.6, joinsNext: false },
              { id: "w78", text: "you", sep: "", begin: 0.6, end: 1, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "B",
            text: "I fuck you",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 1,
            templateLineIdx: 0,
            words: [
              { id: "w79", text: "I", sep: " ", begin: 30, end: 30.4, joinsNext: false },
              { id: "w80", text: "fuck", sep: " ", begin: 30.4, end: 30.7, joinsNext: false },
              { id: "w81", text: "you", sep: "", begin: 30.7, end: 31.2, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ],
    });

    useProjectStore.getState().commit(markWordsExplicit([{ lineId: "A", field: "words", wordIndex: 1 }], true));
    const lines = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(lines[0]))[1].explicit).toBe(true);
    expect(timedSyllables(mainTrack(lines[1]))[1].explicit).toBe(true);
  });

  it("is a no-op when targets is empty", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "fuck",
          agentId: "v1",
          words: [{ id: "w82", text: "fuck", sep: "", begin: 0, end: 1, joinsNext: false }],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    const before = useProjectStore.getState().lines;
    useProjectStore.getState().commit(markWordsExplicit([], true));
    expect(useProjectStore.getState().lines).toBe(before);
  });

  it("can clear flags when value=false", () => {
    seedSingleLine(
      lineFromFields(
        {
          id: "L1",
          text: "fuck this",
          agentId: "v1",
          words: [
            { id: "w83", text: "fuck", sep: " ", begin: 0, end: 0.5, explicit: true, joinsNext: false },
            { id: "w84", text: "this", sep: "", begin: 0.5, end: 1, explicit: true, joinsNext: false },
          ],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    useProjectStore.getState().commit(
      markWordsExplicit(
        [
          { lineId: "L1", field: "words", wordIndex: 0 },
          { lineId: "L1", field: "words", wordIndex: 1 },
        ],
        false,
      ),
    );
    const words = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(words[0].explicit).toBeUndefined();
    expect(words[1].explicit).toBeUndefined();
  });
});
