import { splitTrailingWhitespace } from "./from-words";
import { wordFromSpaced } from "./word-spaced-words";
import type { WordTiming } from "./word-timing";

// -- Types --------------------------------------------------------------------

type PairSyllable = Pick<WordTiming, "id" | "text" | "sep" | "joinsNext">;

// `partEnds` are the syllables that ended a part, before the separator marks came off.
interface BarePair<S extends PairSyllable> {
  syllables: S[];
  partEnds: ReadonlySet<string>;
}

// -- Trailing space accessors -------------------------------------------------

function stripTrailingSpace(s: string): string {
  return s.replace(/ +$/, "");
}

function trailingSpaceOf(s: string): string {
  const m = s.match(/ +$/);
  return m ? m[0] : "";
}

// -- Word-list bracket wrapping -----------------------------------------------

function bracketWordList<S extends PairSyllable>(words: S[]): S[] {
  if (words.length === 0) return words;
  if (words.length === 1) {
    const only = words[0];
    const spaced = only.text + only.sep;
    return [{ ...only, ...splitTrailingWhitespace(`(${stripTrailingSpace(spaced)})${trailingSpaceOf(spaced)}`) }];
  }
  const first = words[0];
  const last = words[words.length - 1];
  const lastSpaced = last.text + last.sep;
  const out = [...words];
  out[0] = { ...first, text: `(${first.text}` };
  out[out.length - 1] = {
    ...last,
    ...splitTrailingWhitespace(`${stripTrailingSpace(lastSpaced)})${trailingSpaceOf(lastSpaced)}`),
  };
  return out;
}

// The inverse of `bracketWordList`: the words of one pair without the pair's own brackets.
function unbracketWordList<S extends PairSyllable>(words: readonly S[]): S[] {
  if (words.length === 0) return [...words];
  const out = [...words];
  out[0] = { ...out[0], text: out[0].text.replace(/^\(/, "") };
  const last = out[out.length - 1];
  out[out.length - 1] = { ...last, text: last.text.replace(/\)$/, "") };
  return out;
}

// -- Separators ---------------------------------------------------------------

type BackgroundSeparator = "space" | "comma";

interface BracketJoin {
  preserveBrackets: boolean;
  separator: BackgroundSeparator;
}

const SEPARATOR_MARK: Record<BackgroundSeparator, string> = { space: "", comma: "," };

// A part that already ends in the mark is not given a second one.
function joinExtractedParts(parts: readonly string[], separator: BackgroundSeparator): string {
  return parts.reduce((joined, part, index) => (index === 0 ? part : `${withMark(joined, separator)} ${part}`), "");
}

function withMark(text: string, separator: BackgroundSeparator): string {
  const mark = SEPARATOR_MARK[separator];
  return text.trimEnd().endsWith(mark) ? text.trimEnd() : `${text}${mark}`;
}

// -- Groups -------------------------------------------------------------------

// Where each top-level `(...)` group of a token starts and ends; null when the token is not groups apart by spaces.
function bracketGroups(token: string): [number, number][] | null {
  const groups: [number, number][] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < token.length; index++) {
    const char = token[index];
    if (depth === 0 && char !== "(") {
      if (char.trim()) return null;
      continue;
    }
    if (char === "(") {
      if (depth === 0) start = index;
      depth++;
    } else if (char === ")") {
      depth--;
      if (depth === 0) groups.push([start, index + 1]);
    }
  }
  return depth === 0 && groups.length > 0 ? groups : null;
}

// A token that reads as exactly one `(...)` group, so typing never stores unbalanced brackets in a background.
function isOneGroup(token: string): boolean {
  const groups = bracketGroups(token);
  return groups?.length === 1 && groups[0][0] === 0 && groups[0][1] === token.length;
}

// -- One pair -----------------------------------------------------------------

const COMMA = SEPARATOR_MARK.comma;

