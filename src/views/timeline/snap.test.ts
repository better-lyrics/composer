/**
 * @vitest-environment node
 */

import type { LyricLine } from "@braccato/insync/line";
import { withSeededBackground } from "@braccato/insync/line-background";
import { lineFromFields } from "@braccato/insync/line-from-fields";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { describe, expect, it } from "vitest";
import { detectedGrid } from "@/domain/tempo/beat-grid";
import { gridPoints } from "@/domain/tempo/grid-points";
import {
  activeSnapAnchors,
  beatAnchors,
  collectSnapAnchors,
  findSnapShift,
  type SnapAnchor,
  selfKey,
} from "@/views/timeline/snap";

const ALL_SOURCES = {
  timelineSnap: true,
  vocalOnsetSnap: true,
  beatSnap: true,
  snapWordsAndLines: true,
  snapMarkers: true,
  snapToPlayhead: true,
};

// -- Fixtures ------------------------------------------------------------------

function wordTimedLine(): LyricLine {
  return lineFromFields(
    {
      id: "l1",
      text: "I love you",
      agentId: "v1",
      words: [
        { id: "w1", text: "I", sep: " ", begin: 0, end: 0.3, joinsNext: false },
        { id: "w2", text: "love", sep: " ", begin: 0.3, end: 0.6, joinsNext: false },
        { id: "w3", text: "you", sep: "", begin: 0.6, end: 1, joinsNext: false },
      ],
      backgroundText: "oh yeah",
      backgroundWords: [
        { id: "w4", text: "oh", sep: " ", begin: 0.4, end: 0.55, joinsNext: false },
        { id: "w5", text: "yeah", sep: "", begin: 0.55, end: 0.8, joinsNext: false },
      ],
    },
    DEFAULT_SPLIT_CHARACTER,
  );
}

function lineSyncedLine(): LyricLine {
  return lineFromFields(
    {
      id: "l2",
      text: "another line",
      agentId: "v1",
      begin: 2,
      end: 3,
    },
    DEFAULT_SPLIT_CHARACTER,
  );
}

// -- collectSnapAnchors --------------------------------------------------------

