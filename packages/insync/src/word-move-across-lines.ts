import { type BackgroundSeparator, type BarePair, barePair, framedPair, isOneGroup } from "./background-vocal-brackets";
import type { TimeRange } from "./group-shared-timing";
import { manualBackgroundWordEdit } from "./line-lane-word-edits";
import { drawnSyllables } from "./line-drawn-track";
import type { LineUpdate, LyricLine, Syllable } from "./line";
import { isLineSynced } from "./line-predicates";
import { trackText } from "./line-text";
import { backgroundTrack, isSpanTimed, trackRole, untimedSyllablesOf } from "./line-track";
import { mainTimingEdit, withBackgroundTrack, withTrackSyllables } from "./line-track-writes";
import { mergeWordsIntoTrack } from "./word-merge-track";
import { linesLeavingTheirTemplate } from "./word-move-template-detach";
import { boundsOverlap } from "./word-overlap";
import type { WordTiming } from "./word-timing";
import { resolveOverlapsForward, trimTrailingSpaceFromLast } from "./word-spaces";

// -- Types --------------------------------------------------------------------

type WordTrackKind = "word" | "bg";

interface WordMove {
  sourceLineId: string;
  sourceWordIndex: number;
  sourceTrack: WordTrackKind;
  targetLineId: string;
  targetTrack: WordTrackKind;
  word: WordTiming;
}

type MoveRejectReason = "line-synced-target" | "line-synced-source" | "overlap";

// `detachedIds` are group lines a move to or from another instance made their instance's own.
type MoveResult = { ok: true; updates: LineUpdate[]; detachedIds: string[] } | { ok: false; reject: MoveRejectReason };

interface SourceRemovals {
  word: Set<number>;
  bg: Set<number>;
}

interface TargetInserts {
  word: WordTiming[];
  bg: WordTiming[];
}

// -- Validation ---------------------------------------------------------------

function validateMoves(moves: WordMove[], linesById: Map<string, LyricLine>, splitChar: string): MoveResult | null {
  for (const move of moves) {
    const source = linesById.get(move.sourceLineId);
    const target = linesById.get(move.targetLineId);
    if (!source || !target) return { ok: false, reject: "overlap" };
    if (move.targetTrack === "word" && isLineSynced(target) && target.id !== source.id) {
      return { ok: false, reject: "line-synced-target" };
    }
    for (const existing of drawnSyllables(target, trackRole(move.targetTrack), splitChar)) {
      if (boundsOverlap(move.word, existing)) return { ok: false, reject: "overlap" };
    }
  }
  return null;
}

function detectIncomingSelfOverlap(moves: WordMove[]): MoveResult | null {
  const incomingByTarget = new Map<string, WordTiming[]>();
  for (const move of moves) {
    const key = `${move.targetLineId}:${move.targetTrack}`;
    const arr = incomingByTarget.get(key) ?? [];
    arr.push(move.word);
    incomingByTarget.set(key, arr);
  }
  for (const arr of incomingByTarget.values()) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        if (boundsOverlap(arr[i], arr[j])) return { ok: false, reject: "overlap" };
      }
    }
  }
  return null;
}

// -- Plan -> Updates ----------------------------------------------------------

function planRemovals(moves: WordMove[]): Map<string, SourceRemovals> {
  const removeByLine = new Map<string, SourceRemovals>();
  for (const move of moves) {
    const entry = removeByLine.get(move.sourceLineId) ?? { word: new Set<number>(), bg: new Set<number>() };
    if (move.sourceTrack === "word") entry.word.add(move.sourceWordIndex);
    else entry.bg.add(move.sourceWordIndex);
    removeByLine.set(move.sourceLineId, entry);
  }
  return removeByLine;
}

function planInserts(moves: WordMove[]): Map<string, TargetInserts> {
  const insertByLine = new Map<string, TargetInserts>();
  for (const move of moves) {
    const entry = insertByLine.get(move.targetLineId) ?? { word: [], bg: [] };
    if (move.targetTrack === "word") entry.word.push(move.word);
    else entry.bg.push(move.word);
    insertByLine.set(move.targetLineId, entry);
  }
  return insertByLine;
}

