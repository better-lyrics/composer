import { type BackgroundSeparator, type BarePair, barePair, framedPair, isOneGroup } from "./background-vocal-brackets";
import type { TimeRange } from "./group-shared-timing";
import { manualBackgroundWordEdit } from "./line-lane-word-edits";
import { drawnSyllables } from "./line-drawn-track";
import type { LineUpdate, LyricLine, Syllable, TrackRole } from "./line";
import { isLineSynced } from "./line-predicates";
import { trackText } from "./line-text";
import { backgroundTrack, isSpanTimed, trackOf, trackRole, untimedSyllablesOf } from "./line-track";
import { mainTimingEdit, withRoleTrack, withTrackSyllables } from "./line-track-writes";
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

// A lane that reads as one pair keeps the pair around the syllables it keeps, and its words move out bare.
function framedTrack(
  line: LyricLine,
  role: TrackRole,
  splitChar: string,
  separator: BackgroundSeparator,
): BarePair<Syllable> | undefined {
  const track = trackOf(line, role);
  if (!track || isSpanTimed(track)) return undefined;
  if (!isOneGroup(trackText(track, splitChar).trim())) return undefined;
  return barePair(track.syllables, separator);
}

function withBareWords(
  moves: WordMove[],
  linesById: Map<string, LyricLine>,
  splitChar: string,
  separator: BackgroundSeparator,
): WordMove[] {
  return moves.map((move) => {
    const source = linesById.get(move.sourceLineId);
    const pair = source && framedTrack(source, trackRole(move.sourceTrack), splitChar, separator);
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
  const sourcesByTarget = new Map<string, Map<string, WordMove>>();
  for (const move of moves) {
    if (move.targetTrack !== "bg") continue;
    const sources = sourcesByTarget.get(move.targetLineId) ?? new Map<string, WordMove>();
    sourcesByTarget.set(move.targetLineId, sources.set(`${move.sourceLineId}\u0000${move.sourceTrack}`, move));
  }
  const pairs = new Map<string, BarePair<Syllable>>();
  for (const [targetId, sources] of sourcesByTarget) {
    const sourcePairs = [...sources.values()].flatMap(({ sourceLineId, sourceTrack }) => {
      const source = linesById.get(sourceLineId);
      const pair = source && framedTrack(source, trackRole(sourceTrack), splitChar, separator);
      return pair ? [pair] : [];
    });
    if (sourcePairs.length === 0) continue;
    const sourceEnds =
      separator === "comma" ? sourcePairs.slice(0, -1).flatMap((pair) => pair.syllables.at(-1)?.id ?? []) : [];
    pairs.set(targetId, {
      syllables: sourcePairs.flatMap((pair) => pair.syllables),
      partEnds: new Set([...sourcePairs.flatMap((pair) => [...pair.partEnds]), ...sourceEnds]),
    });
  }
  return pairs;
}

function withRoleSyllables(
  line: LyricLine,
  role: TrackRole,
  syllables: (track: readonly Syllable[]) => Syllable[],
): LyricLine {
  if (!trackOf(line, role)) return line;
  return withRoleTrack(line, role, (track) => withTrackSyllables(track, syllables(track.syllables)));
}

function framedEdit(
  line: LyricLine,
  updates: Partial<LyricLine>,
  role: TrackRole,
  pair: BarePair<Syllable>,
  moved: ReadonlySet<string>,
) {
  if (!updates.tracks) return updates;
  const framed = withRoleSyllables({ ...line, ...updates }, role, (syllables) => framedPair(syllables, pair, moved));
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
  mainPair: BarePair<Syllable> | undefined,
): Partial<LyricLine> | null {
  const bareMain = mainPair ? withRoleSyllables(original, "main", () => mainPair.syllables) : original;
  const line = pair && ownPair ? withRoleSyllables(bareMain, "bg", () => pair.syllables) : bareMain;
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
      mergeWordsIntoTrack(words ?? [], inserts.word, untimedSyllablesOf(line, "main"), { keepWordsWhole: true }),
      rangeEnd,
    );
    mainChanged = true;
  }
  if (inserts?.bg.length) {
    backgroundWords = resolveOverlapsForward(
      mergeWordsIntoTrack(backgroundWords ?? [], inserts.bg, untimedSyllablesOf(line, "bg"), { keepWordsWhole: true }),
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
  if (mainPair) updates = framedEdit(line, updates, "main", mainPair, new Set(inserts?.word.map((word) => word.id)));
  const moved = new Set(inserts?.bg.map((word) => word.id));
  return pair ? framedEdit(line, updates, "bg", pair, moved) : updates;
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
    const own = touchesBackground ? framedTrack(line, "bg", splitChar, separator) : undefined;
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
    const mainPair = removals?.word.size ? framedTrack(line, "main", splitChar, separator) : undefined;
    const rangeEnd = rangeOf(line).max;
    const lineUpdates = lineUpdateFor(line, removals, inserts, rangeEnd, splitChar, pair, ownPair, mainPair);
    if (!lineUpdates) return { ok: false, reject: "line-synced-source" };
    if (Object.keys(lineUpdates).length === 0) continue;
    updates.push({ id: line.id, updates: leaving.has(line.id) ? { ...lineUpdates, detached: true } : lineUpdates });
  }

  return { ok: true, updates, detachedIds: updates.flatMap((update) => (leaving.has(update.id) ? [update.id] : [])) };
}

// -- Exports ------------------------------------------------------------------

export type { MoveRejectReason, WordMove };
export { applyWordMoveAcrossLines };
