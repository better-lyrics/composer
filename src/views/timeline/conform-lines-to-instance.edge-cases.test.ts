import type { LineTemplate } from "@braccato/insync/group-template";
import type { LyricLine } from "@braccato/insync/line";
import { lineFromFields } from "@braccato/insync/line-from-fields";
import { backgroundText, lineText } from "@braccato/insync/line-text";
/**
 * @vitest-environment node
 */
import { backgroundTrack, mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { newWordId } from "@braccato/insync/word-id";
import { describe, expect, it } from "vitest";
import { withFields } from "@/test/field-updates";
import { conformLinesToInstance } from "@/views/timeline/conform-lines-to-instance";
import { fillEmptyLinesWithInstance } from "@/views/timeline/fill-empty-lines-with-instance";

// -- Fixtures -----------------------------------------------------------------

const twoLineTemplate: LineTemplate[] = [
  {
    text: "We were dancing in the dark",
    agentId: "v1",
    relativeBegin: 0,
    relativeEnd: 2,
    words: [{ text: "We were dancing in the dark", sep: "", relativeBegin: 0, relativeEnd: 2, joinsNext: false }],
  },
  {
    text: "Till the morning came",
    agentId: "v1",
    relativeBegin: 2.5,
    relativeEnd: 4,
    words: [{ text: "Till the morning came", sep: "", relativeBegin: 2.5, relativeEnd: 4, joinsNext: false }],
  },
];

function looseChorus(): LyricLine[] {
  return [
    lineFromFields(
      {
        id: "loose1",
        text: "we were dancin in the dark",
        agentId: "v1",
        words: [{ id: "w1", text: "we were dancin in the dark", sep: "", begin: 20, end: 22, joinsNext: false }],
      },
      DEFAULT_SPLIT_CHARACTER,
    ),
    lineFromFields(
      {
        id: "loose2",
        text: "till mornin came",
        agentId: "v1",
        words: [{ id: "w2", text: "till mornin came", sep: "", begin: 22.4, end: 24, joinsNext: false }],
      },
      DEFAULT_SPLIT_CHARACTER,
    ),
  ];
}

const looseIds: ReadonlySet<string> = new Set(["loose1", "loose2"]);

// -- Edge cases ---------------------------------------------------------------

describe("conformLinesToInstance · edge cases", () => {
  it("conforms a single line to a single-line template", () => {
    const lines: LyricLine[] = [
      lineFromFields(
        {
          id: "hook",
          text: "oh oh oh",
          agentId: "v1",
          words: [{ id: "w3", text: "oh oh oh", sep: "", begin: 8, end: 9, joinsNext: false }],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    ];
    const result = conformLinesToInstance({
      lines,
      groupId: "g1",
      template: [
        {
          text: "Oh oh oh",
          agentId: "v1",
          relativeBegin: 0,
          relativeEnd: 1.5,
          words: [{ text: "Oh oh oh", sep: "", relativeBegin: 0, relativeEnd: 1.5, joinsNext: false }],
        },
      ],
      selectedLineIds: new Set(["hook"]),
      playheadTime: 0,
    });

    expect(result.ok).toBe(true);
    expect(lineText(result.updatedLines![0], DEFAULT_SPLIT_CHARACTER)).toBe("Oh oh oh");
    expect(timedSyllables(mainTrack(result.updatedLines![0]))[0].begin).toBe(8);
    expect(timedSyllables(mainTrack(result.updatedLines![0]))[0].end).toBe(9.5);
  });

  it("keeps a line-synced template line-synced, with no words array", () => {
    const result = conformLinesToInstance({
      lines: looseChorus(),
      groupId: "g1",
      template: [
        { text: "We were dancing in the dark", agentId: "v1", relativeBegin: 0, relativeEnd: 2 },
        { text: "Till the morning came", agentId: "v1", relativeBegin: 2.5, relativeEnd: 4 },
      ],
      selectedLineIds: looseIds,
      playheadTime: 0,
    });

    expect(result.ok).toBe(true);
    expect(roleWords(result.updatedLines?.[0], "main")).toBeUndefined();
    expect(mainTrack(result.updatedLines![0]).begin).toBe(20);
    expect(mainTrack(result.updatedLines![0]).end).toBe(22);
    expect(mainTrack(result.updatedLines![1]).begin).toBe(22.5);
    expect(mainTrack(result.updatedLines![1]).end).toBe(24);
  });

  it("carries background vocals from the template onto the conformed lines", () => {
    const bgTemplate: LineTemplate[] = [
      {
        text: "We were dancing in the dark",
        agentId: "v1",
        relativeBegin: 0,
        relativeEnd: 2,
        words: [{ text: "We were dancing in the dark", sep: "", relativeBegin: 0, relativeEnd: 2, joinsNext: false }],
        backgroundText: "in the dark",
        backgroundWords: [
          { text: "in", sep: " ", relativeBegin: 1.2, relativeEnd: 1.5, joinsNext: false },
          { text: "the dark", sep: "", relativeBegin: 1.5, relativeEnd: 2, joinsNext: false },
        ],
        backgroundTextSource: "extraction",
      },
      {
        text: "Till the morning came",
        agentId: "v1",
        relativeBegin: 2.5,
        relativeEnd: 4,
        words: [{ text: "Till the morning came", sep: "", relativeBegin: 2.5, relativeEnd: 4, joinsNext: false }],
      },
    ];
    const result = conformLinesToInstance({
      lines: looseChorus(),
      groupId: "g1",
      template: bgTemplate,
      selectedLineIds: looseIds,
      playheadTime: 0,
    });

    expect(result.ok).toBe(true);
    const first = result.updatedLines?.[0];
    expect(backgroundText(first!, DEFAULT_SPLIT_CHARACTER)).toBe("in the dark");
    expect(timedSyllables(backgroundTrack(first!)).map((w) => w.text + w.sep)).toEqual(["in ", "the dark"]);
    expect(timedSyllables(backgroundTrack(first!))[0].begin).toBe(21.2);
    expect(timedSyllables(backgroundTrack(first!))[1].end).toBe(22);
    expect(backgroundTrack(first!)?.source).toBe("extraction");
    expect(backgroundText(result.updatedLines?.[1], DEFAULT_SPLIT_CHARACTER)).toBeUndefined();
    expect(roleWords(result.updatedLines?.[1], "bg")).toBeUndefined();
  });

  it("clears background vocals the selection had but the template does not", () => {
    const lines: LyricLine[] = looseChorus().map((line, idx) =>
      idx === 0
        ? withFields(line, {
            backgroundText: "ooh",
            backgroundWords: [{ id: newWordId(), text: "ooh", sep: "", begin: 21, end: 21.5, joinsNext: false }],
            backgroundTextSource: "manual",
          })
        : line,
    );
    const result = conformLinesToInstance({
      lines,
      groupId: "g1",
      template: twoLineTemplate,
      selectedLineIds: looseIds,
      playheadTime: 0,
    });

    expect(backgroundText(result.updatedLines?.[0], DEFAULT_SPLIT_CHARACTER)).toBeUndefined();
    expect(roleWords(result.updatedLines?.[0], "bg")).toBeUndefined();
    expect(backgroundTrack(result.updatedLines![0])?.source).toBeUndefined();
  });

  it("uses background timing when it starts before the main words", () => {
    const lines: LyricLine[] = looseChorus().map((line, idx) =>
      idx === 0
        ? withFields(line, {
            backgroundText: "ooh",
            backgroundWords: [{ id: newWordId(), text: "ooh", sep: "", begin: 18, end: 19, joinsNext: false }],
          })
        : line,
    );
    const result = conformLinesToInstance({
      lines,
      groupId: "g1",
      template: twoLineTemplate,
      selectedLineIds: looseIds,
      playheadTime: 0,
    });

    expect(timedSyllables(mainTrack(result.updatedLines![0]))[0].begin).toBe(18);
  });

  it("conforms a selection at the very start of the project", () => {
    const lines: LyricLine[] = [
      ...looseChorus(),
      lineFromFields(
        {
          id: "outro",
          text: "Goodnight",
          agentId: "v1",
          words: [{ id: "w4", text: "Goodnight", sep: "", begin: 30, end: 32, joinsNext: false }],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    ];
    const result = conformLinesToInstance({
      lines,
      groupId: "g1",
      template: twoLineTemplate,
      selectedLineIds: looseIds,
      playheadTime: 0,
    });

    expect(result.ok).toBe(true);
    expect(result.updatedLines?.[0].templateLineIdx).toBe(0);
    expect(result.updatedLines?.[2].groupId).toBeUndefined();
  });

  it("conforms a selection at the very end of the project", () => {
    const lines: LyricLine[] = [
      lineFromFields(
        {
          id: "verse",
          text: "I remember",
          agentId: "v1",
          words: [{ id: "w5", text: "I remember", sep: "", begin: 0, end: 4, joinsNext: false }],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
      ...looseChorus(),
    ];
    const result = conformLinesToInstance({
      lines,
      groupId: "g1",
      template: twoLineTemplate,
      selectedLineIds: looseIds,
      playheadTime: 0,
    });

    expect(result.ok).toBe(true);
    expect(result.updatedLines?.[2].templateLineIdx).toBe(1);
    expect(result.updatedLines?.[0].groupId).toBeUndefined();
  });
});

// -- Invariants ---------------------------------------------------------------

describe("conformLinesToInstance · invariants", () => {
  it("does not modify the input lines array", () => {
    const lines = looseChorus();
    const snapshot = structuredClone(lines);
    conformLinesToInstance({
      lines,
      groupId: "g1",
      template: twoLineTemplate,
      selectedLineIds: looseIds,
      playheadTime: 0,
    });

    expect(lines).toEqual(snapshot);
  });

  it("keeps every line outside the selection referentially identical", () => {
    const lines: LyricLine[] = [
      lineFromFields(
        {
          id: "verse",
          text: "I remember",
          agentId: "v1",
          words: [{ id: "w6", text: "I remember", sep: "", begin: 0, end: 4, joinsNext: false }],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
      ...looseChorus(),
      lineFromFields(
        {
          id: "outro",
          text: "Goodnight",
          agentId: "v1",
          words: [{ id: "w7", text: "Goodnight", sep: "", begin: 30, end: 32, joinsNext: false }],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    ];
    const result = conformLinesToInstance({
      lines,
      groupId: "g1",
      template: twoLineTemplate,
      selectedLineIds: looseIds,
      playheadTime: 0,
    });

    expect(result.updatedLines?.[0]).toBe(lines[0]);
    expect(result.updatedLines?.[3]).toBe(lines[3]);
    expect(result.updatedLines?.[1]).not.toBe(lines[1]);
  });

  it("matches fillEmptyLinesWithInstance when the targets happen to be empty", () => {
    const lines: LyricLine[] = [
      lineFromFields(
        {
          id: "verse",
          text: "I remember",
          agentId: "v1",
          words: [{ id: "w8", text: "I remember", sep: "", begin: 0, end: 4, joinsNext: false }],
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
      lineFromFields({ id: "loose1", text: "", agentId: "v1" }, DEFAULT_SPLIT_CHARACTER),
      lineFromFields({ id: "loose2", text: "", agentId: "v1" }, DEFAULT_SPLIT_CHARACTER),
    ];
    const conformed = conformLinesToInstance({
      lines,
      groupId: "g1",
      template: twoLineTemplate,
      selectedLineIds: looseIds,
      playheadTime: 12,
    });
    const filled = fillEmptyLinesWithInstance({
      lines,
      groupId: "g1",
      template: twoLineTemplate,
      startIndex: 1,
      instanceStart: 12,
    });

    expect(conformed.ok).toBe(true);
    expect(filled.ok).toBe(true);
    expect(conformed.updatedLines).toEqual(filled.updatedLines);
    expect(conformed.instanceIdx).toBe(filled.instanceIdx);
  });
});
