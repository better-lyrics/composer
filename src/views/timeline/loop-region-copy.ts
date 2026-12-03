import { formatTime } from "@braccato/insync/format-time";
import type { Bounds } from "@braccato/insync/word-bounds";

// -- Functions -----------------------------------------------------------------

function loopRegionRangeLabel(region: Bounds): string {
  return `${formatTime(region.begin, 2)} to ${formatTime(region.end, 2)}`;
}

function loopRegionLengthLabel(region: Bounds): string {
  return `${(region.end - region.begin).toFixed(2)} s`;
}

// -- Exports -------------------------------------------------------------------

export { loopRegionLengthLabel, loopRegionRangeLabel };
