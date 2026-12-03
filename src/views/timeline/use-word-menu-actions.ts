import { snapSyllablesFlush } from "@braccato/insync/commands/word-edits";
import { fillEmptyTrack, insertWord } from "@braccato/insync/commands/word-structure";
import { drawnSyllables } from "@braccato/insync/line-drawn-track";
import { trackRole } from "@braccato/insync/line-track";
import { addressOf, toAddress } from "@braccato/insync/selection-resolve";
import { newWordId } from "@braccato/insync/word-id";
import { findInsertionSlot } from "@braccato/insync/word-spaces";
import type { WordTiming } from "@braccato/insync/word-timing";
import { useCallback } from "react";
import { noteGuideSignal } from "@/lib/guide-signals";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { getSplitCharacter } from "@/utils/split-character";
import { createTrackWordsFromTextAt } from "@/utils/sync-helpers";
import { deleteSelectedWords } from "@/views/timeline/delete-selected-words";
import { storedLineTimeRange } from "@/views/timeline/stored-line-range";
import { useTimelineStore } from "@/views/timeline/timeline-store";
import type { ContextMenuTargets } from "@/views/timeline/use-context-menu-targets";
import { runExplicitToggle, runSyllableMerge, runWordMerge } from "@/views/timeline/word-commands";

// -- Hook ---------------------------------------------------------------------

function useWordMenuActions(targets: ContextMenuTargets, clearContextMenu: () => void) {
  const { lines, explicitToggle, wordCommandTargets, mergeInfo, groupedWordInfo, clickedSelectionCount } = targets;
  const contextMenu = useTimelineStore((s) => s.contextMenu);
  const duration = useAudioStore((s) => s.duration);

  const handleEditWord = useCallback(() => {
    const editable = wordCommandTargets?.editable;
    if (!editable) return;
    useTimelineStore.getState().setEditingWord(editable);
    noteGuideSignal("timeline.menuEditText");
    clearContextMenu();
  }, [wordCommandTargets, clearContextMenu]);

  // The splitter picks the word up from the selection when the menu event arrives.
  const splitFromMenu = useCallback(
    (eventName: "timeline:split-syllable" | "timeline:split-word") => {
      if (!wordCommandTargets?.editable) return;
      useTimelineStore.getState().setEditingWord(null);
      clearContextMenu();
      window.dispatchEvent(new CustomEvent(eventName));
    },
    [wordCommandTargets, clearContextMenu],
  );
  const handleSplitSyllables = useCallback(() => splitFromMenu("timeline:split-syllable"), [splitFromMenu]);
  const handleSplitWord = useCallback(() => splitFromMenu("timeline:split-word"), [splitFromMenu]);

  const handleToggleExplicit = useCallback(() => {
    if (!explicitToggle) return;
    runExplicitToggle(explicitToggle);
    clearContextMenu();
  }, [explicitToggle, clearContextMenu]);

  const handleDeleteWord = useCallback(() => {
    if (!contextMenu || contextMenu.target.kind !== "word") return;
    if (clickedSelectionCount === null) {
      useTimelineStore.getState().setSelectedWords([toAddress(contextMenu.target)]);
    }
    deleteSelectedWords();
    noteGuideSignal("timeline.menuDelete");
    clearContextMenu();
  }, [contextMenu, clickedSelectionCount, clearContextMenu]);

  const handleAddWordHere = useCallback(() => {
    if (!contextMenu || contextMenu.target.kind !== "track") return;
    const { lineId, time, type } = contextMenu.target;
    const line = lines.find((l) => l.id === lineId);
    if (!line) return;

    const { defaultWordDuration, minWordDuration } = useSettingsStore.getState();
    const existingWords = drawnSyllables(line, trackRole(type), getSplitCharacter());
    const range = storedLineTimeRange(lineId, duration);
    const slot = findInsertionSlot(existingWords ?? [], time, defaultWordDuration, range, minWordDuration);
    if (!slot) {
      clearContextMenu();
      return;
    }

    const timedText = createTrackWordsFromTextAt(line, type, slot.begin, range.max);
    if (timedText) {
      useProjectStore.getState().commit(fillEmptyTrack({ lineId, type, timedText }));
      clearContextMenu();
      return;
    }

    const newWord: WordTiming = {
      id: newWordId(),
      text: "...",
      sep: " ",
      begin: slot.begin,
      end: slot.end,
      joinsNext: false,
    };
    useProjectStore.getState().commit(insertWord(lineId, type, newWord));
    const timeline = useTimelineStore.getState();
    timeline.clearSelection();
    timeline.setEditingWord(addressOf(line, type, newWord));
    clearContextMenu();
  }, [contextMenu, lines, duration, clearContextMenu]);

  const handleMergeSyllables = useCallback(() => {
    const syllableMerge = wordCommandTargets?.syllableMerge;
    if (!syllableMerge) return;
    runSyllableMerge(syllableMerge);
    clearContextMenu();
  }, [wordCommandTargets, clearContextMenu]);

  const handleSnapSyllables = useCallback(() => {
    if (!groupedWordInfo) return;
    useProjectStore.getState().commit(snapSyllablesFlush(groupedWordInfo.lineId, groupedWordInfo.field));
    clearContextMenu();
  }, [groupedWordInfo, clearContextMenu]);

  const handleMergeWords = useCallback(() => {
    if (!mergeInfo) return;
    runWordMerge(mergeInfo);
    clearContextMenu();
  }, [mergeInfo, clearContextMenu]);

  return {
    handleEditWord,
    handleSplitSyllables,
    handleSplitWord,
    handleToggleExplicit,
    handleDeleteWord,
    handleAddWordHere,
    handleMergeSyllables,
    handleSnapSyllables,
    handleMergeWords,
  };
}

// -- Exports ------------------------------------------------------------------

export { useWordMenuActions };
