import { pluralize, pluralWord } from "@braccato/insync/pluralize";
import { useCallback } from "react";
import { toast } from "sonner";
import { noteGuideSignal } from "@/lib/guide-signals";
import { useAlignmentStore } from "@/stores/alignment";
import type { AlignTarget } from "@/stores/alignment-plan";
import { useSeparationStore } from "@/stores/separation";
import { alignmentErrorCopy } from "@/ui/alignment-error-copy";
import { formatWholeMegabytes } from "@/utils/format-file-size";
import { showGroupActionToast } from "@/utils/group-toast";

// -- Types ---------------------------------------------------------------------

interface AutoAlignOptions {
  allowDownload?: boolean;
  realign?: boolean;
  /** Show failures as toasts. Off when the caller shows the store's error itself. */
  toastErrors?: boolean;
}

type AutoAlign = (targets?: readonly AlignTarget[], options?: AutoAlignOptions) => Promise<void>;

// -- Constants -----------------------------------------------------------------

const UNKNOWN_WORDS_SHOWN = 8;

// -- State ---------------------------------------------------------------------

// The latest run, from any trigger, so Try again repeats it: the Timeline's one
// line, or the Sync tab's whole song, with the same realign choice.
let lastRequest: { targets?: readonly AlignTarget[]; realign: boolean } = { realign: false };

// -- Functions -----------------------------------------------------------------

function alignedMessage(aligned: number, skipped: number): string {
  const base = `Auto-aligned ${pluralize(aligned, "line")}`;
  return skipped > 0 ? `${base} (${skipped} edited meanwhile, left as is)` : base;
}

function listWords(words: string[]): string {
  const shown = words.slice(0, UNKNOWN_WORDS_SHOWN).join(", ");
  const more = words.length - UNKNOWN_WORDS_SHOWN;
  return more > 0 ? `${shown} and ${more} more` : shown;
}

function showAlignmentError(autoAlign: AutoAlign, targets?: readonly AlignTarget[], realign?: boolean): void {
  const error = useAlignmentStore.getState().error;
  if (!error) return;
  if (error.code === "needs-vocals") {
    const separation = useSeparationStore.getState();
    toast.error(error.message, {
      action: separation.hostingConfigured
        ? { label: "Separate vocals", onClick: () => void useSeparationStore.getState().separate() }
        : undefined,
    });
    return;
  }
  if (error.code === "needs-model") {
    const size = useAlignmentStore.getState().modelSizeBytes;
    toast(error.message, {
      description: "It's cached in this browser afterwards.",
      // A download this size is a decision; don't let the prompt time out under the user.
      duration: Number.POSITIVE_INFINITY,
      action: {
        label: size ? `Download (${formatWholeMegabytes(size)})` : "Download",
        onClick: () => void autoAlign(targets, { allowDownload: true, realign }),
      },
    });
    return;
  }
  toast.error(alignmentErrorCopy(error.code).title, { description: error.message });
}

// -- Hook ---------------------------------------------------------------------

function useAutoAlign() {
  const status = useAlignmentStore((s) => s.status);
  const progress = useAlignmentStore((s) => s.progress);

  const autoAlign: AutoAlign = useCallback(async (targets, options) => {
    lastRequest = { targets, realign: options?.realign ?? false };
    const result = await useAlignmentStore.getState().alignLines(targets, options);
    if (!result) {
      if (options?.toastErrors !== false) showAlignmentError(autoAlign, targets, options?.realign);
      return;
    }
    if (result.aligned > 0) {
      showGroupActionToast(alignedMessage(result.aligned, result.skipped));
      noteGuideSignal("sync.autoAlign");
    }
    if (result.fellBack > 0) {
      toast.warning(
        `${pluralize(result.fellBack, "line")} couldn't be aligned and ${pluralWord(result.fellBack, "was", "were")} split evenly`,
        {
          description:
            result.unknownWords.length > 0
              ? `Unknown words: ${listWords(result.unknownWords)}. Fix the spelling or spell numbers out, then align those lines again.`
              : undefined,
        },
      );
    }
    if (result.guessedWords.length > 0) {
      toast.info(`Guessed how to sing ${listWords(result.guessedWords)}`, {
        description: "They're not in the dictionary, so their timing may be off. Check them in the Timeline.",
      });
    }
  }, []);

  const cancel = useCallback(() => useAlignmentStore.getState().cancel(), []);
  const retry = useCallback(
    () =>
      void autoAlign(lastRequest.targets, { allowDownload: true, realign: lastRequest.realign, toastErrors: false }),
    [autoAlign],
  );

  return {
    autoAlign,
    cancel,
    retry,
    isDownloading: status === "downloading",
    isRunning: status === "running" || status === "downloading",
    progress,
  };
}

// -- Exports ------------------------------------------------------------------

export { useAutoAlign };