// One pair's syllables without its brackets or, with the comma separator, the commas between its parts.
function barePair<S extends PairSyllable>(syllables: readonly S[], separator: BackgroundSeparator): BarePair<S> {
  const unbracketed = unbracketWordList(syllables);
  if (separator === "space") return { syllables: unbracketed, partEnds: new Set() };
  const endsPart = (syllable: S, index: number) =>
    index < unbracketed.length - 1 && !syllable.joinsNext && syllable.text.endsWith(COMMA);
  const partEnds = new Set(unbracketed.filter(endsPart).map((syllable) => syllable.id));
  const bare = unbracketed.map((syllable) =>
    partEnds.has(syllable.id) ? { ...syllable, text: syllable.text.slice(0, -COMMA.length) } : syllable,
  );
  return { syllables: bare, partEnds };
}

// The kept syllable that ends a part once the part's last syllable has gone.
function partHeir(pair: BarePair<PairSyllable>, index: number, kept: ReadonlySet<string>): string | undefined {
  for (let before = index - 1; before >= 0; before--) {
    const { id } = pair.syllables[before];
    if (pair.partEnds.has(id)) return undefined;
    if (kept.has(id)) return id;
  }
  return undefined;
}

// For each moved syllable, the settled syllable it follows in `order`.
function settledBefore(order: readonly PairSyllable[], moved: ReadonlySet<string>, settled: ReadonlySet<string>) {
  const before = new Map<string, string | undefined>();
  let last: string | undefined;
  for (const { id } of order) {
    if (moved.has(id)) before.set(id, last);
    else if (settled.has(id)) last = id;
  }
  return before;
}

// Moved syllables of the pair that no longer follow the settled syllable they followed in it.
function displacedSyllables(
  syllables: readonly PairSyllable[],
  pair: BarePair<PairSyllable>,
  moved: ReadonlySet<string>,
): Set<string> {
  const own = new Set(pair.syllables.map((syllable) => syllable.id));
  const settled = new Set(syllables.flatMap(({ id }) => (own.has(id) && !moved.has(id) ? [id] : [])));
  const was = settledBefore(pair.syllables, moved, settled);
  const now = settledBefore(syllables, moved, settled);
  return new Set([...now].flatMap(([id, before]) => (was.has(id) && was.get(id) !== before ? [id] : [])));
}

// The inverse of `barePair`: syllables new to a comma-joined pair, or moved within it, are a part of their own.
function framedPair<S extends PairSyllable>(
  syllables: readonly S[],
  pair: BarePair<PairSyllable>,
  moved: ReadonlySet<string>,
): S[] {
  const displaced = displacedSyllables(syllables, pair, moved);
  const own = new Set(pair.syllables.flatMap(({ id }) => (displaced.has(id) ? [] : [id])));
  const kept = new Set(syllables.flatMap(({ id }) => (displaced.has(id) ? [] : [id])));
  const partEnds = new Set([...pair.partEnds].filter((id) => kept.has(id)));
  pair.syllables.forEach(({ id }, index) => {
    const heir = pair.partEnds.has(id) && !kept.has(id) ? partHeir(pair, index, kept) : undefined;
    if (heir) partEnds.add(heir);
  });
  const joinsByComma = pair.partEnds.size > 0;
  const marked = syllables.map((syllable, index) => {
    const next = syllables[index + 1];
    const seam = joinsByComma && next !== undefined && own.has(syllable.id) !== own.has(next.id);
    const endsPart = next !== undefined && !syllable.joinsNext && (partEnds.has(syllable.id) || seam);
    return endsPart ? { ...syllable, text: withMark(syllable.text, "comma"), sep: syllable.sep || " " } : syllable;
  });
  return bracketWordList(marked);
}

// -- Parts --------------------------------------------------------------------

function hasBalancedBrackets(text: string): boolean {
  let depth = 0;
  for (const char of text) {
    if (char === "(") depth++;
    else if (char === ")" && --depth < 0) return false;
  }
  return depth === 0;
}

const hasBalancedPairs = (text: string) => text.includes("(") && hasBalancedBrackets(text);

const isBracket = (char: string) => char === "(" || char === ")";

