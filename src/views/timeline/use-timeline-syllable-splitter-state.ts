import { isRefused } from "@braccato/insync/commands/outcome";
import { splitIdenticalSyllables } from "@braccato/insync/commands/word-edits";
import { splitWord } from "@braccato/insync/commands/word-structure";
import { findIdenticalWords } from "@braccato/insync/identical-word-matcher";
import type { LanguagePiece } from "@braccato/insync/language";
import type { PositionalPieces } from "@braccato/insync/language-pieces";
import {
  splitWordIntoWordsKeepingTransliteration,
  splitWordsKeepingTransliteration,
} from "@braccato/insync/language-reconcile-syllable-split";
import { splitTransliterationAtBoundaries } from "@braccato/insync/language-transliteration-format";
import type { SyllableAddress } from "@braccato/insync/selection-model";
import { resolveAddress } from "@braccato/insync/selection-resolve";
import { splitSyllablePieces, splitWordIntoSyllables } from "@braccato/insync/single-word-syllable-split";
import { splitSourceWord } from "@braccato/insync/word-clone";
import type { WordTiming } from "@braccato/insync/word-timing";
import { useCallback, useEffect, useMemo, useState } from "react";
import { noteGuideSignal } from "@/lib/guide-signals";
import { useAlignmentStore } from "@/stores/alignment";
import { livePlaybackTime } from "@/stores/audio";
import { useConfirm } from "@/stores/confirm-store";
import { useProjectStore } from "@/stores/project";
import { buildApplyToAllConfirmOptions } from "@/utils/apply-to-all-confirm-options";
import { getSplitCharacter } from "@/utils/split-character";
import { splitWordIntoWords } from "@/utils/word-split";

// -- Types --------------------------------------------------------------------

type SplitMode = "syllable" | "word";

interface SplitterTarget extends SyllableAddress {
  word: WordTiming;
  piece: LanguagePiece | undefined;
  mode: SplitMode;
}

interface UseTimelineSyllableSplitterStateParams {
  target: SplitterTarget | null;
  splitPoints: number[];
  transliterationSplitPoints?: number[];
  resetSplitPoints: () => void;
  closeModal: () => void;
}

interface UseTimelineSyllableSplitterStateResult {
  applyToAll: boolean;
  setApplyToAll: (next: boolean) => void;
  caseInsensitive: boolean;
  setCaseInsensitive: (next: boolean) => void;
  identicalCount: number;
  sourceText: string;
  confirmSplit: () => Promise<void>;
}

// -- Hook ---------------------------------------------------------------------

