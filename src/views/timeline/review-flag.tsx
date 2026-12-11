import { IconFlag } from "@tabler/icons-react";
import { memo, useCallback } from "react";
import { useProjectStore } from "@/stores/project";
import { IconButton } from "@/ui/icon-button";
import { Tooltip } from "@/ui/tooltip";

// -- Types ---------------------------------------------------------------------

interface ReviewFlagProps {
  lineId: string;
}

// -- Component -----------------------------------------------------------------

/** An agent's request to check this line, with its note. Clicking it marks the line checked. */
const ReviewFlag: React.FC<ReviewFlagProps> = ({ lineId }) => {
  const note = useProjectStore((s) => s.reviewFlags[lineId]);
  const dismiss = useCallback(() => useProjectStore.getState().setReviewFlags([{ lineId, note: "" }]), [lineId]);
  if (!note) return null;
  return (
    <div className="absolute top-0.5 right-0.5 z-10">
      <Tooltip
        content={
          <>
            <p>Agent asks you to check this line:</p>
            <p>{note}</p>
            <p>Click the flag once you have.</p>
          </>
        }
      >
        <IconButton
          label="Agent asks you to check this line"
          icon={<IconFlag className="size-3.5 text-composer-warning" />}
          variant="ghost"
          className="size-5 rounded-md"
          onClick={dismiss}
        />
      </Tooltip>
    </div>
  );
};

// -- Exports -------------------------------------------------------------------

const MemoizedReviewFlag = memo(ReviewFlag);

export { MemoizedReviewFlag as ReviewFlag };
