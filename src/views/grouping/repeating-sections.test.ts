/**
 * @vitest-environment node
 */

import type { LyricLine } from "@braccato/insync/line";
import { fieldsOfLine, type LineFields, lineFromFields } from "@braccato/insync/line-from-fields";
import { roleWords } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { newWordId } from "@braccato/insync/word-id";
import { describe, expect, it } from "vitest";
import { groupingSuggestions } from "@/views/grouping/grouping-suggestions";
import { findRepeatingStandaloneSections } from "@/views/grouping/repeating-sections";

function line(id: string, text: string, opts: Partial<LineFields> = {}): LyricLine {
  return lineFromFields({ id, text, agentId: "v1", ...opts }, DEFAULT_SPLIT_CHARACTER);
}

function detect(lines: LyricLine[], splitChar = "|") {
  return findRepeatingStandaloneSections(lines, splitChar);
}

function spans(lines: LyricLine[], splitChar = "|") {
  return detect(lines, splitChar).map((section) => ({ starts: section.starts, length: section.length }));
}

function block(prefix: string, texts: readonly string[]): LyricLine[] {
  return texts.map((text, i) => line(`${prefix}${i}`, text));
}

const CHORUS = ["chorus a", "chorus b", "chorus c"];

describe("findRepeatingStandaloneSections", () => {
  it("returns nothing when no repeats exist", () => {
    const lines = [line("1", "a"), line("2", "b"), line("3", "c")];
    expect(detect(lines)).toEqual([]);
  });

  it("detects two contiguous chorus runs", () => {
    const lines = [line("v1", "verse"), ...block("c1-", CHORUS), line("v2", "verse 2"), ...block("c2-", CHORUS)];
    const result = detect(lines);
    expect(result).toHaveLength(1);
    expect(result[0].starts).toEqual([1, 5]);
    expect(result[0].length).toBe(3);
    expect(result[0].previewLines).toEqual(CHORUS);
    expect(result[0].fingerprint).toBeTruthy();
  });

  describe("two-line repeats", () => {
    it("suggests two lines that repeat apart from each other", () => {
      const texts = ["hey", "ho", "verse", "hey", "ho"];
      expect(spans(texts.map((t, i) => line(`${i}`, t)))).toEqual([{ starts: [0, 3], length: 2 }]);
    });

    it("ignores two lines that repeat back to back", () => {
      const texts = ["hey", "ho", "hey", "ho", "verse", "hey", "ho"];
      expect(detect(texts.map((t, i) => line(`${i}`, t)))).toEqual([]);
    });

    it("regression: ignores two lines that start inside a back-to-back loop", () => {
      const texts = ["A", "B", "A", "B", "x", "B", "A"];
      expect(detect(texts.map((t, i) => line(`${i}`, t)))).toEqual([]);
    });

    it("regression: does not count blank separators as a chant loop", () => {
      const texts = ["B", "A", "", "A", "", "verse", "B", "A"];
      expect(spans(texts.map((t, i) => line(`${i}`, t)))).toEqual([{ starts: [0, 6], length: 2 }]);
    });

    it("never takes lines a longer repeat needs", () => {
      const texts = ["a", "b", "c", "d", "verse", "a", "b", "bridge", "b", "c", "d"];
      expect(spans(texts.map((t, i) => line(`${i}`, t)))).toEqual([{ starts: [1, 8], length: 3 }]);
    });

    it("lists two-line repeats in line order with the longer ones", () => {
      const texts = ["x", "y", ...CHORUS, "verse", "x", "y", "bridge", ...CHORUS];
      expect(spans(texts.map((t, i) => line(`${i}`, t)))).toEqual([
        { starts: [0, 6], length: 2 },
        { starts: [2, 9], length: 3 },
      ]);
    });
  });

  it("reuses the suggestions when an edit changes only timing", () => {
    const lines = [
      line("w", "chorus a", { words: [{ id: "w1", text: "chorus a", sep: "", begin: 1, end: 2, joinsNext: false }] }),
      ...block("1-", CHORUS.slice(1)),
      line("v", "verse"),
      ...block("2-", CHORUS),
    ];
    const before = groupingSuggestions(lines, "|");
    const retimed = lines.map((l, i) =>
      lineFromFields(
        {
          ...fieldsOfLine(l, DEFAULT_SPLIT_CHARACTER),
          begin: i + 10,
          end: i + 11,
          words: roleWords(l, "main")?.map((w) => ({ ...w, begin: w.begin + 5, end: w.end + 5 })),
        },
        DEFAULT_SPLIT_CHARACTER,
      ),
    );
    expect(groupingSuggestions(retimed, "|")).toBe(before);
    expect(groupingSuggestions(retimed.with(3, line("v", "verse two")), "|")).not.toBe(before);
  });

  it("fingerprint is stable when surrounding lines change but block content doesn't", () => {
    const baseChorus = block("c1-", CHORUS);
    const a = [line("v1", "verse"), ...baseChorus, line("v2", "verse 2"), ...block("c2-", CHORUS)];
    const b = [
      line("intro1", "intro 1"),
      line("intro2", "intro 2"),
      line("intro3", "intro 3"),
      ...baseChorus,
      line("v1", "verse"),
      ...block("c2-", CHORUS),
    ];
    const fpA = detect(a)[0].fingerprint;
    const fpB = detect(b)[0].fingerprint;
    expect(fpA).toBe(fpB);
  });

  it("fingerprint changes when block text changes", () => {
    const changed = ["different", "chorus b", "chorus c"];
    const fpA = detect([...block("1-", CHORUS), ...block("2-", CHORUS)])[0].fingerprint;
    const fpB = detect([...block("1-", changed), ...block("2-", changed)])[0].fingerprint;
    expect(fpA).not.toBe(fpB);
  });

  describe("regressions", () => {
    const words = (text: string, begin: number) =>
      text.split(" ").map((part, index, parts) => ({
        id: newWordId(),
        text: part,
        sep: index < parts.length - 1 ? " " : "",
        joinsNext: false,
        begin: begin + index,
        end: begin + index + 0.5,
      }));

    it("regression: suggests a word-synced run and an untimed run of the same lyrics", () => {
      const lines = [
        line("1", "go now", { words: words("go now", 10) }),
        line("2", "stay here", { words: words("stay here", 12) }),
        line("3", "come home", { words: words("come home", 14) }),
        line("4", "go now"),
        line("5", "stay here"),
        line("6", "come home"),
      ];
      expect(detect(lines).map((section) => section.starts)).toEqual([[0, 3]]);
    });

    it("regression: suggests a word-synced run and a partly word-synced run of the same lyrics", () => {
      const lines = [
        line("1", "go now", { words: words("go now", 10) }),
        line("2", "stay here", { words: words("stay here", 12) }),
        line("3", "come home", { words: words("come home", 14) }),
        line("4", "go now", { words: words("go now", 40).slice(0, 1) }),
        line("5", "stay here"),
        line("6", "come home"),
      ];
      expect(detect(lines).map((section) => section.starts)).toEqual([[0, 3]]);
    });

    it("regression: still skips a grouped copy when choosing the best repeat", () => {
      const lines = [
        ...block("1-", ["a", "b", "c"]),
        line("4", "a"),
        line("5", "b"),
        line("6", "c", { groupId: "g1", instanceIdx: 0, templateLineIdx: 0 }),
        ...block("7-", ["a", "b", "c"]),
      ];
      const result = detect(lines);
      expect(result.map((r) => ({ starts: r.starts, length: r.length }))).toEqual([{ starts: [0, 6], length: 3 }]);
    });
  });

  it("detects 4 contiguous chorus runs of length 4", () => {
    const chorus = ["chorus a", "chorus b", "chorus c", "chorus d"];
    const lines: LyricLine[] = [];
    let id = 0;
    for (let rep = 0; rep < 4; rep++) {
      for (const t of chorus) lines.push(line(`${id++}`, t));
      lines.push(line(`${id++}`, `verse-${rep}`));
    }
    const result = detect(lines);
    expect(result).toHaveLength(1);
    expect(result[0].starts).toHaveLength(4);
    expect(result[0].length).toBe(4);
  });

  it("prefers larger blocks: detects an 8-line block over a 3-line slice of it", () => {
    const big = Array.from({ length: 8 }, (_, i) => `line ${i}`);
    const lines: LyricLine[] = [];
    let id = 0;
    for (const t of big) lines.push(line(`${id++}`, t));
    for (const t of big) lines.push(line(`${id++}`, t));
    const result = detect(lines);
    expect(result).toHaveLength(1);
    expect(result[0].length).toBe(8);
    expect(result[0].starts).toEqual([0, 8]);
  });

  it("ignores lines that already belong to a group", () => {
    const lines = [0, 1].flatMap((instanceIdx) =>
      CHORUS.map((text, templateLineIdx) =>
        line(`${instanceIdx}-${templateLineIdx}`, text, { groupId: "g1", instanceIdx, templateLineIdx }),
      ),
    );
    expect(detect(lines)).toEqual([]);
  });

  it("rejects blocks that include any grouped line", () => {
    const lines = [
      line("1", "a"),
      line("2", "b", { groupId: "g1", instanceIdx: 0, templateLineIdx: 0 }),
      line("3", "c"),
      ...block("4-", ["a", "b", "c"]),
    ];
    expect(detect(lines)).toEqual([]);
  });

  describe("syllable splits", () => {
    it("matches repeats that differ only in syllable splits", () => {
      const lines = [
        ...block("1-", ["Although my heart is fal|ling too", "I'm in love", "with your bo|dy"]),
        line("v", "verse"),
        ...block("2-", ["Although my heart is falling too", "I'm in love", "with your body"]),
      ];
      const sections = detect(lines);
      expect(sections.map((section) => section.starts)).toEqual([[0, 4]]);
      expect(sections[0].evenedSplitLines).toBe(2);
    });

    it("rejects pseudo-repeats whose word splits differ", () => {
      const lines: LyricLine[] = [
        lineFromFields(
          {
            id: "1",
            text: "I love",
            agentId: "v1",
            words: [
              { id: "w2", text: "I", sep: "", begin: 0, end: 1, joinsNext: true },
              { id: "w3", text: " love", sep: "", begin: 1, end: 2, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields({ id: "2", text: "you", agentId: "v1" }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields({ id: "3", text: "so", agentId: "v1" }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields(
          {
            id: "4",
            text: "I love",
            agentId: "v1",
            words: [{ id: "w4", text: "I love", sep: "", begin: 10, end: 11, joinsNext: false }],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields({ id: "5", text: "you", agentId: "v1" }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields({ id: "6", text: "so", agentId: "v1" }, DEFAULT_SPLIT_CHARACTER),
      ];
      expect(spans(lines)).toEqual([{ starts: [1, 4], length: 2 }]);
    });

    it("does not match repeats that differ in punctuation, spacing or case", () => {
      for (const variant of ["Falling too", "falling too,", "falling too ", "falling  too"]) {
        const lines = [...block("1-", ["falling too", "x", "y"]), ...block("2-", [variant, "x", "y"])];
        expect(spans(lines), variant).toEqual([{ starts: [1, 4], length: 2 }]);
      }
    });

    it("regression: splits on the split character it is given", () => {
      const lines = [
        ...block("1-", ["he/llo you", "me too", "ok then"]),
        ...block("2-", ["hello you", "me too", "ok then"]),
      ];
      expect(detect(lines, "/").map((section) => section.starts)).toEqual([[0, 3]]);
      expect(spans(lines, "|")).toEqual([{ starts: [1, 4], length: 2 }]);
    });

    it("does not suggest a section whose partly synced copy cannot take the finest split", () => {
      const partial = line("1-0", "fal|ling too", {
        words: [{ id: "w5", text: "fal", sep: "", begin: 10, end: 10.3, joinsNext: false }],
      });
      const lines = [partial, line("1-1", "x"), line("1-2", "y"), ...block("2-", ["fa|lli|ng too", "x", "y"])];
      expect(spans(lines)).toEqual([{ starts: [1, 4], length: 2 }]);
    });

    it("regression: still suggests the lines of a block that can share one split", () => {
      const lines = [...block("1-", ["a", "b", "c", "fa|lling"]), ...block("2-", ["a", "b", "c", "fal|ling"])];
      expect(detect(lines).map((section) => [section.starts, section.length])).toEqual([[[0, 4], 3]]);
    });

    it("regression: leaves out a copy whose splits cross so the other copies still group", () => {
      const lines = [
        ...block("1-", ["fa|lling", "b", "c"]),
        line("v1", "verse one"),
        ...block("2-", ["fa|lling", "b", "c"]),
        line("v2", "verse two"),
        ...block("3-", ["fal|ling", "b", "c"]),
      ];
      expect(detect(lines).map((section) => [section.starts, section.length])).toEqual([[[0, 4], 3]]);
    });

    it("does not match background vocals that differ beyond syllable splits", () => {
      const lines = [
        ...block("1-", ["a", "b", "c"]),
        line("4", "a", { backgroundText: "ooh" }),
        line("5", "b"),
        line("6", "c"),
      ];
      expect(spans(lines)).toEqual([{ starts: [1, 4], length: 2 }]);
    });
  });

  it("yields multiple distinct sections when both repeat", () => {
    const verse = ["verse a", "verse b", "verse c"];
    const lines = [
      ...block("1-", CHORUS),
      ...block("2-", CHORUS),
      line("bridge", "verse-bridge"),
      ...block("3-", verse),
      ...block("4-", verse),
    ];
    const result = detect(lines);
    expect(result).toHaveLength(2);
    expect(result[0].starts).toEqual([0, 3]);
    expect(result[1].starts).toEqual([7, 10]);
  });

  it("never lets a block contain a blank line", () => {
    const texts = ["a", "", "b", "x", "a", "", "b", "y"];
    expect(detect(texts.map((t, i) => line(`${i}`, t)))).toEqual([]);
  });

  it("prefers three short repeats over two long ones that cover fewer lines", () => {
    const texts = ["a", "b", "c", "x", "a", "b", "c", "x", "a", "b", "c"];
    const result = detect(texts.map((t, i) => line(`${i}`, t)));
    expect(result.map((r) => ({ starts: r.starts, length: r.length }))).toEqual([{ starts: [0, 4, 8], length: 3 }]);
  });

  it("suggests the three choruses without the blank separators", () => {
    const texts = [
      "Verse one a",
      "Verse one b",
      "",
      "Chorus a",
      "Chorus b",
      "Chorus c",
      "",
      "Verse two a",
      "Verse two b",
      "",
      "Chorus a",
      "Chorus b",
      "Chorus c",
      "",
      "Bridge",
      "",
      "Chorus a",
      "Chorus b",
      "Chorus c",
    ];
    const lines: LyricLine[] = texts.map((text, i) =>
      lineFromFields({ id: `l${i}`, text, agentId: "v1" }, DEFAULT_SPLIT_CHARACTER),
    );
    const sections = detect(lines);
    expect(sections.map((s) => ({ starts: s.starts, length: s.length, first: s.previewLines[0] }))).toEqual([
      { starts: [3, 10, 16], length: 3, first: "Chorus a" },
    ]);
  });
});
