import { pluralize } from "@braccato/insync/pluralize";
import type { AlignmentReview } from "@/domain/alignment/review-state";

function reviewCopy({ playedCount, timedCount, flaggedCount, needsEdit }: AlignmentReview) {
  const listening = playedCount !== null && playedCount < timedCount;
  const progress = playedCount === null ? "" : `${playedCount} of ${pluralize(timedCount, "line")} played.`;
  const title = "Don't upload this to Unison yet";
  const message = [
    listening && "Listen to every line and fix any timing issues before submitting.",
    flaggedCount > 0 && `Check and clear ${pluralize(flaggedCount, "flag")} in the Timeline.`,
    needsEdit && "Adjust the timing of at least one automated line.",
    "Bad syncs get reported and downvoted on Unison. Keep uploading them and your account WILL be banned.",
  ]
    .filter(Boolean)
    .join(" ");
  const action = listening ? "Next unheard line" : flaggedCount ? "Next flagged line" : "Review in Timeline";
  return { title, message, progress, action, detail: progress ? `${message} ${progress}` : message };
}

export { reviewCopy };
