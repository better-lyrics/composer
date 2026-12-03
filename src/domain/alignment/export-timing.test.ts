import type { LyricLine } from "@braccato/insync/line";
import { mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { withRoleWords } from "@braccato/insync/line-track-writes";
import { normalizeLoadedMetadata } from "@braccato/insync/project-normalize-metadata";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { generateTTML } from "@braccato/insync/ttml/write";
import { describe, expect, it } from "vitest";
import { readExportTiming, withExportTiming } from "@/domain/alignment/export-timing";
import { createLine } from "@/test/factories";

// -- Fixtures -----------------------------------------------------------------

const ALIGNED = createLine({
  id: "a",
  text: "Lanterns drift across the harbor",
  words: [
    { text: "Lanterns", sep: " ", begin: 12.34, end: 12.611 },
    { text: "drift", sep: " ", begin: 12.611, end: 12.902 },
    { text: "across", sep: " ", begin: 12.902, end: 13.153 },
    { text: "the", sep: " ", begin: 13.154, end: 13.48 },
    { text: "harbor", begin: 13.48, end: 14.2 },
    { text: "oh", begin: 14.2, end: 14.204 },
  ],
});

const HAND = createLine({
  id: "h",
  text: "Salt on the evening wind",
  words: [
    { text: "Salt", sep: " ", begin: 15.012, end: 15.4 },
    { text: "on", sep: " ", begin: 15.4, end: 15.61 },
    { text: "the", sep: " ", begin: 15.61, end: 15.8 },
    { text: "evening", sep: " ", begin: 15.8, end: 16.33 },
    { text: "wind", begin: 16.33, end: 17.1 },
  ],
});

const MS = 0.001 + 1e-9;

// Vendor data on every word span and one untimed vendor span at the end of the line.
function withVendorData(line: LyricLine): LyricLine {
  const words = timedSyllables(mainTrack(line)).map((word) => ({
    ...word,
    passthrough: { attrs: [["x-vendor:cue", "1"]] as const },
  }));
  const note = { name: "span", attrs: [["x-vendor:note", ""]] as const, children: [] };
  return { ...withRoleWords(line, "main", words), passthrough: { elements: [note] } };
}

function ttmlOf(lines: LyricLine[]): string {
  return generateTTML({
    metadata: normalizeLoadedMetadata(null),
    agents: [],
    lines,
    splitChar: DEFAULT_SPLIT_CHARACTER,
  });
}

// -- Tests --------------------------------------------------------------------

describe("withExportTiming", () => {
  it("marks only the given lines and keeps every word within 3 ms, ordered and never overlapping", () => {
    const [settled, hand] = withExportTiming([ALIGNED, HAND], new Set(["a"]));
    expect(hand).toBe(HAND);
    const before = timedSyllables(mainTrack(ALIGNED));
    const after = timedSyllables(mainTrack(settled));
    after.forEach((word, i) => {
      expect(Math.abs(word.begin - before[i].begin)).toBeLessThanOrEqual(3 * MS);
      expect(Math.abs(word.end - before[i].end)).toBeLessThanOrEqual(3 * MS);
      expect(word.begin).toBeLessThan(word.end);
      if (i === 0) return;
      if (before[i].begin === before[i - 1].end) expect(word.begin).toBe(after[i - 1].end);
      else expect(word.begin).toBeGreaterThanOrEqual(after[i - 1].end);
    });
    expect(readExportTiming(ttmlOf([settled, HAND]))).toEqual({ markedLines: 1, checkedLines: 2 });
  });

  it("never moves a line start, so lines that touch the line before still touch it", () => {
    const next = createLine({
      id: "b",
      text: "Home before the tide",
      words: [
        { text: "Home", sep: " ", begin: 14.204, end: 14.6 },
        { text: "before", sep: " ", begin: 14.6, end: 14.95 },
        { text: "the", sep: " ", begin: 14.95, end: 15.2 },
        { text: "tide", begin: 15.2, end: 15.9 },
      ],
    });
    const settled = withExportTiming([ALIGNED, next], new Set(["a", "b"]));
    expect(settled.map((line) => roleWords(line, "main")?.[0].begin)).toEqual([12.34, 14.204]);
    expect(readExportTiming(ttmlOf(settled)).markedLines).toBe(2);
  });

  it("reads the same marks when spans carry kept attributes and lines end in untimed kept spans", () => {
    const untouched = new Set(["a", "h"]);
    const plain = ttmlOf(withExportTiming([ALIGNED, HAND], untouched));
    const kept = ttmlOf(withExportTiming([withVendorData(ALIGNED), withVendorData(HAND)], untouched));

    expect(kept).toContain('x-vendor:cue="1"');
    expect(kept).toContain('x-vendor:note=""');
    expect(readExportTiming(kept)).toEqual(readExportTiming(plain));
  });
});
