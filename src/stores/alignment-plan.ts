import type { AlignmentSegment } from "@/audio/alignment/types";
import type { LineReading } from "@/domain/alignment/language";
import { sungTransliteration } from "@/domain/alignment/transliteration";
import { alignmentWindow, sliceWindow } from "@/domain/alignment/window";
import { groupAlignmentWords, groupTimedWords, type AlignmentWord, type WordInterval } from "@/domain/alignment/words";
import { bgBounds, mainBounds } from "insync/line-bounds";
import type { LineTrack, LyricLine } from "insync/line";
import { isLineSynced, isWordSynced } from "insync/line-predicates";
import { backgroundText, lineText } from "insync/line-text";
import { backgroundTrack, isSpanTimed, mainTrack, roleWords, timedSyllables, type WordTrack } from "insync/line-track";
import type { WordTiming } from "insync/word-timing";
import { splitIntoWordsWithMeta } from "insync/lyric-words";
import { getSplitCharacter } from "@/utils/split-character";

// Which lines a run aligns, and what each one is aligned against.

// -- Types --------------------------------------------------------------------

interface AlignableCounts {
  /** Lines with only line timing: what a first run aligns. */
  lineTimed: number;
  /** Lines that already have word timing: only aligned when re-aligning. */
  wordTimed: number;
  /** Background vocals aligned as jobs of their own, whether or not the run re-aligns. */
  background: number;
  /** Lines with any of the above. */
  lines: number;
}

/** One aligner job: a line's lyrics, or its background vocals as a job of their own. */
interface PlannedLine {
  line: LyricLine;
  track: WordTrack;
  taps: WordInterval;
  words: AlignmentWord[];
  /** The track's current word timing when re-aligning; its parts are kept and retimed. */
  existing: WordTiming[] | null;
  previous: WordInterval | null;
  /** The line just before, when it has timing: the only line this one may anchor on. Null for background vocals. */
  previousId: string | null;
  /**
   * The span the line's windows are built around: its taps, or for a line
   * tapped in Line mode that no tap ended (the last one, or one a jump left
   * behind), from its begin to the next line's, or on to the song's end.
   * Background vocals have no tap, so theirs is that span joined with their
   * words' own.
   */
  guide: WordInterval;
  /** The previous and next lyric lines' words by position in the lyrics (empty at either end). */
  context: { previous: string[][]; next: string[][] };
  /** Whether the guide ends at the next line's begin, as Line mode leaves it, not at an end of the line's own. */
  endsAtNextTap: boolean;
}

/** One track of one line, as picked in the Timeline. */
interface AlignTarget {
  lineId: string;
  track: WordTrack;
}

type TrackPlan = Pick<PlannedLine, "taps" | "words" | "existing" | "guide">;

// -- Functions ----------------------------------------------------------------

// A Line mode tap opens a line at end == begin and the next tap closes it there; the last line, and the
// line before a jump, are never closed.
function planLine(line: LyricLine, realign: boolean, nextBegin: number): TrackPlan | null {
  const main = mainTrack(line);
  if (isSpanTimed(main)) {
    const end = main.end === main.begin ? nextBegin : main.end;
    if (end <= main.begin) return null;
    const { parts, trailingSpace } = splitIntoWordsWithMeta(lineText(line, getSplitCharacter()), getSplitCharacter());
    if (parts.length === 0) return null;
    return {
      taps: { begin: main.begin, end: main.end },
      words: groupAlignmentWords(parts, trailingSpace),
      existing: null,
      guide: { begin: main.begin, end },
    };
  }
  if (realign && isWordSynced(line)) {
    const taps = mainBounds(line);
    if (!taps || taps.end <= taps.begin) return null;
    const words = timedSyllables(mainTrack(line));
    return { taps, words: groupTimedWords(words), existing: words, guide: taps };
  }
  return null;
}

