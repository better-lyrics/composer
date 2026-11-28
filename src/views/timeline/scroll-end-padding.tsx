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
// A view whose content already fits gets none, so it never starts scrolling.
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
    if (right === 0 && bottom === 0) return null;
    return <div aria-hidden="true" style={{ width: contentWidth + right, height: bottom }} />;
  },
);

// -- Exports -------------------------------------------------------------------

export { ScrollEndPadding };
