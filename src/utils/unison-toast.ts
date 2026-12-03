import { skippedLinesMessage } from "@braccato/insync/parse-result";
import { pluralize } from "@braccato/insync/pluralize";
import { toast } from "sonner";
import type { SuggestionDecider } from "@/lib/unison/api-types";
import { isUnisonNotFound, isUnisonSessionEnded, UnisonError } from "@/lib/unison/client";
import { useProjectStore } from "@/stores/project";
import { settingEntry } from "@/stores/settings-catalog";
import { sentDetail } from "@/utils/unison-suggest-copy";

// -- Types --------------------------------------------------------------------

interface LyricsAddedToProjects {
  added: number;
  linked: number;
  unresolved: number;
  failed: number;
}

// -- Constants ----------------------------------------------------------------

const UNREACHABLE_REASON = "Could not reach Unison. Check your connection and try again.";
const SESSION_ENDED_REASON = "Your Unison session ended. Connect again, then retry.";
const GONE_REASON = "It is no longer on Unison.";
const GENERIC_REASON = "Unison could not finish this. Try again in a moment.";

// -- Helpers ------------------------------------------------------------------

function unisonFailureReason(error: unknown): string {
  if (!(error instanceof UnisonError)) return GENERIC_REASON;
  if (error.hint) return error.hint;
  if (error.code === "NETWORK") return UNREACHABLE_REASON;
  if (isUnisonSessionEnded(error)) return SESSION_ENDED_REASON;
  if (isUnisonNotFound(error)) return GONE_REASON;
  return GENERIC_REASON;
}

// -- Toasts -------------------------------------------------------------------

function showConnectedToast(displayName: string): void {
  toast.success(`Connected as ${displayName}`);
}

function showDisconnectedToast(): void {
  toast("Disconnected from Unison");
}

function showRemovedFromUnisonToast(): void {
  toast("Removed from Unison");
}

function showWantedShelfHiddenToast(undo: () => void): void {
  toast(`${settingEntry("unisonWantedShelf").label} hidden`, { action: { label: "Undo", onClick: undo } });
}

function showProjectsLinkedToast(count: number, undo: () => void): void {
  toast.success(`Linked ${pluralize(count, "project")} to Unison`, { action: { label: "Undo", onClick: undo } });
}

function severalProjectsMatch(count: number): string {
  return `Several projects match ${pluralize(count, "lyric")}. Link ${count === 1 ? "it" : "them"} from Export.`;
}

function addedToProjectsTitle(added: number, linked: number): string {
  if (added === 0) return `Linked ${pluralize(linked, "project")} you already had`;
  if (linked === 0) return `Added ${pluralize(added, "project")} from Unison`;
  return `Added ${pluralize(added, "project")}, linked ${linked} you already had`;
}

function showLyricsAddedToProjectsToast(outcome: LyricsAddedToProjects, undo: () => void): void {
  const notes = [
    outcome.unresolved > 0 ? severalProjectsMatch(outcome.unresolved) : null,
    outcome.failed > 0 ? `Could not add ${pluralize(outcome.failed, "other lyric")}.` : null,
  ].filter((note) => note !== null);
  toast.success(addedToProjectsTitle(outcome.added, outcome.linked), {
    description: notes.length > 0 ? notes.join(" ") : undefined,
    action: { label: "Undo", onClick: undo },
  });
}

function showNothingAddedToProjectsToast(unresolved: number): void {
  toast("Nothing added to Projects", { description: severalProjectsMatch(unresolved) });
}

function showAddedProjectsKeptToast(kept: number): void {
  toast(`Kept ${pluralize(kept, "project")} you changed after adding`);
}

function showLinkFailedToast(count: number): void {
  toast.error(`Could not link ${pluralize(count, "project")}`, { description: "Saving failed. Try again." });
}

function showEditWithdrawnToast(): void {
  toast("Edit withdrawn. Listeners keep the current version.");
}

function showSubmittedToast(unlinkedVideoIds: readonly string[]): void {
  const description =
    unlinkedVideoIds.length === 0
      ? undefined
      : `Could not link ${unlinkedVideoIds.length === 1 ? "this video" : "these videos"}: ${unlinkedVideoIds.join(", ")}`;
  toast.success("Submitted to Unison. It's live now.", { description });
}

function showUpdateSentToast(goesLive: boolean): void {
  toast.success(goesLive ? "Update is live on Unison." : "Edit sent to the council.");
}

function showSuggestOpenedToast(lyricLabel: string): void {
  toast(`Opened ${lyricLabel}`, { description: "Fix it, then send your suggestion from Export." });
}

function showLinkedProjectReopenedToast(lyricLabel: string | null): void {
  toast(lyricLabel ? `Reopened your project for ${lyricLabel}` : "Reopened your project", {
    description: "Your earlier changes are still here.",
  });
}

function showSuggestionSentToast(
  decider: SuggestionDecider | undefined,
  owner: string | null,
  ownerDecisionSec: number | null,
): void {
  toast.success("Suggestion sent", { description: sentDetail(decider, owner, ownerDecisionSec) });
}

function showRevisionLoadedToast(revNo: number, skippedLines: number): void {
  toast.success(`Loaded revision ${revNo}`, {
    description: skippedLines > 0 ? skippedLinesMessage(skippedLines) : undefined,
    action: { label: "Undo", onClick: () => useProjectStore.getState().undo() },
  });
}

function showRevisionRestoredToast(revNo: number, goesLive: boolean): void {
  toast.success(goesLive ? `Revision ${revNo} is live again.` : `Revision ${revNo} sent to the council.`);
}

function showUnisonLyricLinkFailedToast(): void {
  toast.error("Could not open that lyric from Unison. Check the link and try again.");
}

function showUnisonFailureToast(title: string, error: unknown): void {
  toast.error(title, { description: unisonFailureReason(error) });
}

// -- Exports ------------------------------------------------------------------

export {
  showAddedProjectsKeptToast,
  showConnectedToast,
  showDisconnectedToast,
  showEditWithdrawnToast,
  showLinkedProjectReopenedToast,
  showLinkFailedToast,
  showLyricsAddedToProjectsToast,
  showNothingAddedToProjectsToast,
  showProjectsLinkedToast,
  showRemovedFromUnisonToast,
  showRevisionLoadedToast,
  showRevisionRestoredToast,
  showSubmittedToast,
  showSuggestionSentToast,
  showSuggestOpenedToast,
  showUnisonFailureToast,
  showUnisonLyricLinkFailedToast,
  showUpdateSentToast,
  showWantedShelfHiddenToast,
  unisonFailureReason,
};
