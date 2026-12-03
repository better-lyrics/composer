import { lineText } from "@braccato/insync/line-text";
import type { WordTiming } from "@braccato/insync/word-timing";
import type { Aligner, AlignmentSegment, SegmentAlignment } from "@/audio/alignment/types";
import { type AnchorChain, type AnchorWord, anchorWindow, keepsAnchored, lastWord } from "@/domain/alignment/anchor";
import { hasCjk } from "@/domain/alignment/cjk";
import type { LineReading } from "@/domain/alignment/language";
import { sungTransliteration } from "@/domain/alignment/transliteration";
import {
  type AlignmentWindow,
  backgroundWindow,
  lineSearchWindow,
  refinedWindow,
  searchWindow,
} from "@/domain/alignment/window";
import {
  closeShortGaps,
  retimeWords,
  sanitizeIntervals,
  timingsFromParts,
  type WordInterval,
} from "@/domain/alignment/words";
import { guideTaps, hasTappedEnd, type PlannedLine, plainWindow, segmentIn } from "@/stores/alignment-plan";
import { getSplitCharacter } from "@/utils/split-character";

// One planned line through the aligner, as hubertfa-posttrain's step 1
// validated it (STEP1.md): anchored on the previous line's last word when it
// qualifies; otherwise a CTC search for the line's phones narrows the window,
// and the model aligns that window afresh. A model that finds lines itself
// (results/trainv3/line_head, one_pass) replaces both: it aligns the line
// once, among its neighbours' words, in a window from well before the tap.

// -- Types --------------------------------------------------------------------

interface LineContext {
  aligner: Aligner;
  pcm: { samples: Float32Array; sampleRate: number };
  reading: LineReading;
  signal: AbortSignal;
  /** Whether lines may be anchored. The anchor was only validated on English. */
  anchors: boolean;
  /** Whether short gaps between a line's words are closed (the smoothing setting). */
  smooth: boolean;
}

interface AlignedLine {
  result: SegmentAlignment;
  /**
   * The line's new word timing. Null when it fell back and no tap ended it:
   * an even split needs an end, so the line stays as it was.
   */
  timings: WordTiming[] | null;
  /** What the next line may anchor on. */
  chain: AnchorChain | null;
}

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[alignment]";

// -- Functions ----------------------------------------------------------------

function isAbortError(err: unknown): boolean {
  return (err as Error)?.name === "AbortError";
}

function canAnchor(plan: PlannedLine, word: AnchorWord | null | undefined): word is AnchorWord {
  return (
    !!word &&
    !hasCjk(lineText(plan.line, getSplitCharacter())) &&
    !hasCjk(word.parts.join("")) &&
    sungTransliteration(plan.line) === null
  );
}

function finish(
  plan: PlannedLine,
  result: SegmentAlignment,
  window: AlignmentWindow,
  cooling: boolean,
  smooth: boolean,
): AlignedLine {
  const intervals = sanitizeIntervals(result.intervals, window);
  // A line no tap ended was aligned without one; nothing anchors on it.
  const continues = !result.fellBack && hasTappedEnd(plan);
  const { words, existing } = plan;
  const timed = existing ? retimeWords(existing, intervals) : timingsFromParts(words, intervals, result.splits);
  const timings = smooth ? closeShortGaps(timed) : timed;
  return {
    result,
    timings: !result.fellBack || hasTappedEnd(plan) ? timings : null,
    chain: continues ? { lineId: plan.line.id, word: lastWord(words, intervals), cooling } : null,
  };
}

// The anchored alignment, or null when it's rejected or fails.
async function alignAnchored(
  segment: AlignmentSegment,
  anchor: AnchorWord,
  ctx: LineContext,
): Promise<SegmentAlignment | null> {
  try {
    const result = await ctx.aligner.align(segment, ctx.signal);
    const first = result.intervals[0];
    if (!result.fellBack && result.anchor && first && keepsAnchored(anchor, result.anchor, first.begin, segment.taps)) {
      return result;
    }
  } catch (err) {
    if (isAbortError(err) || ctx.signal.aborted) throw err;
    console.warn(`${LOG_PREFIX} anchored alignment failed; aligning the line on its own`, err);
  }
  return null;
}

