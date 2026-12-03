import type { LanguagePieces } from "./language";
import { timedPrefixText } from "./language-align";
import { lineTransliteration } from "./language-line-languages";
import { slicedPieces, trackPieces } from "./language-pieces";
import { withConfirmedPieces } from "./language-review";
import {
  leadingUntimedSeparator,
  normalizeTransliterationForEditing,
  splitTransliterationAtBoundaries,
} from "./language-transliteration-format";
import type { LyricLine } from "./line";
import { backgroundText, lineText } from "./line-text";
import { roleWords } from "./line-track";
import type { WordTiming } from "./word-timing";

// -- Types --------------------------------------------------------------------

type SliceAlignment = { pieces: LanguagePieces | undefined } | { error: string };
type LinePart = "main" | "background";

// -- Helpers ------------------------------------------------------------------

function contentPositions(value: string): number[] {
  const positions: number[] = [];
  for (let index = 0; index < value.length; index++) {
    if (!leadingUntimedSeparator(value[index])) positions.push(index);
  }
  return positions;
}

function compact(value: string): string {
  return contentPositions(value)
    .map((index) => value[index])
    .join("");
}

// -- Functions ----------------------------------------------------------------

/**
 * The Align modal's split points, given as one reading slice per timed
 * syllable instead of clicks. Spaces and dashes are separators, never content,
 * so the slices only have to spell the reading in order.
 */
function alignTransliterationToSlices(
  words: readonly WordTiming[],
  rawText: string,
  slices: string[],
  pieces?: LanguagePieces,
): SliceAlignment {
  if (slices.length !== words.length) {
    return { error: `Expected ${words.length} slices, one per timed syllable, got ${slices.length}.` };
  }
  const text = normalizeTransliterationForEditing(rawText);
  const positions = contentPositions(text);
  const compactSlices = slices.map(compact);
  const emptyIndex = compactSlices.findIndex((slice) => !slice);
  if (emptyIndex >= 0) {
    return { error: `Slice ${emptyIndex + 1} is empty. Every timed syllable needs part of the reading.` };
  }
  if (compactSlices.join("") !== compact(text)) {
    return { error: `The slices must spell the reading "${text}" in order, ignoring spaces and dashes.` };
  }
  const boundaries: number[] = [];
  let consumed = 0;
  for (const slice of compactSlices.slice(0, -1)) {
    consumed += slice.length;
    boundaries.push(positions[consumed]);
  }
  return { pieces: slicedPieces(words, splitTransliterationAtBoundaries(text, boundaries), pieces) };
}

/** Line updates that save slices the way the Align modal saves split points: mapped and confirmed. */
function alignLineToSlices(
  line: LyricLine,
  part: LinePart,
  slices: string[],
  splitChar: string,
): { updates: Pick<LyricLine, "languages"> } | { error: string } {
  const side = part === "main" ? "main" : "bg";
  const words = roleWords(line, side);
  const reading = lineTransliteration(line)?.[side]?.text;
  if (!reading?.trim()) return { error: `This line has no ${part} transliteration to align.` };
  if (!words?.length) return { error: `This line's ${part} lyrics have no timed syllables.` };
  const source = side === "main" ? lineText(line, splitChar) : (backgroundText(line, splitChar) ?? "");
  const pieces = trackPieces(line, side);
  const result = alignTransliterationToSlices(words, timedPrefixText(source, words, reading), slices, pieces);
  if ("error" in result) return result;
  const field = side === "main" ? "words" : "backgroundWords";
  return { updates: withConfirmedPieces(line, field, result.pieces, splitChar) };
}

// -- Exports ------------------------------------------------------------------

export { alignLineToSlices, alignTransliterationToSlices };