// A whole-song run aligns background vocals with their line, since tapping a
// line seeds them with a guess; re-aligning also redoes timed ones whose line
// isn't aligned. A Timeline pick aligns them whatever the line's timing.
function planBackground(line: LyricLine, span: WordInterval | null): TrackPlan | null {
  const splitChar = getSplitCharacter();
  const text = backgroundText(line, splitChar);
  if (!text) return null;
  const existing = roleWords(line, "bg") ?? null;
  // The line's span joined with its words' (effectiveBounds), or theirs alone on a line with no timing.
  const own = bgBounds(line);
  const guide =
    span && own ? { begin: Math.min(span.begin, own.begin), end: Math.max(span.end, own.end) } : (span ?? own);
  if (!guide || guide.end < guide.begin) return null;
  if (existing) return { taps: guide, words: groupTimedWords(existing), existing, guide };
  const { parts, trailingSpace } = splitIntoWordsWithMeta(text, splitChar);
  return parts.length > 0
    ? { taps: guide, words: groupAlignmentWords(parts, trailingSpace), existing: null, guide }
    : null;
}

/** Every line's lyrics and background vocals, or only the targeted tracks. */
function planLines(lines: readonly LyricLine[], targets: readonly AlignTarget[] | undefined, realign: boolean) {
  const wanted = targets ? new Map<string, WordTrack[]>() : null;
  for (const { lineId, track } of targets ?? []) wanted!.set(lineId, [...(wanted!.get(lineId) ?? []), track]);
  const bounds = lines.map((line) => mainBounds(line));
  const nextBegin: number[] = new Array(lines.length);
  let next = Number.POSITIVE_INFINITY;
  for (let i = lines.length - 1; i >= 0; i--) {
    nextBegin[i] = next;
    if (bounds[i]) next = bounds[i]!.begin;
  }
  const planned: PlannedLine[] = [];
  let previous: WordInterval | null = null;
  const wordsAt = (i: number): string[][] => {
    if (i < 0 || i >= lines.length) return [];
    const { parts, trailingSpace } = splitIntoWordsWithMeta(
      lineText(lines[i], getSplitCharacter()),
      getSplitCharacter(),
    );
    return groupAlignmentWords(parts, trailingSpace).map((word) => word.parts);
  };
  lines.forEach((line, i) => {
    const tracks = wanted?.get(line.id);
    const plan = !wanted || tracks?.includes("word") ? planLine(line, realign, nextBegin[i]) : null;
    const previousId = i > 0 && bounds[i - 1] ? lines[i - 1].id : null;
    if (plan) {
      planned.push({
        line,
        track: "word",
        ...plan,
        previous,
        previousId,
        context: { previous: wordsAt(i - 1), next: wordsAt(i + 1) },
        endsAtNextTap: plan.guide.end === nextBegin[i],
      });
    }
    const withLine = wanted
      ? !!tracks?.includes("bg")
      : plan !== null || (realign && roleWords(line, "bg") !== undefined);
    // A line Line mode never ended runs on to the next tap, or to the song's end.
    const own = bounds[i];
    const span = own && { begin: own.begin, end: own.end === own.begin ? nextBegin[i] : own.end };
    const background = withLine ? planBackground(line, span) : null;
    if (background) {
      // A model that finds lines is told the background words alone: they aren't between the lyric lines' words.
      const context = { previous: [], next: [] };
      planned.push({ line, track: "bg", ...background, previous, previousId: null, context, endsAtNextTap: false });
    }
    if (bounds[i]) previous = bounds[i];
  });
  return planned;
}

/** The lyrics of the given lines, re-aligned. */
function planLyrics(lines: readonly LyricLine[], lineIds: readonly string[]): PlannedLine[] {
  return planLines(
    lines,
    lineIds.map((lineId) => ({ lineId, track: "word" }) as const),
    true,
  );
}