// The parts a background already holds: each pair's content, nested ones too, and the bare text between pairs, in
// order. Unbalanced text, or text with no pair, is one part as it is.
function backgroundParts(text: string): string[] {
  if (!hasBalancedPairs(text)) return text ? [text] : [];
  const parts: string[] = [];
  let current = "";
  for (const char of text) {
    if (!isBracket(char)) {
      current += char;
      continue;
    }
    if (current.trim()) parts.push(current.trim());
    current = "";
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

// The word-level twin of `backgroundParts`: every bracket comes off, and each part but the last ends in the mark.
function wordsAsParts(words: readonly WordTiming[], separator: BackgroundSeparator): WordTiming[] {
  if (!hasBalancedPairs(words.map((word) => word.text + word.sep).join(""))) return [...words];
  return words.map((word, index) => {
    const text = [...word.text].filter((char) => !isBracket(char)).join("");
    const next = words[index + 1];
    const endsPart = next !== undefined && text !== "" && (word.text.includes(")") || next.text.startsWith("("));
    return { ...word, text: endsPart ? withMark(text, separator) : text };
  });
}

// A background holding pairs that extraction writes differently: as one pair, or without brackets when none are kept.
function needsOnePair(text: string, join: BracketJoin): boolean {
  const trimmed = text.trim();
  if (!hasBalancedPairs(trimmed) || backgroundParts(trimmed).length === 0) return false;
  return onePairText(trimmed, join) !== trimmed;
}

function onePairText(text: string, join: BracketJoin): string {
  return wrappedPair(joinExtractedParts(backgroundParts(text.trim()), join.separator), join);
}

const wrappedPair = (joined: string, join: BracketJoin) => (join.preserveBrackets ? `(${joined})` : joined);

// -- Joins --------------------------------------------------------------------

// A line's background is one pair: the parts it held, then each addition after the separator.
function joinBackgroundText(existing: string | undefined, addition: string, join: BracketJoin): string {
  return wrappedPair(joinExtractedParts([...backgroundParts(existing?.trim() ?? ""), addition], join.separator), join);
}

// The word-level twin of `joinBackgroundText`, so timed words spell the same text.
function joinBracketedCarriedWords(baseWords: WordTiming[], carried: WordTiming[], join: BracketJoin): WordTiming[] {
  const base = wordsAsParts(baseWords, join.separator);
  const added = wordsAsParts(carried, join.separator);
  const last = base.at(-1);
  if (last && added.length > 0) {
    const lastSpaced = last.text + last.sep;
    const text = `${withMark(stripTrailingSpace(lastSpaced), join.separator)}${trailingSpaceOf(lastSpaced) || " "}`;
    base[base.length - 1] = wordFromSpaced({ ...last, text, joinsNext: false });
  }
  const combined = [...base, ...added];
  return join.preserveBrackets ? bracketWordList(combined) : combined;
}

// Timed words that open a one-pair background whose untimed rest follows in the text, where the pair closes.
function withOpenPair(words: WordTiming[], join: BracketJoin, restStartsPart: boolean): WordTiming[] {
  const last = words.at(-1);
  if (!last) return words;
  const spaced = stripTrailingSpace(last.text + last.sep);
  const open = join.preserveBrackets && spaced.endsWith(")") ? spaced.slice(0, -1) : spaced;
  const ended = restStartsPart ? withMark(open, join.separator) : open;
  return words.with(-1, wordFromSpaced({ ...last, text: `${ended} `, joinsNext: false }));
}

// Timed words that open the one pair an untimed addition follows: their own pairs come off, the last ends in the mark.
function wordsOpeningPair(words: readonly WordTiming[], join: BracketJoin): WordTiming[] {
  const parts = wordsAsParts(words, join.separator);
  const last = parts.at(-1);
  if (!last) return parts;
  const ended = withMark(stripTrailingSpace(last.text + last.sep), join.separator);
  parts[parts.length - 1] = wordFromSpaced({ ...last, text: `${ended} `, joinsNext: false });
  if (join.preserveBrackets) parts[0] = { ...parts[0], text: `(${parts[0].text}` };
  return parts;
}

// -- Exports ------------------------------------------------------------------

export type { BackgroundSeparator, BarePair, BracketJoin };
export {
  barePair,
  bracketGroups,
  bracketWordList,
  framedPair,
  hasBalancedBrackets,
  isOneGroup,
  joinBackgroundText,
  joinBracketedCarriedWords,
  joinExtractedParts,
  needsOnePair,
  onePairText,
  withOpenPair,
  wordsOpeningPair,
  backgroundParts,
};