describe("collectSnapAnchors", () => {
  it("regression: snaps to the edges of a line-synced background", () => {
    const line = withSeededBackground(
      lineFromFields(
        { id: "s", text: "a", agentId: "v1", begin: 2, end: 6, backgroundText: "ooh" },
        DEFAULT_SPLIT_CHARACTER,
      ),
      DEFAULT_SPLIT_CHARACTER,
    );
    const background = collectSnapAnchors([line], new Set(), null).filter((anchor) => anchor.track === "bg");
    expect(background.map((anchor) => anchor.t)).toEqual([4, 6]);
  });

  it("includes begin and end for every word in a word-timed line", () => {
    const anchors = collectSnapAnchors([wordTimedLine()], new Set(), null);
    const wordAnchors = anchors.filter((a) => a.kind === "word-begin" || a.kind === "word-end");
    const times = wordAnchors.map((a) => a.t).sort((a, b) => a - b);
    expect(times).toContain(0);
    expect(times).toContain(0.3);
    expect(times).toContain(0.6);
    expect(times).toContain(1);
  });

  it("includes background word edges", () => {
    const anchors = collectSnapAnchors([wordTimedLine()], new Set(), null);
    const bgAnchors = anchors.filter((a) => a.track === "bg");
    expect(bgAnchors.length).toBe(4);
    const times = bgAnchors.map((a) => a.t).sort((a, b) => a - b);
    expect(times).toEqual([0.4, 0.55, 0.55, 0.8]);
  });

  it("does not emit line-begin or line-end anchors for word-timed lines", () => {
    const anchors = collectSnapAnchors([wordTimedLine()], new Set(), null);
    const lineBegins = anchors.filter((a) => a.kind === "line-begin");
    const lineEnds = anchors.filter((a) => a.kind === "line-end");
    expect(lineBegins.length).toBe(0);
    expect(lineEnds.length).toBe(0);
  });

  it("uses line.begin / line.end for line-synced lines without a words array", () => {
    const anchors = collectSnapAnchors([lineSyncedLine()], new Set(), null);
    const lineBegin = anchors.find((a) => a.kind === "line-begin");
    const lineEnd = anchors.find((a) => a.kind === "line-end");
    expect(lineBegin?.t).toBe(2);
    expect(lineEnd?.t).toBe(3);
    expect(anchors.filter((a) => a.kind === "word-begin" || a.kind === "word-end")).toEqual([]);
  });

  it("excludes a line-synced line's own edges when its block is a self word", () => {
    const anchors = collectSnapAnchors([lineSyncedLine()], new Set([selfKey("l2", 0, "word")]), null);
    expect(anchors.filter((a) => a.lineId === "l2")).toEqual([]);
  });

  it("excludes self words by composite selfKey(lineId, wordIndex, track)", () => {
    const selfIds = new Set([selfKey("l1", 1, "word")]);
    const anchors = collectSnapAnchors([wordTimedLine()], selfIds, null);
    const selfWordTimes = anchors.flatMap((a) =>
      a.lineId === "l1" && a.wordIndex === 1 && a.track === "word" ? [a.t] : [],
    );
    expect(selfWordTimes).toEqual([]);
    const otherWordTimes = anchors
      .flatMap((a) => (a.lineId === "l1" && a.wordIndex === 2 && a.track === "word" ? [a.t] : []))
      .toSorted((a, b) => a - b);
    expect(otherWordTimes).toEqual([0.6, 1]);
  });

  it("excludes self background words independently from main-track words at the same index", () => {
    const selfIds = new Set([selfKey("l1", 0, "bg")]);
    const anchors = collectSnapAnchors([wordTimedLine()], selfIds, null);
    const selfBgTimes = anchors.flatMap((a) =>
      a.lineId === "l1" && a.wordIndex === 0 && a.track === "bg" ? [a.t] : [],
    );
    expect(selfBgTimes).toEqual([]);
    const mainWordZero = anchors
      .flatMap((a) => (a.lineId === "l1" && a.wordIndex === 0 && a.track === "word" ? [a.t] : []))
      .toSorted((a, b) => a - b);
    expect(mainWordZero).toEqual([0, 0.3]);
  });

  it("includes playhead when a time is provided", () => {
    const anchors = collectSnapAnchors([wordTimedLine()], new Set(), 0.42);
    const playhead = anchors.find((a) => a.kind === "playhead");
    expect(playhead?.t).toBe(0.42);
  });

  it("includes vocal onset snap points when provided", () => {
    const anchors = collectSnapAnchors([wordTimedLine()], new Set(), null, [0.12, 0.72]);
    const onsets = anchors.filter((a) => a.kind === "vocal-onset");
    expect(onsets.map((a) => a.t)).toEqual([0.12, 0.72]);
    expect(onsets.every((a) => a.label === "vocal onset")).toBe(true);
  });

  it("can keep vocal onset snap points without word anchors", () => {
    const anchors = activeSnapAnchors(collectSnapAnchors([wordTimedLine()], new Set(), null, [0.12, 0.72]), {
      ...ALL_SOURCES,
      snapWordsAndLines: false,
    });
    expect(anchors.map((a) => a.kind)).toEqual(["vocal-onset", "vocal-onset"]);
    expect(anchors.map((a) => a.t)).toEqual([0.12, 0.72]);
  });

  it("emits one custom anchor per finite, non-negative custom time", () => {
    const anchors = collectSnapAnchors([wordTimedLine()], new Set(), null, [], [0.25, 0.85]);
    const customs = anchors.filter((a) => a.kind === "custom");
    expect(customs.map((a) => a.t)).toEqual([0.25, 0.85]);
    expect(customs.every((a) => a.label === "custom")).toBe(true);
  });

  it("filters out non-finite and negative custom times", () => {
    const anchors = collectSnapAnchors(
      [wordTimedLine()],
      new Set(),
      null,
      [],
      [-1, 0, Number.NaN, Number.POSITIVE_INFINITY, 0.5],
    );
    const customTimes = anchors.filter((a) => a.kind === "custom").map((a) => a.t);
    expect(customTimes).toEqual([0, 0.5]);
  });

  it("emits no custom anchors for an empty custom-times array", () => {
    const anchors = collectSnapAnchors([wordTimedLine()], new Set(), null, [0.1], []);
    expect(anchors.some((a) => a.kind === "custom")).toBe(false);
  });

  it("coexists with vocal-onset anchors when both arrays are provided", () => {
    const anchors = collectSnapAnchors([wordTimedLine()], new Set(), null, [0.12], [0.9]);
    const onsets = anchors.filter((a) => a.kind === "vocal-onset");
    const customs = anchors.filter((a) => a.kind === "custom");
    expect(onsets.map((a) => a.t)).toEqual([0.12]);
    expect(customs.map((a) => a.t)).toEqual([0.9]);
  });

  it("can keep custom snap points without word anchors", () => {
    const anchors = activeSnapAnchors(collectSnapAnchors([wordTimedLine()], new Set(), null, [], [0.3, 0.7]), {
      ...ALL_SOURCES,
      snapWordsAndLines: false,
    });
    expect(anchors.map((a) => a.kind)).toEqual(["custom", "custom"]);
    expect(anchors.map((a) => a.t)).toEqual([0.3, 0.7]);
  });

  it("backward-compat: calling without the custom-times arg is unchanged", () => {
    const lines = [wordTimedLine(), lineSyncedLine()];
    const onsets = [0.12, 0.72];
    const withoutArg = collectSnapAnchors(lines, new Set(), 1.5, onsets);
    const withEmptyArg = collectSnapAnchors(lines, new Set(), 1.5, onsets, []);
    expect(withoutArg).toEqual(withEmptyArg);
    expect(withoutArg.some((a) => a.kind === "custom")).toBe(false);
  });

  it("omits playhead when playheadTime is null", () => {
    const anchors = collectSnapAnchors([wordTimedLine()], new Set(), null);
    expect(anchors.some((a) => a.kind === "playhead")).toBe(false);
  });

  it("returns anchors sorted by t", () => {
    const anchors = collectSnapAnchors([wordTimedLine(), lineSyncedLine()], new Set(), 1.5);
    const times = anchors.map((a) => a.t);
    const sorted = times.toSorted((a, b) => a - b);
    expect(times).toEqual(sorted);
  });

  it("contributes nothing for a line with neither words nor begin/end", () => {
    const empty: LyricLine = lineFromFields({ id: "lx", text: "no timing", agentId: "v1" }, DEFAULT_SPLIT_CHARACTER);
    const anchors = collectSnapAnchors([empty], new Set(), null);
    expect(anchors).toEqual([]);
  });
});

