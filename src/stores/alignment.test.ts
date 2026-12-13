/**
 * @vitest-environment node
 */

import { pasteLyrics } from "@braccato/insync/commands/edit-text";
import type { LyricLine } from "@braccato/insync/line";
import { fieldsOfLine, type LineFields, lineFromFields } from "@braccato/insync/line-from-fields";
import { lineText } from "@braccato/insync/line-text";
import { mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { newWordId } from "@braccato/insync/word-id";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAlignmentStore } from "@/stores/alignment";
import { countAlignableLines } from "@/stores/alignment-plan";
import { INITIAL_STATE, useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { createGroup, createWords } from "@/test/factories";

const cached = vi.hoisted(() => ({ value: true }));
const seen = vi.hoisted(() => ({
  segments: [] as { hanReading: string; parts: string[][] }[],
  japanese: [] as boolean[],
  // Lines whose window starts after this song time fall back, as if the model found no path.
  fallBackAfter: null as number | null,
  // Each call's line (its first word) and anchor word.
  calls: [] as { line: string; anchor: string | null }[],
  // How far the model moves a line's anchor word from where the line before put it, by the line's first word.
  anchorMoves: {} as Record<string, number>,
  // Whether the loaded model finds lines itself, and each call's window: where it begins and whether it is wide.
  findsLines: false,
  windows: [] as { begin: number; wide: boolean }[],
  // Each call's window in song time, by its first word, and the gated calls with how many neighbour words they gave.
  spans: {} as Record<string, [number, number]>,
  gated: [] as { line: string; neighbours: number }[],
  // How many times the CTC search ran.
  locates: 0,
}));

// Real model resolution: hosting is configured, the manifest fetch finds none
// (the built-in model only), and the browser cache answers from `cached`.
vi.stubEnv("VITE_VOCAL_MODEL_BASE_URL", "https://models.test");
vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
vi.stubGlobal("caches", {
  open: async () => ({ match: async () => (cached.value ? new Response() : undefined) }),
});

vi.mock("@/audio/alignment/vocals-pcm", () => ({
  loadVocalsPcm: async () => ({ samples: new Float32Array(44100 * 60), sampleRate: 44100 }),
}));

// Stands in for the model: splits by characters, and can't pronounce "zzz".
vi.mock("@/audio/alignment/hubertfa/hubertfa-aligner", async () => {
  const { splitByCharacters } = await import("@/audio/alignment/split-by-characters");
  type Segment = Parameters<typeof splitByCharacters>[0] & {
    hanReading: string;
    windowBegin: number;
    samples: Float32Array;
    sampleRate: number;
    anchor?: string[];
    wide?: boolean;
    gated?: boolean;
    context?: { previous: string[][]; next: string[][] };
  };
  return {
    hubertfaAligner: {
      id: "fake",
      listensToAudio: true,
      prepare: async (_progress: unknown, _signal: unknown, options: { japanese: boolean }) => {
        seen.japanese.push(options.japanese);
      },
      release: () => {},
      isLoaded: () => true,
      findsLines: () => seen.findsLines,
      model: () => ({ id: "test-model", sha256: null }),
      locate: async () => {
        seen.locates++;
        return null;
      },
      align: async (segment: Segment) => {
        seen.segments.push({ hanReading: segment.hanReading, parts: segment.words.map((w) => w.parts) });
        const line = segment.words[0].text;
        seen.calls.push({ line, anchor: segment.anchor?.join("") ?? null });
        seen.windows.push({ begin: segment.windowBegin, wide: segment.wide ?? false });
        const { windowBegin, samples, sampleRate } = segment;
        seen.spans[line] = [windowBegin, windowBegin + samples.length / sampleRate];
        const neighbours = (segment.context?.previous.length ?? 0) + (segment.context?.next.length ?? 0);
        if (segment.gated) seen.gated.push({ line, neighbours });
        // An anchored window starts 0.1 s before the anchor word.
        const placed = segment.windowBegin + 0.1 + (seen.anchorMoves[line] ?? 0);
        const anchor = segment.anchor ? { begin: placed, end: placed + 0.2 } : null;
        const unknown =
          segment.words.some((w) => w.text === "zzz") ||
          (seen.fallBackAfter !== null && segment.windowBegin > seen.fallBackAfter);
        const intervals = splitByCharacters(segment);
        // The audio calls for splitting an unsplit "yellow" into "yel|low".
        const parts = segment.words.flatMap((w) => w.parts);
        const splits = parts.flatMap((part, i) =>
          part === "yellow" ? [{ part: i, at: [3], intervals: [intervals[i], intervals[i]] }] : [],
        );
        return { intervals, fellBack: unknown, unknownWords: unknown ? ["zzz"] : [], guessedWords: [], splits, anchor };
      },
    },
  };
});

interface SeedWord {
  text: string;
  begin: number;
  end: number;
}

type SeedLine = Omit<LineFields, "words" | "backgroundWords"> & {
  words?: SeedWord[];
  backgroundWords?: SeedWord[];
};

// Lines spelled as flat fields, with syllable text that carries its trailing space.
function seed(lines: readonly SeedLine[]): void {
  const restored = lines.map(({ words, backgroundWords, ...fields }) =>
    lineFromFields(
      {
        ...fields,
        ...(words && { words: createWords(words) }),
        ...(backgroundWords && { backgroundWords: createWords(backgroundWords) }),
      },
      DEFAULT_SPLIT_CHARACTER,
    ),
  );
  useProjectStore.getState().restoreLyrics({ lines: restored });
}

function fields(line: LyricLine): LineFields {
  return fieldsOfLine(line, DEFAULT_SPLIT_CHARACTER);
}

function spaced(words: readonly { text: string; sep: string }[] | undefined): string[] | undefined {
  return words?.map((word) => word.text + word.sep);
}

describe("alignment store", () => {
  beforeEach(() => {
    cached.value = true;
    seen.segments = [];
    seen.japanese = [];
    seen.fallBackAfter = null;
    seen.calls = [];
    seen.anchorMoves = {};
    seen.findsLines = false;
    seen.windows = [];
    seen.spans = {};
    seen.gated = [];
    seen.locates = 0;
    useProjectStore.setState({ groups: [] });
    useProjectStore.setState(INITIAL_STATE);
    useAlignmentStore.setState({ status: "idle", progress: { done: 0, total: 0 }, error: null });
    useSeparationStore.setState({ stemUrls: { vocals: "blob:vocals" } });
  });

  it("turns line-synced lines into word-synced lines inside their taps", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields({ id: "L1", text: "hello there", agentId: "v1", begin: 10, end: 12 }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields({ id: "L2", text: "", agentId: "v1", begin: 13, end: 14 }, DEFAULT_SPLIT_CHARACTER),
      ],
    });

    const result = await useAlignmentStore.getState().alignLines();

    expect(result).toEqual({
      aligned: 1,
      alignedLineIds: ["L1"],
      skipped: 0,
      fellBack: 0,
      unknownWords: [],
      guessedWords: [],
    });
    expect(useProjectStore.getState().alignedWith).toEqual([`${__APP_VERSION__} test-model`]);
    const [line, empty] = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(line)).map((w) => w.text + w.sep)).toEqual(["hello ", "there"]);
    expect(timedSyllables(mainTrack(line))[0].begin).toBeGreaterThanOrEqual(10);
    expect(timedSyllables(mainTrack(line))[1].end).toBeLessThanOrEqual(12);
    expect(roleWords(empty, "main")).toBeUndefined();
  });

  it("aligns a line once, in a wide window, with a model that finds lines", async () => {
    seen.findsLines = true;
    seed([
      { id: "L1", text: "hello there", agentId: "v1", begin: 10, end: 12 },
      { id: "L2", text: "again now", agentId: "v1", begin: 12, end: 14 },
    ]);

    await useAlignmentStore.getState().alignLines();

    // No search before it, no anchor on the line before, and no second pass in a tighter window.
    expect(seen.calls).toEqual([
      { line: "hello", anchor: null },
      { line: "again", anchor: null },
    ]);
    expect(seen.windows).toEqual([
      { begin: 7.5, wide: true },
      { begin: 9.5, wide: true },
    ]);
  });

  it("regression: aligns the last line tapped in Line mode, which a tap never ended", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields({ id: "L1", text: "first line", agentId: "v1", begin: 10, end: 12 }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields({ id: "L2", text: "last line", agentId: "v1", begin: 12, end: 12 }, DEFAULT_SPLIT_CHARACTER),
      ],
    });

    const result = await useAlignmentStore.getState().alignLines();

    expect(result).toMatchObject({ aligned: 2 });
    const last = timedSyllables(mainTrack(useProjectStore.getState().lines[1]));
    expect(last.map((w) => w.text + w.sep)).toEqual(["last ", "line"]);
    expect(last[0].begin).toBeGreaterThanOrEqual(11.4);
    expect(last[1].end).toBeGreaterThan(last[0].begin);
  });

  it("regression: aligns the line a jump left without an end, up to the line jumped to", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields({ id: "L1", text: "before the jump", agentId: "v1", begin: 1, end: 1 }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields({ id: "L2", text: "skipped", agentId: "v1" }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields({ id: "L3", text: "jumped to", agentId: "v1", begin: 10, end: 12 }, DEFAULT_SPLIT_CHARACTER),
      ],
    });

    await useAlignmentStore.getState().alignLines();

    const [before, skipped] = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(before))[0].begin).toBeGreaterThanOrEqual(0.4);
    expect(timedSyllables(mainTrack(before)).at(-1)?.end).toBeLessThanOrEqual(10.15);
    expect(roleWords(skipped, "main")).toBeUndefined();
  });

  it("anchors each line on the one before, and after a rejected anchor leaves the next line unanchored", async () => {
    const tapped = [
      lineFromFields({ id: "L1", text: "one two", agentId: "v1", begin: 10, end: 11.5 }, DEFAULT_SPLIT_CHARACTER),
      lineFromFields({ id: "L2", text: "three four", agentId: "v1", begin: 11.5, end: 13 }, DEFAULT_SPLIT_CHARACTER),
      lineFromFields({ id: "L3", text: "five six", agentId: "v1", begin: 13, end: 14.5 }, DEFAULT_SPLIT_CHARACTER),
      lineFromFields({ id: "L4", text: "seven eight", agentId: "v1", begin: 14.5, end: 16 }, DEFAULT_SPLIT_CHARACTER),
    ];
    useProjectStore.getState().restoreLyrics({ lines: tapped });
    seen.anchorMoves = { three: 0.25 };

    await useAlignmentStore.getState().alignLines();

    expect(seen.calls).toEqual([
      { line: "one", anchor: null },
      { line: "three", anchor: "two" },
      { line: "three", anchor: null },
      { line: "five", anchor: null },
      { line: "seven", anchor: "six" },
    ]);
    const firstLine = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(firstLine.map((w) => [w.begin, w.end])).toEqual([
      [10, 10.75],
      [10.75, 11.5],
    ]);
  });

  it("anchors only English songs", async () => {
    useProjectStore.setState({ metadata: { ...INITIAL_STATE.metadata, language: "zh" } });
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields({ id: "L1", text: "one two", agentId: "v1", begin: 10, end: 11.5 }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields({ id: "L2", text: "three four", agentId: "v1", begin: 11.5, end: 13 }, DEFAULT_SPLIT_CHARACTER),
      ],
    });

    await useAlignmentStore.getState().alignLines();

    expect(seen.calls.map((c) => c.anchor)).toEqual([null, null]);
  });

  it("keeps syllable splits from the lyrics", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields({ id: "L1", text: "hel|lo you", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER),
      ],
    });
    await useAlignmentStore.getState().alignLines();
    expect(timedSyllables(mainTrack(useProjectStore.getState().lines[0])).map((w) => w.text + w.sep)).toEqual([
      "hel",
      "lo ",
      "you",
    ]);
  });

  it("regression: groups every split word it writes, from the lyrics or from the audio, separately", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields(
          { id: "L1", text: "hel|lo yellow there", agentId: "v1", begin: 1, end: 4 },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ],
    });
    await useAlignmentStore.getState().alignLines();

    const words = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(words.map((w) => w.text + w.sep)).toEqual(["hel", "lo ", "yel", "low ", "there"]);
    expect(words.map((w) => w.joinsNext)).toEqual([true, false, true, false, false]);
  });

  it("leaves word-synced and unselected lines alone", async () => {
    const words = [{ id: "w1", text: "kept", sep: "", begin: 3, end: 4, joinsNext: false }];
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields({ id: "L1", text: "kept", agentId: "v1", words }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields({ id: "L2", text: "not chosen", agentId: "v1", begin: 5, end: 6 }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields({ id: "L3", text: "chosen", agentId: "v1", begin: 7, end: 8 }, DEFAULT_SPLIT_CHARACTER),
      ],
    });

    await useAlignmentStore.getState().alignLines([
      { lineId: "L1", track: "word" },
      { lineId: "L3", track: "word" },
    ]);

    const [first, second, third] = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(first))).toEqual(words);
    expect(roleWords(second, "main")).toBeUndefined();
    expect(timedSyllables(mainTrack(third)).map((w) => w.text)).toEqual(["chosen"]);
  });

  it("re-aligns word-synced lines, keeping each part and only changing its times", async () => {
    const words = [
      { id: "w2", text: "hel", sep: "", begin: 1, end: 1.1, joinsNext: true },
      { id: "w3", text: "lo", sep: " ", begin: 1.1, end: 1.2, joinsNext: false },
      { id: "w4", text: "you", sep: "", begin: 1.2, end: 3, explicit: true as const, joinsNext: false },
    ];
    useProjectStore.getState().restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "hel|lo you", agentId: "v1", words }, DEFAULT_SPLIT_CHARACTER)],
    });

    const result = await useAlignmentStore.getState().alignLines(undefined, { realign: true });

    expect(result).toMatchObject({ aligned: 1 });
    const after = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(after.map((w) => w.text + w.sep)).toEqual(["hel", "lo ", "you"]);
    expect(after[0].joinsNext).toBe(true);
    expect(after[2].explicit).toBe(true);
    expect(after[0].begin).toBe(1);
    expect(after[2].end).toBeCloseTo(3);
    expect(after[1].begin).not.toBe(1.1);
  });

  it("aligns a line's background vocals as their own run, from just before the line to just past its end", async () => {
    // Tapping a line seeds its background words with a guess; alignment may move them anywhere in their window.
    const seeded = [
      { text: "oh ", begin: 11, end: 11.5 },
      { text: "yeah", begin: 11.5, end: 12 },
    ];
    seed([
      {
        id: "L1",
        text: "hello there",
        agentId: "v1",
        begin: 10,
        end: 12,
        backgroundText: "oh yeah",
        backgroundWords: seeded,
      },
    ]);

    const result = await useAlignmentStore.getState().alignLines();

    expect(result).toMatchObject({ aligned: 1, skipped: 0 });
    expect(seen.segments.map((s) => s.parts)).toEqual([
      [["hello"], ["there"]],
      [["oh"], ["yeah"]],
    ]);
    const bg = fields(useProjectStore.getState().lines[0]).backgroundWords!;
    expect(spaced(bg)).toEqual(["oh ", "yeah"]);
    // The window runs 0.3 s before the line to 0.15 s after it; the fake aligner fills the line itself.
    expect(seen.spans.oh[0]).toBeCloseTo(9.7);
    expect(seen.spans.oh[1]).toBeCloseTo(12.15);
    expect(bg[0].begin).toBe(10);
    expect(bg[1].end).toBeCloseTo(12);
  });

  it("gates background vocals in their own window, alone, with a model that finds lines", async () => {
    seen.findsLines = true;
    seed([
      { id: "L1", text: "hello there", agentId: "v1", begin: 10, end: 12, backgroundText: "oh yeah" },
      { id: "L2", text: "again now", agentId: "v1", begin: 12, end: 14 },
    ]);

    await useAlignmentStore.getState().alignLines();

    expect(seen.calls.map((call) => call.line)).toEqual(["hello", "oh", "again"]);
    // The lyrics get the wide window and their neighbours; the background words neither.
    expect(seen.windows.map((window) => window.wide)).toEqual([true, false, true]);
    expect(seen.gated).toEqual([{ line: "oh", neighbours: 0 }]);
    expect(seen.spans.oh[0]).toBeCloseTo(9.7);
    expect(seen.spans.oh[1]).toBeCloseTo(12.15);
  });

  it("aligns only the targeted track of a line", async () => {
    const background = [
      { text: "oh ", begin: 12.5, end: 12.6 },
      { text: "yeah", begin: 12.6, end: 13.5 },
    ];
    const line = { id: "L1", text: "hello there", agentId: "v1", backgroundText: "oh yeah" };
    seed([{ ...line, begin: 10, end: 12, backgroundWords: background }]);

    await useAlignmentStore.getState().alignLines([{ lineId: "L1", track: "bg" }], { realign: true });

    const alignedLine = useProjectStore.getState().lines[0];
    const aligned = fields(alignedLine);
    expect([aligned.begin, aligned.end, aligned.words]).toEqual([10, 12, undefined]);
    expect(spaced(aligned.backgroundWords)).toEqual(["oh ", "yeah"]);
    // The job spans the line and the background words, which run past it.
    expect(seen.spans.oh[0]).toBeCloseTo(9.7);
    expect(seen.spans.oh[1]).toBeCloseTo(13.65);
    expect(aligned.backgroundWords![0].begin).toBe(10);
    expect(aligned.backgroundWords![1].end).toBeCloseTo(13.5);

    await useAlignmentStore.getState().alignLines([{ lineId: "L1", track: "word" }]);

    const after = useProjectStore.getState().lines[0];
    expect(spaced(roleWords(after, "main"))).toEqual(["hello ", "there"]);
    expect(roleWords(after, "bg")).toBe(roleWords(alignedLine, "bg"));
  });

  it("regression: aligns picked background vocals on a line with only line timing, without re-aligning", async () => {
    const seeded = [
      { text: "oh ", begin: 10, end: 10.3 },
      { text: "yeah", begin: 10.3, end: 10.6 },
    ];
    const line = { id: "L1", text: "hello there", agentId: "v1", begin: 10, end: 12, backgroundText: "oh yeah" };
    seed([{ ...line, backgroundWords: seeded }]);
    const both = [
      { lineId: "L1", track: "word" as const },
      { lineId: "L1", track: "bg" as const },
    ];
    const lines = useProjectStore.getState().lines;
    expect(countAlignableLines(lines, both)).toEqual({ lineTimed: 1, wordTimed: 0, background: 1, lines: 1 });
    expect(countAlignableLines(lines, [both[1]])).toEqual({ lineTimed: 0, wordTimed: 0, background: 1, lines: 1 });

    // What the Timeline passes for these counts.
    await useAlignmentStore.getState().alignLines(both, { realign: false });

    const aligned = useProjectStore.getState().lines[0];
    expect(spaced(roleWords(aligned, "main"))).toEqual(["hello ", "there"]);
    expect(seen.spans.oh[0]).toBeCloseTo(9.7);
    expect(roleWords(aligned, "bg")![1].end).toBeCloseTo(12);
  });

  it("aligns background vocals without the lyrics' anchor, CTC search or 0.6 s lead-in, leaving the lyrics as they'd be without them", async () => {
    const lyrics = [
      { id: "L0", text: "before", agentId: "v1", words: [{ text: "before", begin: 8, end: 9.5 }] },
      { id: "L1", text: "one two", agentId: "v1", begin: 10, end: 11.5 },
      { id: "L2", text: "three four", agentId: "v1", begin: 11.5, end: 13 },
    ];
    const seeded = [
      { text: "oh ", begin: 10, end: 10.3 },
      { text: "yeah", begin: 10.3, end: 10.6 },
    ];
    seed(lyrics);
    await useAlignmentStore.getState().alignLines();
    const without = { lines: useProjectStore.getState().lines, calls: seen.calls, locates: seen.locates };

    useProjectStore.setState(INITIAL_STATE);
    seen.calls = [];
    seen.locates = 0;
    seed(lyrics.map((l) => (l.id === "L1" ? { ...l, backgroundText: "oh yeah", backgroundWords: seeded } : l)));
    await useAlignmentStore.getState().alignLines();

    // L2 still anchors on L1's last lyric word, and the background job has no anchor and no CTC search.
    expect(seen.calls).toEqual([
      { line: "one", anchor: null },
      { line: "oh", anchor: null },
      { line: "three", anchor: "two" },
    ]);
    expect(seen.locates).toBe(without.locates);
    expect(seen.calls.filter((c) => c.line !== "oh")).toEqual(without.calls);
    const mainWords = (lines: readonly LyricLine[]) => lines.map((l) => roleWords(l, "main"));
    expect(mainWords(useProjectStore.getState().lines)).toEqual(mainWords(without.lines));
    // L0 ends before L1's tap, so L1's lyrics and background vocals both start 0.3 s early; the background
    // vocals stop 0.15 s after L1, not at L2's end.
    expect(seen.spans.one[0]).toBeCloseTo(9.7);
    expect(seen.spans.oh[0]).toBeCloseTo(9.7);
    expect(seen.spans.oh[1]).toBeCloseTo(11.65);
  });

  it("runs the background vocals of a line no tap ended on to the song's end, 15 s at most", async () => {
    const lyrics = [
      { id: "L1", text: "one two", agentId: "v1", begin: 10, end: 12 },
      { id: "L2", text: "three four", agentId: "v1", begin: 12, end: 12 },
    ];
    const seeded = [
      { text: "oh ", begin: 12, end: 12.3 },
      { text: "yeah", begin: 12.3, end: 12.6 },
    ];
    seed(lyrics.map((l) => (l.id === "L2" ? { ...l, backgroundText: "oh yeah", backgroundWords: seeded } : l)));

    await useAlignmentStore.getState().alignLines();

    // L1 ends at L2's tap, so there's no lead-in; without the cap the window would run to the 60 s song's end.
    expect(seen.spans.oh[0]).toBeCloseTo(12);
    expect(seen.spans.oh[1]).toBeCloseTo(27);
  });

  it("keeps background words the model can't place", async () => {
    const seeded = [{ text: "zzz", begin: 10, end: 10.3 }];
    const line = { id: "L1", text: "hello there", agentId: "v1", begin: 10, end: 12, backgroundText: "zzz" };
    seed([{ ...line, backgroundWords: seeded }]);
    const before = roleWords(useProjectStore.getState().lines[0], "bg");

    const result = await useAlignmentStore.getState().alignLines();

    expect(result).toMatchObject({ aligned: 1, fellBack: 0, unknownWords: ["zzz"] });
    const after = useProjectStore.getState().lines[0];
    expect(spaced(roleWords(after, "main"))).toEqual(["hello ", "there"]);
    expect(roleWords(after, "bg")).toBe(before);
  });

  it("switches the Sync tab to word mode once lines have word timing", async () => {
    useProjectStore.getState().setGranularity("line");
    useProjectStore.getState().restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "one two", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER)],
    });

    await useAlignmentStore.getState().alignLines();

    expect(useProjectStore.getState().granularity).toBe("word");
  });

  it("applies the whole run as one undo step", async () => {
    useProjectStore
      .getState()
      .commit(
        pasteLyrics(useProjectStore.getState().lines, [
          lineFromFields({ id: "L1", text: "one", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER),
          lineFromFields({ id: "L2", text: "two", agentId: "v1", begin: 3, end: 4 }, DEFAULT_SPLIT_CHARACTER),
        ]),
      );

    await useAlignmentStore.getState().alignLines();
    useProjectStore.getState().undo();

    const lines = useProjectStore.getState().lines;
    expect(lines.every((l) => roleWords(l, "main") === undefined)).toBe(true);
    expect(mainTrack(lines[0]).begin).toBe(1);
  });

  it("reports lines with unknown words without stopping the run", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields({ id: "L1", text: "zzz now", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields({ id: "L2", text: "fine", agentId: "v1", begin: 3, end: 4 }, DEFAULT_SPLIT_CHARACTER),
      ],
    });

    const result = await useAlignmentStore.getState().alignLines();

    expect(result).toMatchObject({ aligned: 2, fellBack: 1, unknownWords: ["zzz"] });
  });

  it("asks before downloading the model", async () => {
    cached.value = false;
    useProjectStore.getState().restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "one", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER)],
    });

    expect(await useAlignmentStore.getState().alignLines()).toBeNull();
    expect(useAlignmentStore.getState().error?.code).toBe("needs-model");
    expect(roleWords(useProjectStore.getState().lines[0], "main")).toBeUndefined();

    expect(await useAlignmentStore.getState().alignLines(undefined, { allowDownload: true })).toMatchObject({
      aligned: 1,
    });
  });

  it("regression: ignores a second run started while the first is still resolving its model", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "one", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER)],
    });

    const { alignLines } = useAlignmentStore.getState();
    const [first, second] = await Promise.all([alignLines(), alignLines()]);

    expect(first).toMatchObject({ aligned: 1 });
    expect(second).toBeNull();
    expect(seen.japanese).toHaveLength(1);
  });

  it("regression: saves nothing into a project opened while the run was going", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "one", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER)],
    });

    const run = useAlignmentStore.getState().alignLines();
    useProjectStore.getState().startProjectSession();

    expect(await run).toBeNull();
    expect(roleWords(useProjectStore.getState().lines[0], "main")).toBeUndefined();
  });

  it("regression: saves nothing when cancelled before the model has loaded", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "one", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER)],
    });

    const run = useAlignmentStore.getState().alignLines();
    useAlignmentStore.getState().cancel();

    expect(await run).toBeNull();
    expect(roleWords(useProjectStore.getState().lines[0], "main")).toBeUndefined();
    expect(useAlignmentStore.getState().status).toBe("idle");
  });

  it("regression: keeps the untimed text of a partly synced line it doesn't touch", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields({ id: "L1", text: "hello there", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields(
          {
            id: "L2",
            text: "one more line",
            agentId: "v1",
            words: [{ id: "w5", text: "one", sep: " ", begin: 3, end: 4, joinsNext: false }],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ],
    });

    await useAlignmentStore.getState().alignLines([{ lineId: "L1", track: "word" }]);

    expect(lineText(useProjectStore.getState().lines[1], DEFAULT_SPLIT_CHARACTER)).toBe("one more line");
  });

  it("regression: a split and the syllable timing that follows it undo in one step", async () => {
    const whole = { id: "w6", text: "hello", sep: "", begin: 1, end: 2, joinsNext: true };
    useProjectStore
      .getState()
      .commit(
        pasteLyrics(useProjectStore.getState().lines, [
          lineFromFields({ id: "L1", text: "hello", agentId: "v1", words: [whole] }, DEFAULT_SPLIT_CHARACTER),
        ]),
      );
    const before = useProjectStore.getState().lines;
    // Split off-centre, so the model's even-by-letter timing moves the boundary.
    useProjectStore.getState().commit(
      pasteLyrics(useProjectStore.getState().lines, [
        lineFromFields(
          {
            id: "L1",
            text: "hello",
            agentId: "v1",
            words: [
              { id: "w7", text: "hel", sep: "", begin: 1, end: 1.9, joinsNext: true },
              { id: "w8", text: "lo", sep: "", begin: 1.9, end: 2, joinsNext: false },
            ],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ]),
    );

    await useAlignmentStore.getState().retimeNewSyllables(before);
    expect(roleWords(useProjectStore.getState().lines[0], "main")?.[0].end).not.toBe(1.9);

    useProjectStore.getState().undo();
    expect(timedSyllables(mainTrack(useProjectStore.getState().lines[0]))).toEqual([whole]);
  });

  it("regression: syllable timing found for one shared instance reaches the others", async () => {
    const chorus = (instanceIdx: number, begin: number, split: number) =>
      lineFromFields(
        {
          id: `c${instanceIdx}`,
          text: "hello",
          agentId: "v1",
          groupId: "g1",
          instanceIdx,
          templateLineIdx: 0,
          words: createWords([
            { id: newWordId(), text: "hel", sep: "", begin, end: begin + split, syllableGroupId: `s${instanceIdx}` },
            {
              id: newWordId(),
              text: "lo",
              sep: "",
              begin: begin + split,
              end: begin + 1,
              syllableGroupId: `s${instanceIdx}`,
            },
          ]),
        },
        DEFAULT_SPLIT_CHARACTER,
      );
    useProjectStore.setState({ groups: [createGroup({ id: "g1", sharesTiming: true })] });
    useProjectStore.getState().commit(
      pasteLyrics(useProjectStore.getState().lines, [
        lineFromFields(
          {
            id: "c0",
            text: "hello",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 0,
            words: [{ id: "w9", text: "hello", sep: "", begin: 10, end: 11, joinsNext: false }],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
        lineFromFields(
          {
            id: "c1",
            text: "hello",
            agentId: "v1",
            groupId: "g1",
            instanceIdx: 1,
            templateLineIdx: 0,
            words: [{ id: "w10", text: "hello", sep: "", begin: 40, end: 41, joinsNext: false }],
          },
          DEFAULT_SPLIT_CHARACTER,
        ),
      ]),
    );
    const before = useProjectStore.getState().lines;
    useProjectStore
      .getState()
      .commit(pasteLyrics(useProjectStore.getState().lines, [chorus(0, 10, 0.9), chorus(1, 40, 0.9)]));
    // The second instance's alignment falls back; it should still get the first one's timing.
    seen.fallBackAfter = 30;

    await useAlignmentStore.getState().retimeNewSyllables(before);

    const [first, second] = useProjectStore.getState().lines;
    expect(timedSyllables(mainTrack(first))[0].end).not.toBeCloseTo(10.9, 6);
    expect(timedSyllables(mainTrack(second))[0].end - 40).toBeCloseTo(timedSyllables(mainTrack(first))[0].end - 10, 6);
  });

  it("refuses without separated vocals", async () => {
    useSeparationStore.setState({ stemUrls: {} });
    useProjectStore.getState().restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "one", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER)],
    });

    expect(await useAlignmentStore.getState().alignLines()).toBeNull();
    expect(useAlignmentStore.getState().error?.code).toBe("needs-vocals");
  });

  it("times unspaced Chinese one character at a time, read as Mandarin", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "我爱你", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER)],
    });

    await useAlignmentStore.getState().alignLines();

    expect(seen.segments[0]).toEqual({ hanReading: "zh", parts: [["我", "爱", "你"]] });
    expect(seen.japanese).toEqual([false]);
    expect(timedSyllables(mainTrack(useProjectStore.getState().lines[0])).map((w) => w.text)).toEqual([
      "我",
      "爱",
      "你",
    ]);
  });

  it("reads kanji as Japanese when any line has kana, and loads the kanji dictionary", async () => {
    useProjectStore.getState().restoreLyrics({
      lines: [
        lineFromFields({ id: "L1", text: "夜空", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER),
        lineFromFields({ id: "L2", text: "きみと dance", agentId: "v1", begin: 3, end: 4 }, DEFAULT_SPLIT_CHARACTER),
      ],
    });

    await useAlignmentStore.getState().alignLines();

    expect(seen.japanese).toEqual([true]);
    expect(seen.segments.map((s) => s.hanReading)).toEqual(["ja", "ja"]);
    expect(seen.segments[1].parts).toEqual([["き", "み", "と"], ["dance"]]);
  });

  it("regression: reads kanji as Japanese when only the background vocals have kana", async () => {
    seed([{ id: "L1", text: "hello there", agentId: "v1", begin: 1, end: 2, backgroundText: "私の声" }]);

    await useAlignmentStore.getState().alignLines();

    expect(seen.japanese).toEqual([true]);
    expect(seen.segments.map((s) => s.hanReading)).toEqual(["ja", "ja"]);
  });

  it("still aligns a song in a language the model doesn't cover", async () => {
    useProjectStore.setState({ metadata: { ...INITIAL_STATE.metadata, language: "ko" } });
    useProjectStore.getState().restoreLyrics({
      lines: [lineFromFields({ id: "L1", text: "one", agentId: "v1", begin: 1, end: 2 }, DEFAULT_SPLIT_CHARACTER)],
    });

    expect((await useAlignmentStore.getState().alignLines())?.aligned).toBe(1);
    expect(useAlignmentStore.getState().error).toBeNull();
  });
});
