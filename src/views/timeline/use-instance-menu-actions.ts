import { addInstance, removeInstance, shiftInstance } from "@braccato/insync/commands/instance-edits";
import { fillInstanceRows } from "@braccato/insync/commands/instance-rows";
import { pickedTemplateSource } from "@braccato/insync/group-template-source";
import { instanceBounds } from "@braccato/insync/instance-bounds";
import { linesOfInstance } from "@braccato/insync/instance-enumerate";
import { instanceKey } from "@braccato/insync/instance-key";
import { useCallback } from "react";
import { toast } from "sonner";
import { noteGuideSignal } from "@/lib/guide-signals";
import { livePlaybackTime, useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { showGroupActionToast } from "@/utils/group-toast";
import { getSplitCharacter } from "@/utils/split-character";
import { copyInstanceToClipboardAndPreview } from "@/views/timeline/copy-instance-to-clipboard";
import { decideAddInstancePlacement } from "@/views/timeline/decide-add-instance-placement";
import { instanceToTemplate } from "@/views/timeline/group-ops";
import { jumpToAdjacentInstance } from "@/views/timeline/jump-to-instance";
import { pingGroup } from "@/views/timeline/ping-group";
import { useTimelineStore } from "@/views/timeline/timeline-store";

// -- Hook ---------------------------------------------------------------------

function useInstanceMenuActions(clearContextMenu: () => void) {
  const contextMenu = useTimelineStore((s) => s.contextMenu);

  const handleDetachInstance = useCallback(() => {
    if (!contextMenu || contextMenu.target.kind !== "group-banner") return;
    const { groupId, instanceIdx } = contextMenu.target;
    useProjectStore.getState().commit(removeInstance(groupId, instanceIdx));
    showGroupActionToast("Instance detached");
    clearContextMenu();
  }, [contextMenu, clearContextMenu]);

  const handleToggleCollapse = useCallback(() => {
    if (!contextMenu || contextMenu.target.kind !== "group-banner") return;
    const { groupId, instanceIdx } = contextMenu.target;
    useTimelineStore.getState().toggleInstanceCollapsed(instanceKey(groupId, instanceIdx));
    noteGuideSignal("timeline.collapseOne");
    clearContextMenu();
  }, [contextMenu, clearContextMenu]);

  const handleAddInstanceAtPlayhead = useCallback(() => {
    if (!contextMenu || contextMenu.target.kind !== "group-banner") return;
    const { groupId, instanceIdx } = contextMenu.target;
    const playheadTime = livePlaybackTime();
    const { lines: projectLines, groups } = useProjectStore.getState();
    const group = groups.find((candidate) => candidate.id === groupId);
    const template = instanceToTemplate(
      projectLines,
      groupId,
      pickedTemplateSource(projectLines, group, instanceIdx, getSplitCharacter()),
    );
    if (template.length === 0) {
      toast.error("Could not derive instance template");
      return;
    }
    const placement = decideAddInstancePlacement({
      lines: projectLines,
      groupId,
      template,
      playheadTime,
    });
    if (placement.kind === "fill") {
      useProjectStore.getState().commit(fillInstanceRows(groupId, placement.instanceIdx, placement.updatedLines));
      toast.success("Linked instance placed in empty rows");
    } else if (placement.kind === "insert") {
      useProjectStore
        .getState()
        .commit(addInstance(groupId, template, placement.instanceStart, placement.insertAtIndex));
      toast.success("Linked instance added at playhead");
    } else {
      copyInstanceToClipboardAndPreview(projectLines, groupId, instanceIdx);
    }
    clearContextMenu();
  }, [contextMenu, clearContextMenu]);

  const handleShiftToPlayhead = useCallback(() => {
    if (!contextMenu || contextMenu.target.kind !== "group-banner") return;
    const { groupId, instanceIdx } = contextMenu.target;
    const playheadTime = livePlaybackTime();
    const projectLines = useProjectStore.getState().lines;
    const instanceLines = linesOfInstance(projectLines, groupId, instanceIdx);
    const bounds = instanceBounds(instanceLines);
    if (!bounds) return;
    const delta = playheadTime - bounds.begin;
    useProjectStore.getState().commit(shiftInstance(groupId, instanceIdx, delta, useAudioStore.getState().duration));
    clearContextMenu();
  }, [contextMenu, clearContextMenu]);

  const handlePingSiblings = useCallback(() => {
    if (!contextMenu || contextMenu.target.kind !== "group-banner") return;
    pingGroup(contextMenu.target.groupId);
    clearContextMenu();
  }, [contextMenu, clearContextMenu]);

  const handleJumpToInstanceOffset = useCallback(
    (direction: 1 | -1) => {
      if (!contextMenu || contextMenu.target.kind !== "group-banner") return;
      jumpToAdjacentInstance(contextMenu.target.groupId, contextMenu.target.instanceIdx, direction);
      clearContextMenu();
    },
    [contextMenu, clearContextMenu],
  );

  const handleJumpPrevInstance = useCallback(() => handleJumpToInstanceOffset(-1), [handleJumpToInstanceOffset]);
  const handleJumpNextInstance = useCallback(() => handleJumpToInstanceOffset(1), [handleJumpToInstanceOffset]);

  return {
    handleDetachInstance,
    handleToggleCollapse,
    handleAddInstanceAtPlayhead,
    handleShiftToPlayhead,
    handlePingSiblings,
    handleJumpPrevInstance,
    handleJumpNextInstance,
  };
}

// -- Exports ------------------------------------------------------------------

export { useInstanceMenuActions };