function useTimelineSyllableSplitterState({
  target,
  splitPoints,
  transliterationSplitPoints,
  resetSplitPoints,
  closeModal,
}: UseTimelineSyllableSplitterStateParams): UseTimelineSyllableSplitterStateResult {
  const initialDefaults = useProjectStore.getState().syllableSplitDefaults;
  const [applyToAll, setApplyToAll] = useState(initialDefaults.applyToAll);
  const [caseInsensitive, setCaseInsensitive] = useState(initialDefaults.caseInsensitive);

  const targetKey = target ? `${target.lineId}:${target.syllableId}:${target.type}` : null;

  useEffect(() => {
    if (!targetKey) return;
    const stored = useProjectStore.getState().syllableSplitDefaults;
    setApplyToAll(stored.applyToAll);
    setCaseInsensitive(stored.caseInsensitive);
  }, [targetKey]);

  const lines = useProjectStore((s) => s.lines);
  const confirm = useConfirm();

  const identicalCount = useMemo(() => {
    const source = target?.mode === "syllable" ? resolveAddress(lines, target, getSplitCharacter()) : null;
    if (!source) return 0;
    return findIdenticalWords(
      lines,
      { lineId: source.lineId, wordIndex: source.wordIndex, type: source.type },
      { caseInsensitive, excludeSource: true, splitPoints },
    ).length;
  }, [lines, target, caseInsensitive, splitPoints]);

  const sourceText = target?.word.text ?? "";

  const applySingleWordSplit = useCallback(() => {
    if (!target || splitPoints.length === 0) return;
    const { lineId, type, word, piece, mode } = target;
    const trimmedText = word.text;

    let newWords: WordTiming[];
    let newPieces: PositionalPieces | undefined;
    // A boundary placed at the playhead was set by ear, so the model doesn't move it.
    let placedByEar = false;

    if (mode === "word") {
      newWords = splitWordIntoWords(word, splitPoints);
    } else {
      const currentTime = livePlaybackTime();
      const playheadOnWord = currentTime > word.begin && currentTime < word.end;

      if (playheadOnWord && splitPoints.length === 1) {
        placedByEar = true;
        const partitions = [
          { text: trimmedText.slice(0, splitPoints[0]), begin: word.begin, end: currentTime },
          { text: trimmedText.slice(splitPoints[0]), begin: currentTime, end: word.end },
        ];
        newWords = splitSourceWord(word, partitions);
        if (word.sep.endsWith(" ") && newWords.length > 0) {
          const last = newWords[newWords.length - 1];
          newWords[newWords.length - 1] = { ...last, sep: `${last.sep} ` };
        }
      } else {
        newWords = splitWordIntoSyllables({ word, splitPoints });
        newPieces = splitSyllablePieces(piece, transliterationSplitPoints, newWords.length);
      }
    }

    if (piece?.text && transliterationSplitPoints && newWords.length > 0) {
      const romanParts = splitTransliterationAtBoundaries(piece.text.trim(), transliterationSplitPoints);
      if (romanParts.length === newWords.length) {
        newPieces = romanParts.map((slice, index) => ({
          text: slice.text,
          ...(index < romanParts.length - 1
            ? { joinerAfter: slice.joinerAfter ?? "" }
            : piece.joinerAfter !== undefined
              ? { joinerAfter: piece.joinerAfter }
              : {}),
        }));
      }
    }

    const currentLines = useProjectStore.getState().lines;
    const source = resolveAddress(currentLines, target, getSplitCharacter());
    if (!source) return;
    const line = currentLines[source.lineIndex];
    const { wordIndex } = source;

    const split =
      mode === "word"
        ? splitWordIntoWordsKeepingTransliteration(line, type, wordIndex, newWords, getSplitCharacter(), newPieces)
        : splitWordsKeepingTransliteration(line, type, wordIndex, newWords, getSplitCharacter(), newPieces);
    if (!split) return;
    const extraUpdates = { languages: split.languages };

    const field = type === "word" ? "words" : "backgroundWords";
    const outcome = useProjectStore.getState().commit(splitWord(lineId, field, split.words, extraUpdates));
    if (isRefused(outcome)) return false;
    noteGuideSignal("timeline.split");
    // Only a split that wasn't placed by ear is timed from the audio afterwards.
    return !placedByEar;
  }, [target, splitPoints, transliterationSplitPoints]);

  const confirmSplit = useCallback(async () => {
    if (!target || splitPoints.length === 0) return;

    useProjectStore.getState().setSyllableSplitDefaults({ applyToAll, caseInsensitive });
    // With the alignment model kept in memory, the new syllables are timed from the audio.
    const before = useProjectStore.getState().lines;
    const retime = () => void useAlignmentStore.getState().retimeNewSyllables(before);

    if (target.mode === "syllable" && !target.piece?.text && applyToAll && identicalCount > 0) {
      const ok = await confirm(buildApplyToAllConfirmOptions({ identicalCount, sourceText }));
      if (!ok) return;
      const source = resolveAddress(useProjectStore.getState().lines, target, getSplitCharacter());
      if (!source) return;
      useProjectStore.getState().commit(
        splitIdenticalSyllables({
          source: { lineId: source.lineId, wordIndex: source.wordIndex, type: source.type },
          splitPoints,
          caseInsensitive,
        }),
      );
      noteGuideSignal("timeline.split");
      retime();
      resetSplitPoints();
      closeModal();
      return;
    }

    if (applySingleWordSplit()) retime();
    resetSplitPoints();
    closeModal();
  }, [
    target,
    splitPoints,
    applyToAll,
    caseInsensitive,
    identicalCount,
    sourceText,
    confirm,
    applySingleWordSplit,
    resetSplitPoints,
    closeModal,
  ]);

  return {
    applyToAll,
    setApplyToAll,
    caseInsensitive,
    setCaseInsensitive,
    identicalCount,
    sourceText,
    confirmSplit,
  };
}

// -- Exports ------------------------------------------------------------------

export type { SplitterTarget };
export { useTimelineSyllableSplitterState };
