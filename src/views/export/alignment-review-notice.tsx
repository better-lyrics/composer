import { IconHeadphones, IconLayoutRows } from "@tabler/icons-react";
import type { AlignmentReview } from "@/domain/alignment/review-state";
import { Button } from "@/ui/button";
import { reviewCopy } from "@/views/export/alignment-review-copy";

interface AlignmentReviewNoticeProps {
  review: AlignmentReview;
  onReview: () => void;
}

const AlignmentReviewNotice: React.FC<AlignmentReviewNoticeProps> = ({ review, onReview }) => {
  if (review.nextLineId === null) return null;
  const { title, detail, action } = reviewCopy(review);
  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center gap-3 rounded-xl bg-(--layer-1) py-3.5 pr-3.5 pl-4 shadow-[inset_0_0_0_1px_var(--edge)]"
    >
      <IconHeadphones aria-hidden="true" className="mt-px size-5 shrink-0 self-start text-composer-warning" />
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1 select-text cursor-text">
        <p className="text-sm font-semibold leading-5 text-composer-text">{title}</p>
        <p className="text-[13px] leading-5 text-pretty tabular-nums text-(--label)">{detail}</p>
      </div>
      <Button hasIcon size="sm" onClick={onReview} className="ml-auto shrink-0">
        <IconLayoutRows className="size-4" />
        {action}
      </Button>
    </div>
  );
};

export { AlignmentReviewNotice };