// A background that reads as one pair keeps the pair around the syllables it keeps, and its words move out bare.
function framedBackground(
  line: LyricLine,
  splitChar: string,
  separator: BackgroundSeparator,
): BarePair<Syllable> | undefined {
  const background = backgroundTrack(line);
  if (!background || isSpanTimed(background)) return undefined;
  if (!isOneGroup(trackText(background, splitChar).trim())) return undefined;
  return barePair(background.syllables, separator);
}

function withBareWords(
  moves: WordMove[],
  linesById: Map<string, LyricLine>,
  splitChar: string,
  separator: BackgroundSeparator,
): WordMove[] {
  return moves.map((move) => {
    const source = linesById.get(move.sourceLineId);
    const pair = move.sourceTrack === "bg" && source ? framedBackground(source, splitChar, separator) : undefined;
    const sourceWord = pair?.syllables[move.sourceWordIndex];
    return sourceWord ? { ...move, word: { ...move.word, text: sourceWord.text } } : move;
  });
}

// Framed background words landing on a line with no background keep one pair there, as extraction would write it.
function incomingPairs(
  moves: WordMove[],
  linesById: Map<string, LyricLine>,
  splitChar: string,
  separator: BackgroundSeparator,
): Map<string, BarePair<Syllable>> {
  const sourcesByTarget = new Map<string, Set<string>>();
  for (const move of moves) {
    if (move.sourceTrack !== "bg" || move.targetTrack !== "bg") continue;
    sourcesByTarget.set(
      move.targetLineId,
      (sourcesByTarget.get(move.targetLineId) ?? new Set()).add(move.sourceLineId),
    );
  }
  const pairs = new Map<string, BarePair<Syllable>>();
  for (const [targetId, sourceIds] of sourcesByTarget) {
    const sourcePairs = [...sourceIds].flatMap((id) => {
      const source = linesById.get(id);
      const pair = source && framedBackground(source, splitChar, separator);
      return pair ? [pair] : [];
    });
    if (sourcePairs.length === 0) continue;
    // With the comma setting, each source pair is its own part on the shared lane.
    const sourceEnds =
      separator === "comma" ? sourcePairs.slice(0, -1).flatMap((pair) => pair.syllables.at(-1)?.id ?? []) : [];
    pairs.set(targetId, {
      syllables: sourcePairs.flatMap((pair) => pair.syllables),
      partEnds: new Set([...sourcePairs.flatMap((pair) => [...pair.partEnds]), ...sourceEnds]),
    });
  }
  return pairs;
}

function withBackgroundSyllables(line: LyricLine, syllables: (track: readonly Syllable[]) => Syllable[]): LyricLine {
  const background = backgroundTrack(line);
  return background ? withBackgroundTrack(line, withTrackSyllables(background, syllables(background.syllables))) : line;
}

function framedBackgroundEdit(
  line: LyricLine,
  updates: Partial<LyricLine>,
  pair: BarePair<Syllable>,
  moved: ReadonlySet<string>,
) {
  if (!updates.tracks) return updates;
  const framed = withBackgroundSyllables({ ...line, ...updates }, (syllables) => framedPair(syllables, pair, moved));
  return { ...updates, tracks: framed.tracks };
}

function nonEmpty(words: WordTiming[]): WordTiming[] | undefined {
  return words.length > 0 ? words : undefined;
}

