// What an agent's syllable edits do to one timed track, checked as a whole:
// edits that only make sense together (a shared boundary moved from both
// sides) are judged on the result, never on the order they were listed in.

// -- Types --------------------------------------------------------------------

interface TimedSyllable {
  id: string;
  begin: number;
  end: number;
}

interface SyllableEdit {
  syllableId: string;
  begin?: number;
  end?: number;
  /** Moves the syllable, or only the edge given, by this many seconds. */
  shift?: number;
  edge?: "begin" | "end" | "both";
  /** Moves one edge to a time, and the neighbour's edge with it when the two touch: a shared boundary in one edit. */
  boundary?: { edge: "begin" | "end"; to: number };
}

interface PlannedSyllable {
  index: number;
  begin: number;
  end: number;
}

type SyllablePlan = { ok: true; words: PlannedSyllable[] } | { ok: false; error: string };

interface PlanLimits {
  minDuration: number;
  songEnd: number;
}

// -- Constants ----------------------------------------------------------------

const EPSILON = 1e-6;
// get_lines shows times to the millisecond, so edges closer than half of one are the same edge to an agent.
const SAME_EDGE = 0.0005;

// -- Functions ----------------------------------------------------------------

function round(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

function edited(word: TimedSyllable, edit: SyllableEdit): TimedSyllable {
  let { begin, end } = word;
  if (edit.shift !== undefined) {
    const edge = edit.edge ?? "both";
    if (edge !== "end") begin += edit.shift;
    if (edge !== "begin") end += edit.shift;
  }
  return { id: word.id, begin: round(edit.begin ?? begin), end: round(edit.end ?? end) };
}

// An edited edge an agent sent back as get_lines rounded it lands on the untouched neighbour's stored edge.
function snapToNeighbours(words: TimedSyllable[], changed: ReadonlySet<number>): void {
  for (let index = 1; index < words.length; index++) {
    const previous = words[index - 1];
    const word = words[index];
    const gap = word.begin - previous.end;
    if (gap === 0 || Math.abs(gap) >= SAME_EDGE || !(changed.has(index) || changed.has(index - 1))) continue;
    if (changed.has(index - 1) && !changed.has(index)) words[index - 1] = { ...previous, end: word.begin };
    else words[index] = { ...word, begin: previous.end };
  }
}

// Only edited syllables, and the boundaries they touch, are checked: auto-align and imports can leave others short.
function trackError(words: readonly TimedSyllable[], changed: ReadonlySet<number>, limits: PlanLimits): string | null {
  for (const [index, word] of words.entries()) {
    const previous = words[index - 1];
    if (previous && (changed.has(index) || changed.has(index - 1)) && word.begin < previous.end - EPSILON) {
      return `${previous.id} (ends ${round(previous.end)}) overlaps ${word.id} (begins ${round(word.begin)}). Move both edges of the shared boundary, or use boundaryTo.`;
    }
    if (!changed.has(index)) continue;
    if (word.begin < -EPSILON || word.end > limits.songEnd + EPSILON) {
      return `${word.id} would run outside the song (0 to ${round(limits.songEnd)} s).`;
    }
    if (word.end - word.begin < limits.minDuration - EPSILON) {
      return `${word.id} would last ${round(word.end - word.begin)} s; syllables last at least ${limits.minDuration} s.`;
    }
  }
  return null;
}

function planSyllableEdits(
  words: readonly TimedSyllable[],
  edits: readonly SyllableEdit[],
  limits: PlanLimits,
): SyllablePlan {
  const indexById = new Map(words.map((word, index) => [word.id, index]));
  const next = [...words];
  const changed = new Set<number>();
  for (const edit of edits) {
    const index = indexById.get(edit.syllableId);
    if (index === undefined) return { ok: false, error: `Unknown syllableId ${edit.syllableId} on this line.` };
    const { boundary } = edit;
    if (boundary) {
      const neighbour = boundary.edge === "end" ? index + 1 : index - 1;
      const touching = next[neighbour];
      const flush =
        touching &&
        Math.abs((boundary.edge === "end" ? touching.begin : touching.end) - next[index][boundary.edge]) < SAME_EDGE;
      if (flush) {
        const side = boundary.edge === "end" ? "begin" : "end";
        next[neighbour] = edited(touching, { syllableId: touching.id, [side]: boundary.to });
        changed.add(neighbour);
      }
      next[index] = edited(next[index], { ...edit, [boundary.edge]: boundary.to });
    } else {
      next[index] = edited(next[index], edit);
    }
    changed.add(index);
  }
  snapToNeighbours(next, changed);
  const error = trackError(next, changed, limits);
  if (error) return { ok: false, error };
  return {
    ok: true,
    words: [...changed]
      .toSorted((a, b) => a - b)
      .map((index) => ({ index, begin: next[index].begin, end: next[index].end })),
  };
}

// -- Exports ------------------------------------------------------------------

export type { PlannedSyllable, SyllableEdit };
export { planSyllableEdits };
