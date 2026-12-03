import { instanceBounds } from "@braccato/insync/instance-bounds";
import { instancePositionsByLineId } from "@braccato/insync/instance-enumerate";
import { lineInstanceKey } from "@braccato/insync/instance-key";
import { isLinked } from "@braccato/insync/instance-predicates";
import type { LyricLine } from "@braccato/insync/line";
import { effectiveFocus, type GroupFocus, isInFocus } from "@/views/timeline/group-focus";
import { timelineDrawnLines } from "@/views/timeline/timeline-drawn-lines";

// -- Interfaces ---------------------------------------------------------------

interface GroupHeaderRow {
  kind: "group-header";
  groupId: string;
  instanceIdx: number;
  ordinal: number;
  totalInstances: number;
  lineCount: number;
  instanceStart: number;
  instanceEnd: number;
  firstLineId: string;
}

interface LineDrawnRow {
  kind: "line";
  line: LyricLine;
  lineIndex: number;
}

type DrawnRow = GroupHeaderRow | LineDrawnRow;

// -- Functions ----------------------------------------------------------------

function getDrawnRows(lines: LyricLine[], focus: GroupFocus | null = null): DrawnRow[] {
  const drawn = timelineDrawnLines(lines);
  const positions = instancePositionsByLineId(lines);
  const rows: DrawnRow[] = [];
  let bufferStart = 0;
  let currentKey: string | null = null;

  const flushBuffer = (endExclusive: number) => {
    if (bufferStart >= endExclusive) return;
    const slice = drawn.slice(bufferStart, endExclusive);
    const first = slice[0];

    if (isLinked(first)) {
      const bounds = instanceBounds(slice);
      const position = positions.get(first.id);
      if (bounds && position) {
        rows.push({
          kind: "group-header",
          groupId: first.groupId,
          instanceIdx: first.instanceIdx,
          ordinal: position.ordinal,
          totalInstances: position.count,
          lineCount: slice.length,
          instanceStart: bounds.begin,
          instanceEnd: bounds.end,
          firstLineId: first.id,
        });
      }
    }
    for (let i = 0; i < slice.length; i++) {
      rows.push({ kind: "line", line: slice[i], lineIndex: bufferStart + i });
    }
  };

  for (let i = 0; i < drawn.length; i++) {
    const line = drawn[i];
    const key = lineInstanceKey(line);
    if (key !== currentKey) {
      flushBuffer(i);
      bufferStart = i;
      currentKey = key;
    }
  }
  flushBuffer(drawn.length);

  const shownFocus = effectiveFocus(lines, focus);
  if (shownFocus === null) return rows;
  return rows.filter((row) => row.kind === "line" && isInFocus(row.line, shownFocus));
}

// -- Exports ------------------------------------------------------------------

export type { DrawnRow, GroupHeaderRow };
export { getDrawnRows };
