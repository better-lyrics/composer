import { UNBOUNDED_TIME_RANGE } from "@braccato/insync/group-shared-timing";
import type { LineUpdate, LyricLine } from "@braccato/insync/line";
import { drawnSyllables } from "@braccato/insync/line-drawn-track";
import { roleWords } from "@braccato/insync/line-track";
import { mainTimingWrite, withRoleWords } from "@braccato/insync/line-track-writes";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { createWordTimingOps, type RetimeChange } from "@braccato/insync/timing-word-ops";
import type { BoundaryEdge } from "@braccato/insync/word-boundary";
import { createLine } from "@/test/factories";

// -- Retime seam --------------------------------------------------------------

type RetimeEdit = ReturnType<typeof createWordTimingOps>["retimeEdit"];

// Plans one Sync retime with no shared range and collects the update it writes.
function retimeInto(
  calls: LineUpdate[],
  retimeEdit: RetimeEdit,
  edge: BoundaryEdge,
  change: RetimeChange,
  lines: readonly LyricLine[],
  lineIdx: number,
  wordIdx: number,
): void {
  const line = lines[lineIdx];
  const update = line
    ? retimeEdit({ line, wordIdx, edge, change, range: UNBOUNDED_TIME_RANGE, splitChar: DEFAULT_SPLIT_CHARACTER })
    : null;
  if (update) calls.push(update);
}

// -- Factory instances --------------------------------------------------------

const wordsOps = createWordTimingOps({
  getWords: (line) => drawnSyllables(line, "main", DEFAULT_SPLIT_CHARACTER),
  writeWords: mainTimingWrite,
});
const bgOps = createWordTimingOps({
  getWords: (line) => roleWords(line, "bg"),
  writeWords: (line, words) => ({ tracks: withRoleWords(line, "bg", words).tracks }),
});

// -- Fixtures -----------------------------------------------------------------

// Trailing spaces mark word ends: without them these three read as one word
// split into three syllables, which is a different rolling-boundary case.
function makeLine() {
  return createLine({
    text: "a b c",
    words: [
      { text: "a", sep: " ", begin: 0, end: 1 },
      { text: "b", sep: " ", begin: 1, end: 2 },
      { text: "c", begin: 2, end: 3 },
    ],
  });
}

// -- Exports ------------------------------------------------------------------

export { bgOps, makeLine, retimeInto, wordsOps };
