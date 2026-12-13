import { IconAlertOctagon, IconLayoutRows } from "@tabler/icons-react";
import type { AlignmentReview } from "@/domain/alignment/review-state";
import { Button } from "@/ui/button";
import { reviewCopy } from "@/views/export/alignment-review-copy";

interface AlignmentReviewNoticeProps {
  review: AlignmentReview;
  onReview: () => void;
}

const AlignmentReviewNotice: React.FC<AlignmentReviewNoticeProps> = ({ review, onReview }) => {
  if (review.nextLineId === null) return null;
  const { title, message, progress, action } = reviewCopy(review);
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-4 rounded-xl bg-composer-error/10 py-3.5 pr-3.5 pl-4 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-composer-error)_28%,transparent)]">
      <div className="flex min-w-0 flex-1 basis-72 items-start gap-3">
        <IconAlertOctagon aria-hidden="true" className="mt-px size-5 shrink-0 text-composer-error" />
        <div className="flex min-w-0 max-w-[72ch] flex-col gap-2 text-composer-error-text select-text cursor-text">
          <div role="alert" className="flex flex-col gap-1">
            <p className="text-sm font-semibold leading-5">{title}</p>
            <p className="text-[13px] leading-5 text-pretty text-composer-error-text/85">{message}</p>
          </div>
          {progress && <p className="text-[13px] font-semibold tabular-nums">{progress}</p>}
        </div>
      </div>
      <Button hasIcon size="sm" onClick={onReview} className="ml-auto shrink-0">
        <IconLayoutRows className="size-4" />
        {action}
      </Button>
    </div>
  );
};

export { AlignmentReviewNotice };
