import type { Bounds } from "@braccato/insync/word-bounds";
import { type RefObject, useEffect, useEffectEvent } from "react";
import { OUTSIDE_FOCUS_ATTRIBUTE } from "@/views/preview/lyrics-layout";

// -- Interfaces ----------------------------------------------------------------

interface TimedLineElement {
  element: Element;
  startSeconds: number;
}

// -- Constants -----------------------------------------------------------------

const FOCUS_EDGE_TOLERANCE_SECONDS = 0.005;

// -- Functions -----------------------------------------------------------------

function isOutsideFocus(time: number, range: Bounds): boolean {
  return time < range.begin - FOCUS_EDGE_TOLERANCE_SECONDS || time > range.end + FOCUS_EDGE_TOLERANCE_SECONDS;
}

// Returns whether any line's mark changed.
function markLinesOutsideFocus(lines: Iterable<TimedLineElement>, range: Bounds | null): boolean {
  let changed = false;
  for (const { element, startSeconds } of lines) {
    const outside = range !== null && isOutsideFocus(startSeconds, range);
    if (element.hasAttribute(OUTSIDE_FOCUS_ATTRIBUTE) === outside) continue;
    element.toggleAttribute(OUTSIDE_FOCUS_ATTRIBUTE, outside);
    changed = true;
  }
  return changed;
}

// -- Hooks ---------------------------------------------------------------------

// Keeps `latestRangeRef` current so a renderer can re-mark the lines it rebuilds later.
function useFocusFade(
  focusRange: Bounds | null,
  latestRangeRef: RefObject<Bounds | null>,
  markLines: (range: Bounds | null) => void,
): void {
  const markOnChange = useEffectEvent(markLines);
  const begin = focusRange?.begin;
  const end = focusRange?.end;
  useEffect(() => {
    const range = begin === undefined || end === undefined ? null : { begin, end };
    latestRangeRef.current = range;
    markOnChange(range);
  }, [begin, end, latestRangeRef]);
}

// -- Exports -------------------------------------------------------------------

export type { TimedLineElement };
export { isOutsideFocus, markLinesOutsideFocus, useFocusFade };
