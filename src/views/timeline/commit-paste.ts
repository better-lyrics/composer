import { addInstance } from "@braccato/insync/commands/instance-edits";
import { fillInstanceRows, pasteLines } from "@braccato/insync/commands/instance-rows";
import { timeRangeResolver } from "@braccato/insync/group-shared-timing";
import type { LineTemplate } from "@braccato/insync/group-template";
import { templateSourceInstance } from "@braccato/insync/group-template-source";
import { instanceCount } from "@braccato/insync/instance-enumerate";
import type { LyricLine } from "@braccato/insync/line";
import type { WordTrack } from "@braccato/insync/line-track";
import { pluralize } from "@braccato/insync/pluralize";
import { toast } from "sonner";
import { noteGuideSignal } from "@/lib/guide-signals";
import { useAudioStore } from "@/stores/audio";
import { askChoice, FINISH_OPEN_PROMPT_FIRST } from "@/stores/choice-store";
import { useConfirmStore } from "@/stores/confirm-store";
import { useProjectStore } from "@/stores/project";
import { getSplitCharacter } from "@/utils/split-character";
import { applyPasteToLines, clipboardInLane, pasteOverlaps } from "@/views/timeline/apply-paste-to-lines";
import { decidePasteInstanceAction } from "@/views/timeline/decide-paste-instance-action";
import { instanceToTemplate } from "@/views/timeline/group-ops";
import { instancePasteTemplate } from "@/views/timeline/instance-paste-template";
import type { ClipboardData } from "@/views/timeline/selection-types";
import { findMatchingTemplate } from "@/views/timeline/structural-match";
import { useTimelineStore } from "@/views/timeline/timeline-store";

// -- Types ---------------------------------------------------------------------

type PasteOutcome = "pasted" | "overlap" | "no-line" | "cancelled" | "no-change";

interface PasteTarget {
  clipboard: ClipboardData;
  cursorTime: number;
  lineIndex: number;
  lane: WordTrack;
}

// -- Helpers -------------------------------------------------------------------

function finishPaste(): void {
  useTimelineStore.getState().setPasteMode({ status: "idle" });
  useTimelineStore.getState().clearSelection();
  noteGuideSignal("timeline.copy");
}

async function placeInstance(
  lines: LyricLine[],
  target: PasteTarget,
  groupId: string,
  template: LineTemplate[],
  successMessage: string,
): Promise<PasteOutcome> {
  if (template.length === 0) {
    toast.error("Could not derive instance template");
    return "no-change";
  }
  const decision = decidePasteInstanceAction({
    lines,
    groupId,
    template,
    hoveredLineIndex: target.lineIndex,
    cursorTime: target.cursorTime,
  });
  if (decision.kind === "no-target") {
    toast.error(`Drop on ${pluralize(template.length, "empty line")} to paste this instance`);
    return "no-line";
  }
  if (decision.kind === "fill") {
    useProjectStore.getState().commit(fillInstanceRows(groupId, decision.instanceIdx, decision.updatedLines));
    finishPaste();
    toast.success(successMessage);
    return "pasted";
  }
  const ok = await useConfirmStore.getState().open({
    title: `Insert ${pluralize(template.length, "new row")} here?`,
    description: `There ${template.length === 1 ? "isn't an empty row" : `aren't ${template.length} empty rows`} at this position. Inserting will shift every row below down by ${template.length}.`,
    confirmLabel: "Insert and paste",
    cancelLabel: "Cancel",
    variant: "destructive",
  });
  if (!ok) {
    useTimelineStore.getState().setPasteMode({ status: "idle" });
    return "cancelled";
  }
  useProjectStore.getState().commit(addInstance(groupId, template, decision.instanceStart, decision.insertAt));
  finishPaste();
  toast.success(successMessage);
  return "pasted";
}

// -- Commit --------------------------------------------------------------------

async function commitPasteAt(target: PasteTarget): Promise<PasteOutcome> {
  const { clipboard, cursorTime, lineIndex } = target;
  const lines = useProjectStore.getState().lines;

  if (clipboard.sourceInstance) {
    const template = instancePasteTemplate(lines, useProjectStore.getState().groups, clipboard.sourceInstance);
    return placeInstance(lines, target, clipboard.sourceInstance.groupId, template, "Linked instance added");
  }

  if (clipboard.candidateLines && clipboard.candidateLines.length > 0) {
    const match = findMatchingTemplate(clipboard.candidateLines, lines);
    if (match) {
      const group = useProjectStore.getState().groups.find((g) => g.id === match.groupId);
      const groupLabel = group?.label ?? "group";
      const matchedInstances = instanceCount(lines, match.groupId);
      const answer = await askChoice({
        title: `Link as another ${groupLabel}?`,
        body: `These ${clipboard.candidateLines.length} lines look like a ${groupLabel} (matches ${pluralize(matchedInstances, "instance")}). Link as another instance, or paste as plain words?`,
        busyMessage: FINISH_OPEN_PROMPT_FIRST,
        options: [
          { value: "words", label: "Paste as words", variant: "secondary" },
          { value: "link", label: "Link as instance", variant: "primary" },
        ],
      });
      if (answer === "cancel") {
        useTimelineStore.getState().setPasteMode({ status: "idle" });
        return "cancelled";
      }
      if (answer === "link") {
        const sourceIdx = templateSourceInstance(lines, group, match.instanceIdx, getSplitCharacter());
        const template = instanceToTemplate(lines, match.groupId, sourceIdx);
        return placeInstance(lines, target, match.groupId, template, `Linked as another ${groupLabel}`);
      }
    }
  }

  if (lineIndex < 0) return "no-line";

  const wordsInLane = clipboardInLane(clipboard, target.lane);
  const timeDelta = cursorTime - clipboard.entries[0].word.begin;
  const rangeOf = timeRangeResolver(lines, useProjectStore.getState().groups, useAudioStore.getState().duration);
  if (pasteOverlaps(wordsInLane, lineIndex, timeDelta, lines, rangeOf)) return "overlap";

  const updates = applyPasteToLines({ lines, clipboard: wordsInLane, targetLineIndex: lineIndex, timeDelta, rangeOf });
  if (!updates || updates.length === 0) return "no-change";

  useProjectStore.getState().commit(pasteLines(updates));
  finishPaste();
  return "pasted";
}

// -- Exports -------------------------------------------------------------------

export { commitPasteAt };
