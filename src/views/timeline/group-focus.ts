import type { LinkGroup } from "@braccato/insync/group";
import { instanceStart, sharesTiming } from "@braccato/insync/group-shared-timing";
import { instanceBounds } from "@braccato/insync/instance-bounds";
import { instanceIndicesOf, linesOfInstance } from "@braccato/insync/instance-enumerate";
import { belongsToInstance } from "@braccato/insync/instance-predicates";
import type { LyricLine } from "@braccato/insync/line";
import type { Bounds } from "@braccato/insync/word-bounds";

// -- Types --------------------------------------------------------------------

interface GroupFocus {
  groupId: string;
  hearInstanceIdx: number;
}

interface ScrollRange {
  min: number;
  max: number;
}

// -- Constants ----------------------------------------------------------------

const FOCUS_SCROLL_MARGIN_PX = 64;

// -- State --------------------------------------------------------------------

// The follow loop asks both every frame while a group is open; each answer holds until the lines or the focus change.
const lastEffectiveFocus: { lines: readonly LyricLine[] | null; focus: GroupFocus | null; shown: GroupFocus | null } = {
  lines: null,
  focus: null,
  shown: null,
};
const lastFocusBounds: {
  lines: readonly LyricLine[] | null;
  groupId: string;
  hearInstanceIdx: number;
  bounds: Bounds | null;
} = { lines: null, groupId: "", hearInstanceIdx: -1, bounds: null };

// -- Functions ----------------------------------------------------------------

function isInFocus(line: LyricLine, focus: GroupFocus | null): boolean {
  return focus === null || belongsToInstance(line, focus.groupId, focus.hearInstanceIdx);
}

function effectiveFocus(lines: readonly LyricLine[], focus: GroupFocus | null): GroupFocus | null {
  if (focus === null) return null;
  if (lastEffectiveFocus.lines === lines && lastEffectiveFocus.focus === focus) return lastEffectiveFocus.shown;
  const shown = lines.some((line) => isInFocus(line, focus)) ? focus : null;
  Object.assign(lastEffectiveFocus, { lines, focus, shown });
  return shown;
}

function canHearInstance(lines: readonly LyricLine[], group: LinkGroup, instanceIdx: number): boolean {
  return sharesTiming(group, instanceIdx) && instanceStart(lines, group.id, instanceIdx) !== null;
}

function heardInstances(lines: readonly LyricLine[], group: LinkGroup): number[] {
  return instanceIndicesOf(lines, group.id).filter((instanceIdx) => canHearInstance(lines, group, instanceIdx));
}

function adjacentInstance(instances: readonly number[], current: number, direction: 1 | -1): number | null {
  if (instances.length < 2) return null;
  return instances[(instances.indexOf(current) + direction + instances.length) % instances.length];
}

function adjacentHeardInstance(
  lines: readonly LyricLine[],
  group: LinkGroup,
  heardInstanceIdx: number,
  direction: 1 | -1,
): number | null {
  if (!canHearInstance(lines, group, heardInstanceIdx)) return null;
  return adjacentInstance(heardInstances(lines, group), heardInstanceIdx, direction);
}

function instanceSpan(lines: readonly LyricLine[], groupId: string, instanceIdx: number): Bounds | null {
  return instanceBounds(linesOfInstance(lines, groupId, instanceIdx));
}

function focusBounds(lines: readonly LyricLine[], focus: GroupFocus): Bounds | null {
  const { groupId, hearInstanceIdx } = focus;
  const last = lastFocusBounds;
  if (last.lines === lines && last.groupId === groupId && last.hearInstanceIdx === hearInstanceIdx) return last.bounds;
  const bounds = instanceSpan(lines, groupId, hearInstanceIdx);
  Object.assign(last, { lines, groupId, hearInstanceIdx, bounds });
  return bounds;
}

function focusScrollRange(span: Bounds, zoom: number, visibleTrackWidth: number): ScrollRange {
  const min = Math.max(0, span.begin * zoom - FOCUS_SCROLL_MARGIN_PX);
  const max = Math.max(min, span.end * zoom + FOCUS_SCROLL_MARGIN_PX - visibleTrackWidth);
  return { min, max };
}

function fittedFocusZoom(span: Bounds, visibleTrackWidth: number): number | null {
  const room = visibleTrackWidth - 2 * FOCUS_SCROLL_MARGIN_PX;
  const length = span.end - span.begin;
  return room > 0 && length > 0 ? room / length : null;
}

function clampScrollLeft(scrollLeft: number, range: ScrollRange): number {
  return Math.min(range.max, Math.max(range.min, scrollLeft));
}

// -- Exports ------------------------------------------------------------------

export type { GroupFocus, ScrollRange };
export {
  adjacentHeardInstance,
  adjacentInstance,
  canHearInstance,
  clampScrollLeft,
  effectiveFocus,
  FOCUS_SCROLL_MARGIN_PX,
  fittedFocusZoom,
  focusBounds,
  focusScrollRange,
  heardInstances,
  instanceSpan,
  isInFocus,
};
