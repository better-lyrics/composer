import { newWordId } from "./word-id";
import { letterSlots } from "./word-letter-slots";
import { type TextPart, textParts } from "./word-text-parts";
import type { WordTiming } from "./word-timing";

// -- Functions ----------------------------------------------------------------

// A word typed on the Timeline keeps the spaces typed into it, as 3.x did; only a split mark makes a boundary.
function markParts(text: string, splitChar: string): TextPart[] {
  const pieces = text
    .split(splitChar)
    .map((piece) => piece.trim())
    .filter((piece) => piece.length > 0);
  return pieces.map((piece, index) => ({ text: piece, sep: "", joinsNext: index < pieces.length - 1 }));
}

// A syllable's text holds no split mark, so it reads back as Edit shows it: one typed or split into a syllable becomes
// a boundary there, and the syllable's time is shared by its letters. A space does the same unless the word keeps it.
function withTypedBoundaries(
  words: readonly WordTiming[],
  splitChar: string,
  { spaceEndsWord = true } = {},
): WordTiming[] {
  const bounded: WordTiming[] = [];
  for (const word of words) {
    const parts = spaceEndsWord ? textParts(word.text, splitChar) : markParts(word.text, splitChar);
    if (parts.length === 0 || (parts.length === 1 && parts[0].text === word.text)) {
      bounded.push(word);
      continue;
    }
    const previous = bounded.at(-1);
    if (previous && word.text.trimStart() !== word.text)
      bounded[bounded.length - 1] = { ...previous, sep: previous.sep || " ", joinsNext: false };
    const slots = letterSlots(
      parts.map((part) => part.text.length),
      word.begin,
      word.end,
    );
    parts.forEach((part, index) => {
      const last = index === parts.length - 1;
      bounded.push({
        ...word,
        id: index === 0 ? word.id : newWordId(),
        text: part.text,
        sep: last ? part.sep || word.sep : part.sep,
        joinsNext: last ? !part.sep && word.joinsNext : part.joinsNext,
        ...slots[index],
      });
    });
  }
  return bounded;
}

// -- Exports ------------------------------------------------------------------

export { withTypedBoundaries };
