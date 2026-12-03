import { pluralize } from "@braccato/insync/pluralize";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { quotedTitle } from "@/domain/project/display-title";
import { invalidateLyricWrite } from "@/hooks/unison/query-keys";
import type { UnisonLyric } from "@/lib/unison/api-types";
import { deleteLyrics, withdrawPendingRevision } from "@/lib/unison/endpoints";
import { unlinkProjectsFromLyric } from "@/lib/unison/project-link";
import { useConfirm } from "@/stores/confirm-store";
import { useProjectStore } from "@/stores/project";
import { showEditWithdrawnToast, showRemovedFromUnisonToast, showUnisonFailureToast } from "@/utils/unison-toast";

// -- Types ---------------------------------------------------------------------

interface OnUnisonActions {
  busy: boolean;
  remove: () => Promise<void>;
  withdraw: () => Promise<void>;
  withdrawSuggestion: () => Promise<void>;
}

// -- Constants -----------------------------------------------------------------

const LOG_PREFIX = "[UnisonExport]";
const KEEP_PROJECT_SENTENCE = "Your project stays here, and you can submit it again later.";

// -- Copy ----------------------------------------------------------------------

function removeDescription(voteCount: number): string {
  if (voteCount === 0) return `Better Lyrics listeners stop seeing this version. ${KEEP_PROJECT_SENTENCE}`;
  const votesAreGone = `${pluralize(voteCount, "vote")} ${voteCount === 1 ? "is" : "are"} gone for good`;
  return `Better Lyrics listeners stop seeing this version, and its ${votesAreGone}. ${KEEP_PROJECT_SENTENCE}`;
}

// -- Hook ----------------------------------------------------------------------

function useOnUnisonActions(lyric: UnisonLyric, keyId: string): OnUnisonActions {
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const refresh = () => invalidateLyricWrite(queryClient, lyric.id, keyId);

  const run = async (write: () => Promise<void>, failureTitle: string) => {
    setBusy(true);
    try {
      await write();
    } catch (error) {
      console.warn(LOG_PREFIX, failureTitle, error);
      showUnisonFailureToast(failureTitle, error);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const confirmed = await confirm({
      title: `Remove ${quotedTitle(useProjectStore.getState().metadata.title)} from Unison?`,
      description: removeDescription(lyric.voteCount),
      confirmLabel: "Remove from Unison",
      cancelLabel: "Keep it",
      variant: "destructive",
    });
    if (!confirmed) return;
    await run(async () => {
      await deleteLyrics(lyric.id);
      await unlinkProjectsFromLyric(String(lyric.id));
      showRemovedFromUnisonToast();
      await refresh();
    }, "Could not remove from Unison");
  };

  const withdraw = () =>
    run(async () => {
      await withdrawPendingRevision(lyric.id);
      showEditWithdrawnToast();
      await refresh();
    }, "Could not withdraw the edit");

  const withdrawSuggestion = () =>
    run(async () => {
      await withdrawPendingRevision(lyric.id);
      await refresh();
    }, "Could not withdraw the suggestion");

  return { busy, remove, withdraw, withdrawSuggestion };
}

// -- Exports -------------------------------------------------------------------

export { useOnUnisonActions };