// -- activeSnapAnchors ---------------------------------------------------------

describe("activeSnapAnchors", () => {
  const all = collectSnapAnchors([wordTimedLine(), lineSyncedLine()], new Set(), 0.42, [0.12], [0.9]).concat(
    beatAnchors([{ t: 1.5, kind: "bar", bar: 1, division: 1 }]),
  );
  const kinds = (overrides: Partial<typeof ALL_SOURCES>) =>
    new Set(activeSnapAnchors(all, { ...ALL_SOURCES, ...overrides }).map((a) => a.kind));

  it("keeps every kind when every source is on", () => {
    expect(kinds({})).toEqual(
      new Set(["word-begin", "word-end", "line-begin", "line-end", "playhead", "vocal-onset", "custom", "beat"]),
    );
  });

  // Intentional change: the Snap latch is the master switch, so custom markers no longer snap while it is off.
  it("returns no anchor of any kind when the master switch is off", () => {
    expect(activeSnapAnchors(all, { ...ALL_SOURCES, timelineSnap: false })).toEqual([]);
  });

  it("removes exactly the kinds of each source switch", () => {
    const every = kinds({});
    const without = (...removed: string[]) => new Set([...every].filter((kind) => !removed.includes(kind)));
    expect(kinds({ snapMarkers: false })).toEqual(without("custom"));
    expect(kinds({ vocalOnsetSnap: false })).toEqual(without("vocal-onset"));
    expect(kinds({ beatSnap: false })).toEqual(without("beat"));
    expect(kinds({ snapWordsAndLines: false })).toEqual(without("word-begin", "word-end", "line-begin", "line-end"));
    expect(kinds({ snapToPlayhead: false })).toEqual(without("playhead"));
  });
});

// -- beatAnchors ---------------------------------------------------------------

describe("beatAnchors", () => {
  const beats = Array.from({ length: 17 }, (_, i) => i * 0.5);
  const grid120 = detectedGrid({ beats, downbeats: beats.filter((_, i) => i % 4 === 0) });

  it("labels each grid point as its line", () => {
    const anchors = beatAnchors(gridPoints(grid120, 0, 1, 200, "2"));
    expect(anchors.map((a) => [a.t, a.kind, a.label])).toEqual([
      [0, "beat", "Bar 1"],
      [0.25, "beat", "1/2"],
      [0.5, "beat", "Beat"],
      [0.75, "beat", "1/2"],
      [1, "beat", "Beat"],
      [1.25, "beat", "1/2"],
    ]);
  });

  it("makes no anchor for a thinned subdivision", () => {
    const anchors = beatAnchors(gridPoints(grid120, 0, 8, 40, "2"));
    expect(anchors.length).toBeGreaterThan(0);
    expect(anchors.some((a) => a.label === "1/2")).toBe(false);
  });

  it("lets the closest anchor win between a beat and a word edge", () => {
    const word: SnapAnchor = { t: 1.05, kind: "word-begin", label: "word" };
    const nearBeat: SnapAnchor = { t: 0.97, kind: "beat", label: "Beat" };
    const farBeat: SnapAnchor = { t: 0.94, kind: "beat", label: "Beat" };
    const zoom = 100;
    expect(findSnapShift({ edges: [1.0], anchors: [word, nearBeat], zoom, thresholdPx: () => 8 }).anchor).toBe(
      nearBeat,
    );
    expect(findSnapShift({ edges: [1.0], anchors: [word, farBeat], zoom, thresholdPx: () => 8 }).anchor).toBe(word);
  });
});

// -- findSnapShift -------------------------------------------------------------

