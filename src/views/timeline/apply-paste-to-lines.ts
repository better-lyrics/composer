import type { TimeRange } from "@braccato/insync/group-shared-timing";
import type { LanguagePiece } from "@braccato/insync/language";
import { withAddedPieces } from "@braccato/insync/language-pieces";
import type { LineTrack, LyricLine } from "@braccato/insync/line";
import { drawnSyllables } from "@braccato/insync/line-drawn-track";
import { manualBackgroundWordEdit } from "@braccato/insync/line-lane-word-edits";
import {
  backgroundTrack,
  isSpanTimed,
  mainTrack,
  timedSyllables,
  trackRole,
  untimedSyllablesOf,
  type WordTrack,
} from "@braccato/insync/line-track";
import {
  withBackgroundTrack,
  withEndedTrack,
  withMainTrack,
  withTrackSyllables,
} from "@braccato/insync/line-track-writes";
import { withNewId } from "@braccato/insync/word-id";
import { mergeWordsIntoTrack } from "@braccato/insync/word-merge-track";
import { boundsOverlap } from "@braccato/insync/word-overlap";
import type { WordTiming } from "@braccato/insync/word-timing";
import { getSplitCharacter } from "@/utils/split-character";
import type { ClipboardData, ClipboardEntry } from "@/views/timeline/selection-types";

// -- Types --------------------------------------------------------------------

interface PasteInput {
  lines: readonly LyricLine[];
  clipboard: ClipboardData;
  targetLineIndex: number;
  timeDelta: number;
  rangeOf: (line: LyricLine) => TimeRange;
}

interface LineUpdate {
  id: string;
  updates: Partial<LyricLine>;
}

// -- Functions ----------------------------------------------------------------

function clipboardInLane(clipboard: ClipboardData, lane: WordTrack): ClipboardData {
  const lanes = new Set(clipboard.entries.map((entry) => entry.trackType));
  if (lanes.size !== 1 || lanes.has(lane)) return clipboard;
  return { ...clipboard, entries: clipboard.entries.map((entry) => ({ ...entry, trackType: lane })) };
}

function pastedWordBounds(word: WordTiming, timeDelta: number, range: TimeRange): { begin: number; end: number } {
  return { begin: Math.max(range.min, word.begin + timeDelta), end: Math.min(range.max, word.end + timeDelta) };
}

function pasteOverlaps(
  clipboard: ClipboardData,
  targetLineIndex: number,
  timeDelta: number,
  lines: readonly LyricLine[],
  rangeOf: (line: LyricLine) => TimeRange,
): boolean {
  for (const entry of clipboard.entries) {
    const lineIdx = targetLineIndex + entry.lineOffset;
    if (lineIdx < 0 || lineIdx >= lines.length) return true;

    const pasted = pastedWordBounds(entry.word, timeDelta, rangeOf(lines[lineIdx]));
    if (pasted.end <= pasted.begin) return true;

    const existingWords = drawnSyllables(lines[lineIdx], trackRole(entry.trackType), getSplitCharacter());
    if (existingWords.some((existing) => boundsOverlap(pasted, existing))) return true;
  }
  return false;
}

// Pasted words replace the untimed lyrics they were copied to time; a line-synced track's one block stood for all of it.
function pastedTrack<T extends LineTrack>(track: T, words: readonly WordTiming[]): T {
  return withTrackSyllables(track, withEndedTrack(words));
}

function withoutUntimedBackground(line: LyricLine): LyricLine {
  const background = backgroundTrack(line);
  if (!background || isSpanTimed(background)) return line;
  return withBackgroundTrack(line, withTrackSyllables(background, timedSyllables(background)));
}

function applyPasteToLines({ lines, clipboard, targetLineIndex, timeDelta, rangeOf }: PasteInput): LineUpdate[] | null {
  const grouped = new Map<number, ClipboardEntry[]>();
  for (const entry of clipboard.entries) {
    const lineIdx = targetLineIndex + entry.lineOffset;
    if (lineIdx < 0 || lineIdx >= lines.length) return null;
    const arr = grouped.get(lineIdx) ?? [];
    arr.push(entry);
    grouped.set(lineIdx, arr);
  }

  const updates: LineUpdate[] = [];

  for (const [lineIdx, entries] of grouped) {
    const line = lines[lineIdx];
    const range = rangeOf(line);
    const newWords: WordTiming[] = [];
    const newBgWords: WordTiming[] = [];
    const mainPieces: Record<string, LanguagePiece> = {};
    const bgPieces: Record<string, LanguagePiece> = {};

    for (const entry of entries) {
      const newWord = withNewId({ ...entry.word, ...pastedWordBounds(entry.word, timeDelta, range) });
      if (entry.trackType === "word") newWords.push(newWord);
      else newBgWords.push(newWord);
      if (entry.piece) (entry.trackType === "word" ? mainPieces : bgPieces)[newWord.id] = entry.piece;
    }

    let lineUpdates: Partial<LyricLine> = {};
    if (newWords.length > 0) {
      const merged = mergeWordsIntoTrack(
        drawnSyllables(line, "main", getSplitCharacter()),
        newWords,
        untimedSyllablesOf(line, "main"),
      );
      lineUpdates = { tracks: withMainTrack(line, pastedTrack(mainTrack(line), merged)).tracks };
    }
    if (newBgWords.length > 0) {
      const merged = mergeWordsIntoTrack(
        drawnSyllables(line, "bg", getSplitCharacter()),
        newBgWords,
        untimedSyllablesOf(line, "bg"),
      );
      lineUpdates = manualBackgroundWordEdit(
        withoutUntimedBackground({ ...line, ...lineUpdates }),
        merged,
        getSplitCharacter(),
      );
    }

    const languages = withAddedPieces(withAddedPieces(line.languages, "main", mainPieces), "bg", bgPieces);
    if (languages !== line.languages) lineUpdates.languages = languages;

    updates.push({ id: line.id, updates: lineUpdates });
  }

  return updates;
}

// -- Exports ------------------------------------------------------------------

export { applyPasteToLines, clipboardInLane, pastedWordBounds, pasteOverlaps };
