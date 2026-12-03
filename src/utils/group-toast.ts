import type { LinkGroup } from "@braccato/insync/group";
import type { KeptOwnTiming, RealignRefusal } from "@braccato/insync/group-shared-placement";
import { instanceName } from "@braccato/insync/instance-name";
import { lineText } from "@braccato/insync/line-text";
import { pluralize, pluralWord } from "@braccato/insync/pluralize";
import { toast } from "sonner";
import { useProjectStore } from "@/stores/project";
import { getSplitCharacter } from "@/utils/split-character";

// -- Constants -----------------------------------------------------------------

const GROUP_TOAST_DURATION_MS = 8000;
const SHARED_SONG_EDGE_TOAST_ID = "shared-song-edge";
const PLACEMENT_BLOCKED_TOAST_ID = "placement-blocked";
const KEPT_OWN_TIMING_REASONS: Record<RealignRefusal, (count: number) => string> = {
  "before-song-start": () => ": the shared timing would start before the song",
  "past-song-end": () => ": the shared timing would run past the end of the song",
  "no-common-timed-line": (count) =>
    `: none of ${pluralWord(count, "its", "their")} synced lines match a line of the synced instance`,
  "no-fully-synced-instance": (count) =>
    `. Sync one instance fully, then share ${pluralWord(count, "it from its banner menu", "them from their banner menus")} in the Timeline.`,
  "would-lose-word-timing": (count) =>
    `: the synced instance is missing word timing ${pluralWord(count, "this instance has", "these instances have")}, so sharing would remove it`,
};
const KEPT_IN_THE_TIMELINE_REASONS: Partial<Record<RealignRefusal, (count: number) => string>> = {
  "no-fully-synced-instance": () => ". Sync one instance fully, then choose Share timing across group again.",
};
const MIXED_KEPT_OWN_TIMING_REASON: Record<SharingPlace, string> = {
  edit: ". Share them from their banner menus in the Timeline to see why.",
  timeline: ". Choose Share timing on each of their banners to see why.",
};

// -- Types ---------------------------------------------------------------------

type SharingPlace = "edit" | "timeline";

// -- Functions -----------------------------------------------------------------

function showGroupActionToast(message: string, undoFn?: () => void): void {
  toast.success(message, {
    duration: GROUP_TOAST_DURATION_MS,
    action: {
      label: "Undo",
      onClick: undoFn ?? (() => useProjectStore.getState().undo()),
    },
  });
}

function keptOwnTimingReason(refusal: RealignRefusal, count: number, place: SharingPlace): string {
  const timelineReason = place === "timeline" ? KEPT_IN_THE_TIMELINE_REASONS[refusal] : undefined;
  return (timelineReason ?? KEPT_OWN_TIMING_REASONS[refusal])(count);
}

// `place` is where the user shared from, so the copy never sends them back to the action they just used.
function showKeptOwnTimingToast(keptOwnTiming: readonly KeptOwnTiming[], place: SharingPlace, offerUndo = false): void {
  const count = keptOwnTiming.length;
  if (count === 0) return;
  const refusals = new Set(keptOwnTiming.map((kept) => kept.refusal));
  const [refusal] = refusals;
  const reason = refusals.size === 1 ? keptOwnTimingReason(refusal, count, place) : MIXED_KEPT_OWN_TIMING_REASON[place];
  toast(`${pluralize(count, "instance")} kept ${pluralWord(count, "its", "their")} own timing${reason}`, {
    duration: GROUP_TOAST_DURATION_MS,
    ...(offerUndo ? { action: { label: "Undo", onClick: () => useProjectStore.getState().undo() } } : {}),
  });
}

function replacedOwnTimingNote(count: number): string {
  return `The own timing of ${pluralize(count, "instance")} was replaced.`;
}

function showReplacedOwnTimingToast(count: number): void {
  if (count > 0) toast(replacedOwnTimingNote(count), { duration: GROUP_TOAST_DURATION_MS });
}

function showGroupedToast(group: LinkGroup, lineCount: number, filledGaps: number): void {
  const grouped = `Grouped ${pluralize(lineCount, "line")}`;
  toast.success(filledGaps > 0 ? `${grouped} (filled ${pluralize(filledGaps, "gap")})` : grouped, {
    description: group.sharesTiming ? "Sync one instance and the others follow" : undefined,
  });
}

function showPlacementBlockedToast(): void {
  toast.error("Not enough room in the song to place this instance here", { id: PLACEMENT_BLOCKED_TOAST_ID });
}

function showSharingBlockedToast(name: string, refusal: RealignRefusal): void {
  const reason =
    refusal === "no-fully-synced-instance"
      ? ". Sync one instance fully, then choose Share timing again."
      : KEPT_OWN_TIMING_REASONS[refusal](1);
  toast.error(`${name} keeps its own timing${reason}`);
}

// A group line an edit made its instance's own, read from `lines` (a removed line from the lines before the edit); when
// an edit changes several, the first one is named.
function showLineDiffersToast(lineIds: readonly string[], lines = useProjectStore.getState().lines): void {
  const { groups } = useProjectStore.getState();
  const line = lineIds.length > 0 ? lines.find((candidate) => candidate.id === lineIds[0]) : undefined;
  const group = line && groups.find((candidate) => candidate.id === line.groupId);
  if (!line || !group || line.instanceIdx === undefined) return;
  showGroupActionToast(
    `"${lineText(line, getSplitCharacter())}" now differs in ${instanceName(lines, group, line.instanceIdx)}`,
  );
}

function showSplitInAllInstancesToast(count: number): void {
  showGroupActionToast(`Split in all ${count} instances`);
}

function showSharedSongEdgeToast(): void {
  toast("Stopped at the song edge: a shared instance would go past it", { id: SHARED_SONG_EDGE_TOAST_ID });
}

// -- Exports -------------------------------------------------------------------

export {
  replacedOwnTimingNote,
  showGroupActionToast,
  showGroupedToast,
  showKeptOwnTimingToast,
  showLineDiffersToast,
  showPlacementBlockedToast,
  showReplacedOwnTimingToast,
  showSharedSongEdgeToast,
  showSharingBlockedToast,
  showSplitInAllInstancesToast,
};
