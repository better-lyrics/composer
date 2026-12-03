import { wouldDropCrossInstance } from "./cross-instance";
import { instanceKey } from "./instance-key";
import { isLinked, isSlotLine, type SlotLine } from "./instance-predicates";
import type { LyricLine } from "./line";

// -- Functions ----------------------------------------------------------------

// An instance takes a move between two of its template lines only whole, so where another instance follows the
// template at just one of the two lines, that line becomes its instance's own instead of diverging from the template.
function linesMissingTheirPair(lines: readonly LyricLine[], pairs: readonly SlotLine[][]): string[] {
  if (pairs.length === 0) return [];
  const slotKey = (groupId: string, instanceIdx: number, slot: number) =>
    `${instanceKey(groupId, instanceIdx)}\u0000${slot}`;
  const groupIds = new Set(pairs.map(([line]) => line.groupId));
  const instancesByGroup = new Map<string, Set<number>>();
  const attached = new Map<string, SlotLine>();
  for (const line of lines) {
    if (!isLinked(line) || !groupIds.has(line.groupId)) continue;
    instancesByGroup.set(line.groupId, (instancesByGroup.get(line.groupId) ?? new Set()).add(line.instanceIdx));
    if (isSlotLine(line)) attached.set(slotKey(line.groupId, line.instanceIdx, line.templateLineIdx), line);
  }
  return pairs.flatMap(([source, target]) =>
    [...(instancesByGroup.get(source.groupId) ?? [])].flatMap((instanceIdx) => {
      const [from, to] = [source, target].map((line) =>
        attached.get(slotKey(line.groupId, instanceIdx, line.templateLineIdx)),
      );
      const lone = from && to ? undefined : (from ?? to);
      return lone ? [lone.id] : [];
    }),
  );
}

// Text moved between a group line and a line of any other instance, or of none, or a detached one, makes that group
// line its instance's own; text moved inside one instance changes its template.
function linesLeavingTheirTemplate(
  lines: readonly LyricLine[],
  moves: readonly { sourceLineId: string; targetLineId: string }[],
  linesById: Map<string, LyricLine>,
): Set<string> {
  const leaving = new Set<string>();
  const pairs: SlotLine[][] = [];
  for (const move of moves) {
    const source = linesById.get(move.sourceLineId);
    const target = linesById.get(move.targetLineId);
    if (!source || !target || source.id === target.id) continue;
    if (!wouldDropCrossInstance(source, target) && !source.detached === !target.detached) {
      if (isSlotLine(source) && isSlotLine(target)) pairs.push([source, target]);
      continue;
    }
    for (const line of [source, target]) if (isLinked(line) && !line.detached) leaving.add(line.id);
  }
  for (const id of linesMissingTheirPair(lines, pairs)) leaving.add(id);
  return leaving;
}

// -- Exports ------------------------------------------------------------------

export { linesLeavingTheirTemplate };
