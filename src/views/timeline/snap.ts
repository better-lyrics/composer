import type { LyricLine } from "@braccato/insync/line";
import { mainBounds } from "@braccato/insync/line-bounds";
import { drawnSyllables } from "@braccato/insync/line-drawn-track";
import { isLineSynced } from "@braccato/insync/line-predicates";
import { lineText } from "@braccato/insync/line-text";
import { mainTrack, timedSyllables } from "@braccato/insync/line-track";
import { type GridPoint, gridPointLabel } from "@/domain/tempo/grid-points";
import { SNAP_SWITCH_SETTING, type SnapSettings, type SnapSource, type SnapSwitchKey } from "@/stores/settings-snap";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types ---------------------------------------------------------------------

type AnchorKind =
  | "word-begin"
  | "word-end"
  | "line-begin"
  | "line-end"
  | "playhead"
  | "vocal-onset"
  | "custom"
  | "beat";

interface SnapAnchor {
  t: number;
  kind: AnchorKind;
  label: string;
  lineId?: string;
  wordIndex?: number;
  track?: "word" | "bg";
}

type SelfKey = string;

type ActiveSnapSources = Pick<SnapSettings, "timelineSnap" | SnapSwitchKey>;

interface FindSnapShiftArgs {
  edges: number[];
  anchors: SnapAnchor[];
  zoom: number;
  thresholdPx: (anchor: SnapAnchor) => number;
  overlapCheck?: (shift: number) => boolean;
  invertCheck?: (shift: number) => boolean;
}

interface SnapResult {
  shift: number;
  anchor: SnapAnchor | null;
}

interface CandidateSnap {
  shift: number;
  distPx: number;
  anchor: SnapAnchor;
}

// -- Self-key helper -----------------------------------------------------------

function selfKey(lineId: string, wordIndex: number, track: "word" | "bg"): SelfKey {
  return `${lineId}:${wordIndex}:${track}`;
}

// -- Anchor collection ---------------------------------------------------------

function collectSnapAnchors(
  lines: LyricLine[],
  selfIds: Set<SelfKey>,
  playheadTime: number | null,
  vocalOnsetTimes: number[] = [],
  customSnapTimes: number[] = [],
): SnapAnchor[] {
  const anchors: SnapAnchor[] = [];

  for (const line of lines) {
    const words = timedSyllables(mainTrack(line));
    const wordCount = words.length;
    const wordTimed = wordCount > 0;

    if (wordTimed) {
      for (let i = 0; i < wordCount; i++) {
        const word = words[i];
        if (!selfIds.has(selfKey(line.id, i, "word"))) {
          anchors.push({
            t: word.begin,
            kind: "word-begin",
            label: word.text + word.sep,
            lineId: line.id,
            wordIndex: i,
            track: "word",
          });
          anchors.push({
            t: word.end,
            kind: "word-end",
            label: word.text + word.sep,
            lineId: line.id,
            wordIndex: i,
            track: "word",
          });
        }
      }
    }

    const bgWords = drawnSyllables(line, "bg", getSplitCharacter());
    const bgCount = bgWords.length;
    if (bgCount > 0) {
      for (let i = 0; i < bgCount; i++) {
        const word = bgWords[i];
        if (!selfIds.has(selfKey(line.id, i, "bg"))) {
          anchors.push({
            t: word.begin,
            kind: "word-begin",
            label: word.text + word.sep,
            lineId: line.id,
            wordIndex: i,
            track: "bg",
          });
          anchors.push({
            t: word.end,
            kind: "word-end",
            label: word.text + word.sep,
            lineId: line.id,
            wordIndex: i,
            track: "bg",
          });
        }
      }
    }

    const span = !wordTimed && isLineSynced(line) ? mainBounds(line) : null;
    if (span && !selfIds.has(selfKey(line.id, 0, "word"))) {
      anchors.push({ t: span.begin, kind: "line-begin", label: lineText(line, getSplitCharacter()), lineId: line.id });
      anchors.push({ t: span.end, kind: "line-end", label: lineText(line, getSplitCharacter()), lineId: line.id });
    }
  }

  if (playheadTime !== null) {
    anchors.push({ t: playheadTime, kind: "playhead", label: "playhead" });
  }

  anchors.push(...vocalOnsetAnchors(vocalOnsetTimes));

  for (const t of customSnapTimes) {
    if (Number.isFinite(t) && t >= 0) anchors.push({ t, kind: "custom", label: "custom" });
  }

  anchors.sort((a, b) => a.t - b.t);
  return anchors;
}

function vocalOnsetAnchors(times: readonly number[]): SnapAnchor[] {
  const anchors: SnapAnchor[] = [];
  for (const t of times) {
    if (Number.isFinite(t) && t >= 0) anchors.push({ t, kind: "vocal-onset", label: "vocal onset" });
  }
  return anchors;
}

function beatAnchors(points: readonly GridPoint[]): SnapAnchor[] {
  return points.map((point) => ({ t: point.t, kind: "beat", label: gridPointLabel(point) }));
}

function snapSourceOf(kind: AnchorKind): SnapSource {
  switch (kind) {
    case "custom":
      return "markers";
    case "vocal-onset":
      return "onsets";
    case "beat":
      return "beats";
    case "playhead":
      return "playhead";
    default:
      return "words";
  }
}

function activeSnapAnchors(anchors: SnapAnchor[], sources: ActiveSnapSources): SnapAnchor[] {
  if (!sources.timelineSnap) return [];
  const switches = Object.values(SNAP_SWITCH_SETTING);
  if (switches.every((key) => sources[key])) return anchors;
  return anchors.filter((anchor) => sources[SNAP_SWITCH_SETTING[snapSourceOf(anchor.kind)]]);
}

// -- Snap resolution -----------------------------------------------------------

function findSnapShift(args: FindSnapShiftArgs): SnapResult {
  const { edges, anchors, zoom, thresholdPx, overlapCheck, invertCheck } = args;
  if (anchors.length === 0 || edges.length === 0) return { shift: 0, anchor: null };

  const candidates: CandidateSnap[] = [];
  for (const edge of edges) {
    for (const anchor of anchors) {
      const shift = anchor.t - edge;
      const distPx = Math.abs(shift) * zoom;
      if (distPx <= thresholdPx(anchor)) {
        candidates.push({ shift, distPx, anchor });
      }
    }
  }

  if (candidates.length === 0) return { shift: 0, anchor: null };

  candidates.sort((a, b) => {
    if (a.distPx !== b.distPx) return a.distPx - b.distPx;
    if (a.anchor.kind === "playhead" && b.anchor.kind !== "playhead") return -1;
    if (b.anchor.kind === "playhead" && a.anchor.kind !== "playhead") return 1;
    return 0;
  });

  for (const candidate of candidates) {
    if (overlapCheck && !overlapCheck(candidate.shift)) continue;
    if (invertCheck && !invertCheck(candidate.shift)) continue;
    return { shift: candidate.shift, anchor: candidate.anchor };
  }

  return { shift: 0, anchor: null };
}

// -- Exports -------------------------------------------------------------------

export type { SnapAnchor };
export { activeSnapAnchors, beatAnchors, collectSnapAnchors, findSnapShift, selfKey, snapSourceOf, vocalOnsetAnchors };
