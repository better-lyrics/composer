import { withFreeIds } from "./word-id";
import { endedWord } from "./word-syllable-groups";
import type { WordTiming } from "./word-timing";
import { trimTrailingSpaceFromLast } from "./word-spaces";

// -- Types --------------------------------------------------------------------

interface TaggedWord {
  word: WordTiming;
  isIncoming: boolean;
}

interface MergeOptions {
  // Keeps every joined word on both sides in one piece; the caller re-times the result into order.
  keepWordsWhole?: boolean;
}

// -- Functions ----------------------------------------------------------------

function beginsInGap(others: readonly WordTiming[], before: WordTiming, after: WordTiming): boolean {
  return others.some((other) => other.begin >= before.end && other.begin < after.begin);
}

// A joined group moves as one unit so overlapping syllables stay together, but it breaks where one of
// `others` begins in a gap between two of its syllables, so the track stays in time order.
function joinedUnits(words: WordTiming[], isIncoming: boolean, others: readonly WordTiming[]): TaggedWord[][] {
  const units: TaggedWord[][] = [];
  words.forEach((word, index) => {
    const previous = words[index - 1];
    const sameUnit = index > 0 && previous.joinsNext && !beginsInGap(others, previous, word);
    if (sameUnit) units[units.length - 1].push({ word, isIncoming });
    else units.push([{ word, isIncoming }]);
  });
  return units;
}

// Merges incoming words into an existing word track in time order. Incoming words keep their own
// internal structure, and every seam between existing and incoming content, or any join whose
// syllable no longer follows it, becomes a word boundary.
// `untimed` are the track's untimed syllables, whose ids incoming words must not take either.
function mergeWordsIntoTrack(
  existing: WordTiming[],
  incoming: WordTiming[],
  untimed: readonly { id: string }[] = [],
  { keepWordsWhole = false }: MergeOptions = {},
): WordTiming[] {
  if (incoming.length === 0) return existing;

  const freshIncoming = withFreeIds(incoming, [...existing, ...untimed]);
  const successor = new Map<WordTiming, WordTiming>();
  for (const words of [existing, freshIncoming]) words.forEach((word, i) => successor.set(word, words[i + 1]));
  const existingUnits = keepWordsWhole
    ? joinedUnits(existing, false, [])
    : existing.map((word): TaggedWord[] => [{ word, isIncoming: false }]);
  const tagged = [...existingUnits, ...joinedUnits(freshIncoming, true, keepWordsWhole ? [] : existing)]
    .sort((a, b) => a[0].word.begin - b[0].word.begin)
    .flat();

  const spaced = tagged.map((tag, index) => {
    const next = tagged[index + 1];
    if (!next) return tag.word;
    const seam = next.isIncoming !== tag.isIncoming;
    const brokenJoin = tag.word.joinsNext && successor.get(tag.word) !== next.word;
    return seam || brokenJoin ? endedWord(tag.word) : tag.word;
  });

  return trimTrailingSpaceFromLast(spaced);
}

// -- Exports ------------------------------------------------------------------

export { mergeWordsIntoTrack };
