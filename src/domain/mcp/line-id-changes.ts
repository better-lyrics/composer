import type { LyricLine } from "@braccato/insync/line";

// Reconciling typed text keeps a line's id with its timing, not with its row,
// so an edit can hand an id to another row. Agents address rows by id, so a
// reply names every id that moved.

// -- Types --------------------------------------------------------------------

interface LineIdChanges {
  /** For each line asked about whose row now has another id: that id. */
  lineIdChanges?: Record<string, string>;
  newLineIds?: string[];
  removedLineIds?: string[];
}

// -- Functions ----------------------------------------------------------------

function lineIdChanges(
  before: readonly LyricLine[],
  after: readonly LyricLine[],
  asked: readonly string[],
): LineIdChanges {
  const beforeIds = new Set(before.map((line) => line.id));
  const afterIds = new Set(after.map((line) => line.id));
  const newLineIds = after.flatMap((line) => (beforeIds.has(line.id) ? [] : [line.id]));
  const removedLineIds = before.flatMap((line) => (afterIds.has(line.id) ? [] : [line.id]));
  const moved: Record<string, string> = {};
  if (before.length === after.length) {
    const rowOf = new Map(before.map((line, row) => [line.id, row]));
    for (const lineId of asked) {
      const now = after[rowOf.get(lineId) ?? -1]?.id;
      if (now !== undefined && now !== lineId) moved[lineId] = now;
    }
  }
  return {
    ...(Object.keys(moved).length > 0 ? { lineIdChanges: moved } : {}),
    ...(newLineIds.length > 0 ? { newLineIds } : {}),
    ...(removedLineIds.length > 0 ? { removedLineIds } : {}),
  };
}

// -- Exports ------------------------------------------------------------------

export { lineIdChanges };