async function locate(segment: AlignmentSegment, ctx: LineContext): Promise<WordInterval | null> {
  try {
    return await ctx.aligner.locate(segment, ctx.signal);
  } catch (err) {
    if (isAbortError(err) || ctx.signal.aborted) throw err;
    console.warn(`${LOG_PREFIX} couldn't search for the line; aligning its plain window`, err);
    return null;
  }
}

/** Aligns one planned line. `chain` is what the line before it left, when this run aligned it. */
async function alignLine(plan: PlannedLine, ctx: LineContext, chain: AnchorChain | null): Promise<AlignedLine> {
  const { pcm, reading } = ctx;
  const duration = pcm.samples.length / pcm.sampleRate;
  const taps = guideTaps(plan, duration);
  const plain = plainWindow(plan, duration);
  if (ctx.aligner.findsLines()) {
    const search = lineSearchWindow(taps, duration, plan.endsAtNextTap);
    const found = await ctx.aligner.align({ ...segmentIn(plan, reading, pcm, search), wide: true }, ctx.signal);
    // A line it can't place there is aligned alone in its plain window, as with any other model.
    if (!found.fellBack) return finish(plan, found, search, false, ctx.smooth);
    const result = await ctx.aligner.align(segmentIn(plan, reading, pcm, plain), ctx.signal);
    return finish(plan, result, plain, false, ctx.smooth);
  }
  let cooling = false;
  const anchor = chain?.word;
  if (ctx.anchors && canAnchor(plan, anchor)) {
    const window = anchorWindow(chain, plan.previousId, taps, plain);
    const result = window && (await alignAnchored(segmentIn(plan, reading, pcm, window, anchor.parts), anchor, ctx));
    if (window && result) return finish(plan, result, window, false, ctx.smooth);
    // A rejected anchor skips the next line's, then the chain starts again.
    cooling = window !== null;
  }
  const search = searchWindow(taps, duration);
  const found = await locate(segmentIn(plan, reading, pcm, search), ctx);
  const window = refinedWindow(taps, plain, search, found);
  const result = await ctx.aligner.align(segmentIn(plan, reading, pcm, window), ctx.signal);
  return finish(plan, result, window, cooling, ctx.smooth);
}

/**
 * Aligns one line's background vocals in their own window. They have no tap,
 * so neither the anchor, the CTC search, step 1's longer lead-in nor a line
 * finder's wide window applies, and they leave the anchor chain alone. A model
 * that finds lines weighs in which frames it hears them on (`gated`). A job
 * that fails keeps the words as they were.
 */
async function alignBackground(plan: PlannedLine, ctx: LineContext): Promise<AlignedLine> {
  const { pcm } = ctx;
  const duration = pcm.samples.length / pcm.sampleRate;
  const window = backgroundWindow(guideTaps(plan, duration), { duration, previous: plan.previous });
  const result = await ctx.aligner.align({ ...segmentIn(plan, ctx.reading, pcm, window), gated: true }, ctx.signal);
  const parts = plan.words.reduce((n, word) => n + word.parts.length, 0);
  if (result.fellBack || result.intervals.length !== parts) return { result, timings: null, chain: null };
  const intervals = sanitizeIntervals(result.intervals, window);
  const { words, existing } = plan;
  const timed = existing ? retimeWords(existing, intervals) : timingsFromParts(words, intervals, result.splits);
  return { result, timings: ctx.smooth ? closeShortGaps(timed) : timed, chain: null };
}

/** Aligns one job. Background vocals pass the chain on untouched, so lines anchor only on lyrics. */
async function alignJob(plan: PlannedLine, ctx: LineContext, chain: AnchorChain | null): Promise<AlignedLine> {
  if (plan.track === "word") return alignLine(plan, ctx, chain);
  return { ...(await alignBackground(plan, ctx)), chain };
}

// -- Exports ------------------------------------------------------------------

export { alignJob, isAbortError };