function lineUpdateFor(
  original: LyricLine,
  removals: SourceRemovals | undefined,
  inserts: TargetInserts | undefined,
  rangeEnd: number,
  splitChar: string,
  pair: BarePair<Syllable> | undefined,
  ownPair: boolean,
): Partial<LyricLine> | null {
  const line = pair && ownPair ? withBackgroundSyllables(original, () => pair.syllables) : original;
  let words = nonEmpty(drawnSyllables(line, "main", splitChar));
  let backgroundWords = nonEmpty(drawnSyllables(line, "bg", splitChar));
  let mainChanged = false;
  let bgChanged = false;
  if (removals?.word.size && words) {
    words = trimTrailingSpaceFromLast(words.filter((_, i) => !removals.word.has(i)));
    mainChanged = true;
  }
  if (removals?.bg.size && backgroundWords) {
    backgroundWords = trimTrailingSpaceFromLast(backgroundWords.filter((_, i) => !removals.bg.has(i)));
    bgChanged = true;
  }
  if (inserts?.word.length) {
    words = resolveOverlapsForward(
      mergeWordsIntoTrack(words ?? [], inserts.word, untimedSyllablesOf(line, "main")),
      rangeEnd,
    );
    mainChanged = true;
  }
  if (inserts?.bg.length) {
    backgroundWords = resolveOverlapsForward(
      mergeWordsIntoTrack(backgroundWords ?? [], inserts.bg, untimedSyllablesOf(line, "bg")),
      rangeEnd,
    );
    bgChanged = true;
  }

  let updates: Partial<LyricLine> = {};
  if (mainChanged) {
    const mainEdit = mainTimingEdit(line, words ?? []);
    if (!mainEdit) return null;
    updates = mainEdit;
  }
  if (bgChanged) updates = manualBackgroundWordEdit(line, backgroundWords ?? [], splitChar, updates);
  const moved = new Set(inserts?.bg.map((word) => word.id));
  return pair ? framedBackgroundEdit(line, updates, pair, moved) : updates;
}

// -- Entry point --------------------------------------------------------------

function applyWordMoveAcrossLines(
  lines: readonly LyricLine[],
  moves: WordMove[],
  rangeOf: (line: LyricLine) => TimeRange,
  splitChar: string,
  separator: BackgroundSeparator,
): MoveResult {
  if (moves.length === 0) return { ok: true, updates: [], detachedIds: [] };

  const linesById = new Map<string, LyricLine>();
  for (const line of lines) linesById.set(line.id, line);

  const validation = validateMoves(moves, linesById, splitChar);
  if (validation) return validation;
  const selfOverlap = detectIncomingSelfOverlap(moves);
  if (selfOverlap) return selfOverlap;

  const leaving = linesLeavingTheirTemplate(lines, moves, linesById);
  const removeByLine = planRemovals(moves);
  const insertByLine = planInserts(withBareWords(moves, linesById, splitChar, separator));
  const pairsByTarget = incomingPairs(moves, linesById, splitChar, separator);
  const pairOf = (line: LyricLine, touchesBackground: boolean) => {
    const own = touchesBackground ? framedBackground(line, splitChar, separator) : undefined;
    if (own) return { pair: own, ownPair: true };
    return { pair: backgroundTrack(line)?.syllables.length ? undefined : pairsByTarget.get(line.id), ownPair: false };
  };

  const updates: LineUpdate[] = [];
  for (const line of lines) {
    const removals = removeByLine.get(line.id);
    const inserts = insertByLine.get(line.id);
    if (!removals && !inserts) {
      if (leaving.has(line.id)) updates.push({ id: line.id, updates: { detached: true } });
      continue;
    }
    const { pair, ownPair } = pairOf(line, Boolean(removals?.bg.size || inserts?.bg.length));
    const lineUpdates = lineUpdateFor(line, removals, inserts, rangeOf(line).max, splitChar, pair, ownPair);
    if (!lineUpdates) return { ok: false, reject: "line-synced-source" };
    if (Object.keys(lineUpdates).length === 0) continue;
    updates.push({ id: line.id, updates: leaving.has(line.id) ? { ...lineUpdates, detached: true } : lineUpdates });
  }

  return { ok: true, updates, detachedIds: updates.flatMap((update) => (leaving.has(update.id) ? [update.id] : [])) };
}

// -- Exports ------------------------------------------------------------------

export type { MoveRejectReason, WordMove };
export { applyWordMoveAcrossLines };
