import { isStructurallyEqual } from "@braccato/insync/structural-equal";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { playedRanges } from "@/audio/playback-ranges";
import { type AlignmentReview, alignmentReview } from "@/domain/alignment/review-state";
import { useIsActiveTab } from "@/hooks/use-is-active-tab";
import { useAudioStore } from "@/stores/audio";
import { askChoice, FINISH_OPEN_PROMPT_FIRST } from "@/stores/choice-store";
import { useProjectStore } from "@/stores/project";
import { reviewCopy } from "@/views/export/alignment-review-copy";
import { revealLineInTimeline } from "@/views/timeline/line-reveal-request";

type ExportKind = "copy" | "download";

const ANYWAY_LABEL: Record<ExportKind, string> = { copy: "Copy anyway", download: "Download anyway" };

function useAlignmentReview() {
  const lines = useProjectStore((state) => state.lines);
  const alignedTimings = useProjectStore((state) => state.alignedTimings);
  const agentTimings = useProjectStore((state) => state.agentTimings);
  const timingReviews = useProjectStore((state) => state.timingReviews);
  const reviewFlags = useProjectStore((state) => state.reviewFlags);
  const active = useIsActiveTab("export");
  const audio = useAudioStore((state) => state.audioElement);
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!active || !audio) return () => {};
      audio.addEventListener("timeupdate", notify);
      audio.addEventListener("pause", notify);
      return () => {
        audio.removeEventListener("timeupdate", notify);
        audio.removeEventListener("pause", notify);
      };
    },
    [active, audio],
  );

  // Keep the export panel stable between lines while playback continues.
  const snapshot = useMemo(() => {
    let last: AlignmentReview | undefined;
    return () => {
      const next = alignmentReview(lines, { alignedTimings, agentTimings, timingReviews, reviewFlags }, playedRanges());
      if (!last || !isStructurallyEqual(last, next)) last = next;
      return last;
    };
  }, [lines, alignedTimings, agentTimings, timingReviews, reviewFlags]);
  const review = useSyncExternalStore(subscribe, snapshot, snapshot);

  const reviewInTimeline = useCallback(() => {
    if (review.nextLineId) revealLineInTimeline(review.nextLineId, null);
    else useProjectStore.getState().setActiveTab("timeline");
  }, [review.nextLineId]);

  const confirmExport = useCallback(
    async (kind: ExportKind): Promise<boolean> => {
      if (review.nextLineId === null) return true;
      const { title, detail, action } = reviewCopy(review);
      const answer = await askChoice({
        title,
        body: detail,
        busyMessage: FINISH_OPEN_PROMPT_FIRST,
        options: [
          { value: "export", label: ANYWAY_LABEL[kind], variant: "secondary" },
          { value: "review", label: action, variant: "primary" },
        ],
      });
      if (answer === "review") reviewInTimeline();
      return answer === "export";
    },
    [review, reviewInTimeline],
  );

  return { review, reviewInTimeline, confirmExport };
}

export { useAlignmentReview };