describe("findSnapShift", () => {
  it("returns no shift when anchors is empty", () => {
    const result = findSnapShift({ edges: [1.0], anchors: [], zoom: 100, thresholdPx: () => 8 });
    expect(result).toEqual({ shift: 0, anchor: null });
  });

  it("returns no shift when the nearest anchor is beyond threshold", () => {
    const anchors: SnapAnchor[] = [{ t: 0.0, kind: "word-begin", label: "w" }];
    const result = findSnapShift({ edges: [1.0], anchors, zoom: 100, thresholdPx: () => 8 });
    expect(result).toEqual({ shift: 0, anchor: null });
  });

  it("snaps to the nearest in-range anchor and returns shift + anchor reference", () => {
    const anchor: SnapAnchor = { t: 1.05, kind: "word-begin", label: "love" };
    const result = findSnapShift({ edges: [1.0], anchors: [anchor], zoom: 100, thresholdPx: () => 8 });
    expect(result.anchor).toBe(anchor);
    expect(result.shift).toBeCloseTo(0.05, 6);
  });

  it("picks the nearest among multiple in-range anchors", () => {
    const near: SnapAnchor = { t: 1.02, kind: "word-end", label: "near" };
    const far: SnapAnchor = { t: 1.06, kind: "word-begin", label: "far" };
    const result = findSnapShift({ edges: [1.0], anchors: [far, near], zoom: 100, thresholdPx: () => 8 });
    expect(result.anchor).toBe(near);
    expect(result.shift).toBeCloseTo(0.02, 6);
  });

  it("prefers playhead on a tie at equal pixel distance", () => {
    const word: SnapAnchor = { t: 1.05, kind: "word-begin", label: "word" };
    const playhead: SnapAnchor = { t: 1.05, kind: "playhead", label: "playhead" };
    const result = findSnapShift({ edges: [1.0], anchors: [word, playhead], zoom: 100, thresholdPx: () => 8 });
    expect(result.anchor).toBe(playhead);
  });

  it("considers all candidate edges and picks the smallest pixel shift across them", () => {
    const a1: SnapAnchor = { t: 0.95, kind: "word-end", label: "left" };
    const a2: SnapAnchor = { t: 2.01, kind: "word-begin", label: "right" };
    const result = findSnapShift({ edges: [1.0, 2.0], anchors: [a1, a2], zoom: 100, thresholdPx: () => 8 });
    expect(result.anchor).toBe(a2);
    expect(result.shift).toBeCloseTo(0.01, 6);
  });

  it("skips an anchor whose overlapCheck rejects the shift and falls back to the next-best", () => {
    const bad: SnapAnchor = { t: 1.02, kind: "word-begin", label: "bad" };
    const good: SnapAnchor = { t: 1.06, kind: "word-begin", label: "good" };
    const result = findSnapShift({
      edges: [1.0],
      anchors: [bad, good],
      zoom: 100,
      thresholdPx: () => 8,
      overlapCheck: (shift) => Math.abs(shift - 0.06) < 1e-6,
    });
    expect(result.anchor).toBe(good);
    expect(result.shift).toBeCloseTo(0.06, 6);
  });

  it("returns no shift when every in-range anchor is blocked by overlapCheck", () => {
    const a1: SnapAnchor = { t: 1.02, kind: "word-begin", label: "a" };
    const a2: SnapAnchor = { t: 1.06, kind: "word-begin", label: "b" };
    const result = findSnapShift({
      edges: [1.0],
      anchors: [a1, a2],
      zoom: 100,
      thresholdPx: () => 8,
      overlapCheck: () => false,
    });
    expect(result).toEqual({ shift: 0, anchor: null });
  });

  it("skips an anchor whose invertCheck rejects the shift and falls back to the next-best", () => {
    const bad: SnapAnchor = { t: 1.02, kind: "word-begin", label: "bad" };
    const good: SnapAnchor = { t: 1.06, kind: "word-begin", label: "good" };
    const result = findSnapShift({
      edges: [1.0],
      anchors: [bad, good],
      zoom: 100,
      thresholdPx: () => 8,
      invertCheck: (shift) => Math.abs(shift - 0.06) < 1e-6,
    });
    expect(result.anchor).toBe(good);
    expect(result.shift).toBeCloseTo(0.06, 6);
  });

  it("reaches each anchor only within its own source's distance", () => {
    const word: SnapAnchor = { t: 1.06, kind: "word-begin", label: "word" };
    const beat: SnapAnchor = { t: 1.09, kind: "beat", label: "Beat" };
    const thresholdPx = (anchor: SnapAnchor) => (anchor.kind === "beat" ? 12 : 4);
    const result = findSnapShift({ edges: [1.0], anchors: [word, beat], zoom: 100, thresholdPx });
    expect(result.anchor).toBe(beat);
  });
});
