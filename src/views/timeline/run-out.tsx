import { cn } from "@/utils/cn";
import type { CSSProperties } from "react";

// -- Types ---------------------------------------------------------------------

interface RunOutProps {
  // Where the box starts in Timeline content coordinates, so stripes in separate boxes line up.
  contentX: number;
  contentY: number;
  className?: string;
  style?: CSSProperties;
}

// -- Constants -----------------------------------------------------------------

const STRIPE_TILE = 8;

// -- Helpers -------------------------------------------------------------------

function tilePhase(offset: number): number {
  return (STRIPE_TILE - (offset % STRIPE_TILE)) % STRIPE_TILE;
}

// -- Component -----------------------------------------------------------------

// Striped shade for Timeline space outside the song: past its end, and below the last line.
// Positioned inline, so it never joins the flow and changes the scroll size where utility classes are missing.
const RunOut: React.FC<RunOutProps> = ({ contentX, contentY, className, style }) => (
  <div
    aria-hidden="true"
    className={cn("timeline-run-out pointer-events-none", className)}
    style={{
      position: "absolute",
      ...style,
      backgroundSize: `${STRIPE_TILE}px ${STRIPE_TILE}px`,
      backgroundPosition: `${tilePhase(contentX)}px ${tilePhase(contentY)}px`,
    }}
  />
);

// -- Exports -------------------------------------------------------------------

export { RunOut };
