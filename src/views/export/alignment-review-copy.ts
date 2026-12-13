import { pluralize } from "@braccato/insync/pluralize";
import type { AlignmentReview } from "@/domain/alignment/review-state";

function reviewCopy({ playedCount, timedCount, flaggedCount, needsEdit }: AlignmentReview) {
  const listening = playedCount !== null && playedCount < timedCount;
  const progress = playedCount === null ? "" : `${playedCount} of ${pluralize(timedCount, "line")} played.`;
  const detail = [
    progress,
    listening && "Play every line in Composer before submitting to Unison.",
    flaggedCount > 0 && `Check and clear ${pluralize(flaggedCount, "flag")} in the Timeline.`,
    needsEdit && "Adjust the timing of at least one automated line, or have Astra 6.3 or newer review them all.",
  ]
    .filter(Boolean)
    .join(" ");
  const title = listening
    ? "Finish listening before submitting"
    : flaggedCount
      ? "Review flagged lines"
      : "Check the timing before submitting";
  const action = listening ? "Next unheard line" : flaggedCount ? "Next flagged line" : "Review in Timeline";
  return { title, detail, action };
}

export { reviewCopy };
