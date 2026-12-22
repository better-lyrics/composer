import { computeSyllableGroups } from "@braccato/insync/word-syllable-groups";
import type { WordTiming } from "@braccato/insync/word-timing";
import type { WordInterval } from "@/domain/alignment/words";

// Times the syllables of a word the user just split, from the model, without
// moving the word: only the boundaries inside it change.

// -- Types --------------------------------------------------------------------

/** First and last indices of joined pieces from one original block. */
type GroupRange = [number, number];

// -- Functions ----------------------------------------------------------------

function newSyllableGroups(before: readonly WordTiming[] | undefined, after: readonly WordTiming[]): GroupRange[] {
  // The first piece keeps the original ID even when shared timing rounds its start.
  const originalIds = new Set(before?.map((word) => word.id));
  const ranges: GroupRange[] = [];
  for (const { startIndex, endIndex } of computeSyllableGroups(after)) {
    let first = startIndex;
    for (let i = startIndex + 1; i <= endIndex; i++) {
      if (!originalIds.has(after[i].id)) continue;
      if (i - first > 1) ranges.push([first, i - 1]);
      first = i;
    }
    if (first < endIndex) ranges.push([first, endIndex]);
  }
  return ranges;
}

/**
 * Moves each group's inner boundaries to where the model put them, as a share
 * of the model's span for the whole word mapped onto the user's span, so the
 * word keeps its outer begin and end.
 */
function retimeInnerBoundaries(
  words: readonly WordTiming[],
  groups: readonly GroupRange[],
  model: readonly WordInterval[],
): WordTiming[] {
  const out = words.map((word) => ({ ...word }));
  for (const [first, last] of groups) {
    const modelBegin = model[first].begin;
    const modelSpan = model[last].end - modelBegin;
    const begin = words[first].begin;
    const span = words[last].end - begin;
    if (modelSpan <= 0 || span <= 0) continue;
    for (let k = first; k < last; k++) {
      const at = begin + (span * (model[k].end - modelBegin)) / modelSpan;
      out[k].end = at;
      out[k + 1].begin = at;
    }
  }
  return out;
}

// -- Exports ------------------------------------------------------------------

export type { GroupRange };
export { newSyllableGroups, retimeInnerBoundaries };