/** The tracks of the picked words, once each. */
function alignTargetsOf(words: readonly { lineId: string; type: WordTrack }[]): AlignTarget[] {
  const seen = new Set<string>();
  return words.flatMap(({ lineId, type }) => {
    const key = `${lineId}:${type}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ lineId, track: type }];
  });
}

function countAlignableLines(lines: readonly LyricLine[], targets?: readonly AlignTarget[]): AlignableCounts {
  const all = planLines(lines, targets, true);
  const main = all.filter((p) => p.track === "word");
  const lineTimed = main.filter((p) => p.existing === null).length;
  const count = new Set(all.map((p) => p.line.id)).size;
  return { lineTimed, wordTimed: main.length - lineTimed, background: all.length - main.length, lines: count };
}

// A singer change rebuilds the track around the same syllables, so it is not a retime.
function sameTiming(current: LineTrack | undefined, planned: LineTrack | undefined): boolean {
  if (current === planned) return true;
  if (!current || !planned) return false;
  return current.syllables === planned.syllables && current.begin === planned.begin && current.end === planned.end;
}

// A line the user retimed or retyped mid-run keeps their edit. The store
// replaces a line's object (and its words arrays) on every change.
function isUnchanged(current: LyricLine | undefined, planned: PlannedLine): boolean {
  if (!current || lineText(current, getSplitCharacter()) !== lineText(planned.line, getSplitCharacter())) return false;
  // The line's own timing set a background job's window too.
  if (planned.track === "bg") {
    return (
      sameTiming(mainTrack(current), mainTrack(planned.line)) &&
      sameTiming(backgroundTrack(current), backgroundTrack(planned.line))
    );
  }
  if (planned.existing) return sameTiming(mainTrack(current), mainTrack(planned.line));
  const span = mainBounds(current);
  return isLineSynced(current) && span?.begin === planned.taps.begin && span.end === planned.taps.end;
}

/** The span a planned line's windows are built around, inside the song. */
function guideTaps(plan: PlannedLine, duration: number): WordInterval {
  return { begin: plan.guide.begin, end: Math.min(plan.guide.end, duration) };
}

/** The aligner's input for one planned line: the song's vocals in `window`. */
function segmentIn(
  plan: PlannedLine,
  reading: LineReading,
  pcm: { samples: Float32Array; sampleRate: number },
  window: WordInterval,
  anchor?: string[],
): AlignmentSegment {
  return {
    words: plan.words,
    ...reading,
    transliteration: sungTransliteration(plan.line, plan.track),
    taps: guideTaps(plan, pcm.samples.length / pcm.sampleRate),
    windowBegin: window.begin,
    samples: sliceWindow(pcm.samples, pcm.sampleRate, window),
    sampleRate: pcm.sampleRate,
    ...(anchor ? { anchor } : {}),
    context: plan.context,
  };
}

/** The window a line is aligned in without the CTC search or an anchor. */
function plainWindow(plan: PlannedLine, duration: number): WordInterval {
  return alignmentWindow(guideTaps(plan, duration), { duration, previous: plan.previous });
}

/** The aligner's input for one planned line in its plain window, and that window. */
function segmentFor(
  plan: PlannedLine,
  reading: LineReading,
  pcm: { samples: Float32Array; sampleRate: number },
): { segment: AlignmentSegment; window: WordInterval } {
  const window = plainWindow(plan, pcm.samples.length / pcm.sampleRate);
  return { segment: segmentIn(plan, reading, pcm, window), window };
}

/** False for a line Line mode never ended, which is aligned up to the next line instead. */
function hasTappedEnd(plan: PlannedLine): boolean {
  return plan.guide.end === plan.taps.end;
}

function movesExistingWords(planned: PlannedLine, words: readonly WordTiming[]): boolean {
  return words.some((w, i) => w.begin !== planned.existing![i].begin || w.end !== planned.existing![i].end);
}

// -- Exports ------------------------------------------------------------------

export type { AlignTarget, PlannedLine };
export {
  alignTargetsOf,
  countAlignableLines,
  guideTaps,
  hasTappedEnd,
  isUnchanged,
  movesExistingWords,
  plainWindow,
  planLines,
  planLyrics,
  segmentFor,
  segmentIn,
};
