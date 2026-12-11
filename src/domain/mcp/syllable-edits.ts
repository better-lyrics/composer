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

// Only edited syllables, and the boundaries they touch, are checked: auto-align and imports can leave others short.
function trackError(words: readonly TimedSyllable[], changed: ReadonlySet<number>, limits: PlanLimits): string | null {
  for (const [index, word] of words.entries()) {
    const previous = words[index - 1];
    if (previous && (changed.has(index) || changed.has(index - 1)) && word.begin < previous.end - EPSILON) {
      return `${previous.id} (ends ${previous.end}) overlaps ${word.id} (begins ${word.begin}). Move both edges of the shared boundary.`;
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
    next[index] = edited(next[index], edit);
    changed.add(index);
  }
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

export type { SyllableEdit };
export { planSyllableEdits };
