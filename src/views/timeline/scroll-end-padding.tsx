import { RunOut } from "@/views/timeline/run-out";
import { RunOutCat } from "@/views/timeline/run-out-cat";
import { GUTTER_WIDTH } from "@/views/timeline/timeline-store";
import { memo, type RefObject, useEffect, useState } from "react";

// -- Types ---------------------------------------------------------------------

interface ScrollEndPaddingProps {
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  contentWidth: number;
  contentHeight: number;
  coveredTop: number;
}

interface ViewportSize {
  width: number;
  height: number;
}

// -- Component -----------------------------------------------------------------

// Room past the last line and the song's end, so follow scrolling can centre them like any other point.
// A view whose content already fits gets none, so it never starts scrolling. Space outside the song is shaded and
// the gutter runs on to the bottom, so the extra room reads as the end of the song rather than a gap.
const ScrollEndPadding = memo<ScrollEndPaddingProps>(
  ({ scrollContainerRef, contentWidth, contentHeight, coveredTop }) => {
    const [viewport, setViewport] = useState<ViewportSize | null>(null);

    useEffect(() => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const observer = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        setViewport((current) => (current?.width === width && current.height === height ? current : { width, height }));
      });
      observer.observe(container);
      return () => observer.disconnect();
    }, [scrollContainerRef]);

    if (!viewport) return null;
    const right = contentWidth > viewport.width ? viewport.width / 2 : 0;
    const bottom = contentHeight > viewport.height ? Math.max(0, (viewport.height - coveredTop) / 2) : 0;
    const runOut = Math.max(right, viewport.width - contentWidth);
    return (
      <div aria-hidden="true" style={{ position: "relative", width: contentWidth + right, height: bottom }}>
        {bottom > 0 && (
          <>
            <div className="sticky left-0 z-60 w-12 h-full bg-(--gutter-bg) shadow-[inset_-2px_0_0_var(--divider)]" />
            <RunOut
              contentX={GUTTER_WIDTH}
              contentY={contentHeight}
              style={{ top: 0, left: GUTTER_WIDTH, width: contentWidth - GUTTER_WIDTH, height: "100%" }}
            />
          </>
        )}
        {runOut > 0 && (
          <>
            <RunOut
              contentX={contentWidth}
              contentY={0}
              className="shadow-[inset_1px_0_0_var(--divider)]"
              style={{ bottom: 0, left: contentWidth, width: runOut, height: contentHeight + bottom }}
            />
            <RunOutCat
              className="text-composer-text-faint opacity-50 pointer-events-none"
              style={{ position: "absolute", bottom: 12, left: contentWidth + 16, width: 44 }}
            />
          </>
        )}
      </div>
    );
  },
);

// -- Exports -------------------------------------------------------------------

export { ScrollEndPadding };
