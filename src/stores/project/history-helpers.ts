import type { Agent } from "@braccato/insync/agent";
import type { HistoryNote } from "@braccato/insync/commands/command";
import type { LinkGroup } from "@braccato/insync/group";
import type { Part } from "@braccato/insync/part";
import type { DocPassthrough } from "@braccato/insync/passthrough";
import { isStructurallyEqual } from "@braccato/insync/structural-equal";
import type { SnapPoint } from "@/domain/snap-point/model";
import type { BeatGrid } from "@/domain/tempo/beat-grid";
import { deepFreeze } from "@/stores/project/deep-freeze";
import type { HistoryEntry, LyricBurst } from "@/stores/project/history-types";
import type { ProjectState } from "@/stores/project/types";
import { type DocLines, docOfLines } from "@/stores/project/with-body";

// -- Constants ----------------------------------------------------------------

const MAX_HISTORY_SIZE = 100;

// -- Snapshots ----------------------------------------------------------------

type SnapshotFields = Omit<HistoryEntry, "timestamp" | "note">;

function snapshotEntry(fields: SnapshotFields, note: HistoryNote | null): HistoryEntry {
  return deepFreeze({ ...snapshotFields(fields), timestamp: Date.now(), note });
}

function snapshotFields(entry: SnapshotFields): SnapshotFields {
  return {
    doc: entry.doc,
    lines: entry.lines,
    groups: entry.groups,
    agents: entry.agents,
    parts: entry.parts,
    passthrough: entry.passthrough,
    customSnapPoints: entry.customSnapPoints,
    beatGrid: entry.beatGrid,
    alignedTimings: entry.alignedTimings,
    alignedRuns: entry.alignedRuns,
    timingReviews: entry.timingReviews,
    agentTimings: entry.agentTimings,
    reviewFlags: entry.reviewFlags,
  };
}

function capHistory(history: HistoryEntry[]): HistoryEntry[] {
  if (history.length > MAX_HISTORY_SIZE) history.shift();
  return history;
}

// -- History Helper -----------------------------------------------------------

function commitHistory(
  state: ProjectState,
  changes: {
    body?: DocLines;
    groups?: LinkGroup[];
    agents?: Agent[];
    parts?: readonly Part[];
    passthrough?: DocPassthrough;
    customSnapPoints?: SnapPoint[];
    beatGrid?: BeatGrid | null;
    reviewFlags?: ProjectState["reviewFlags"];
    timingReviews?: ProjectState["timingReviews"];
  },
  options: { note?: HistoryNote } = {},
) {
  const next: SnapshotFields = {
    doc: changes.body?.doc ?? state.doc,
    lines: changes.body?.lines ?? state.lines,
    groups: changes.groups ?? state.groups,
    agents: changes.agents ?? state.agents,
    parts: changes.parts ?? state.parts,
    passthrough: changes.passthrough ?? state.passthrough,
    customSnapPoints: changes.customSnapPoints ?? state.customSnapPoints,
    alignedTimings: state.alignedTimings,
    alignedRuns: state.alignedRuns,
    timingReviews: changes.timingReviews ?? state.timingReviews,
    agentTimings: state.agentTimings,
    reviewFlags: changes.reviewFlags ?? state.reviewFlags,
    beatGrid: changes.beatGrid === undefined ? state.beatGrid : changes.beatGrid,
  };

  const newHistory = state.history.slice(0, state.historyIndex + 1);
  if (newHistory.length === 0 || state.isDirtySinceHistory) newHistory.push(snapshotEntry(state, state.pendingNote));
  newHistory.push(snapshotEntry(next, options.note ?? null));
  capHistory(newHistory);
  return {
    ...next,
    isDirty: true,
    isDirtySinceHistory: false,
    pendingNote: null,
    history: newHistory,
    historyIndex: newHistory.length - 1,
  };
}

function sameGridApartFromOffset(a: BeatGrid | null, b: BeatGrid | null): boolean {
  return a !== null && b !== null && isStructurallyEqual({ ...a, offsetMs: 0 }, { ...b, offsetMs: 0 });
}

const offsetNudgeSteps = new WeakSet<HistoryEntry>();

// Nudges in a row join one step, so a single undo returns to the offset before nudging.
function commitBeatGridOffset(state: ProjectState, grid: BeatGrid) {
  const index = state.historyIndex;
  const current = state.history[index];
  const previous = state.history[index - 1];
  const joinsStep =
    !state.isDirtySinceHistory &&
    index === state.history.length - 1 &&
    current !== undefined &&
    previous !== undefined &&
    offsetNudgeSteps.has(current) &&
    sameGridApartFromOffset(state.beatGrid, grid);
  if (!joinsStep) {
    const committed = commitHistory(state, { beatGrid: grid });
    offsetNudgeSteps.add(committed.history[committed.historyIndex]);
    return committed;
  }
  if (isStructurallyEqual(previous.beatGrid, grid)) {
    return { beatGrid: grid, isDirty: true, history: state.history.slice(0, index), historyIndex: index - 1 };
  }
  const joined = snapshotEntry({ ...state, beatGrid: grid }, null);
  offsetNudgeSteps.add(joined);
  return { beatGrid: grid, isDirty: true, history: state.history.with(index, joined) };
}

function commitPendingEdit(state: ProjectState, burst: LyricBurst) {
  if (!state.isDirtySinceHistory) return {};
  const newHistory = state.history.slice(0, state.historyIndex + 1);
  // Seed the pre-run baseline when a non-history mutation dirtied the store
  // before the run, otherwise undo would skip straight past it.
  const { lines, parts, passthrough, reviewFlags = state.reviewFlags } = burst;
  if (newHistory.length === 0 || burst.wasPending)
    newHistory.push(snapshotEntry({ ...state, doc: docOfLines(lines), lines, parts, passthrough, reviewFlags }, null));
  newHistory.push(snapshotEntry(state, state.pendingNote));
  capHistory(newHistory);
  return {
    isDirty: true,
    isDirtySinceHistory: false,
    pendingNote: null,
    history: newHistory,
    historyIndex: newHistory.length - 1,
  };
}

function snapPointsEqual(a: SnapPoint[], b: SnapPoint[]): boolean {
  return a.length === b.length && a.every((point, index) => point.id === b[index].id && point.time === b[index].time);
}

function commitSnapPointEdit(state: ProjectState, baseline: SnapPoint[]) {
  if (snapPointsEqual(baseline, state.customSnapPoints)) return {};
  const newHistory = state.history.slice(0, state.historyIndex + 1);
  const top = newHistory[newHistory.length - 1];
  if (newHistory.length === 0 || !top || !snapPointsEqual(baseline, top.customSnapPoints)) {
    newHistory.push(snapshotEntry({ ...state, customSnapPoints: baseline }, null));
  }
  newHistory.push(snapshotEntry(state, state.pendingNote));
  capHistory(newHistory);
  return {
    isDirty: true,
    isDirtySinceHistory: false,
    pendingNote: null,
    history: newHistory,
    historyIndex: newHistory.length - 1,
  };
}

// A pending edit becomes its own entry first so redo can return to it.
function undoState(state: ProjectState) {
  const pending = state.isDirtySinceHistory && state.historyIndex >= 0;
  if (!pending && state.historyIndex <= 0) return state;
  const history = pending
    ? capHistory([...state.history.slice(0, state.historyIndex + 1), snapshotEntry(state, state.pendingNote)])
    : state.history;
  const targetIndex = pending ? history.length - 2 : state.historyIndex - 1;
  return {
    ...snapshotFields(history[targetIndex]),
    history,
    historyIndex: targetIndex,
    isDirty: true,
    isDirtySinceHistory: false,
    pendingNote: null,
  };
}

function redoState(state: ProjectState) {
  if (state.historyIndex >= state.history.length - 1) return state;
  const targetIndex = state.historyIndex + 1;
  return {
    ...snapshotFields(state.history[targetIndex]),
    historyIndex: targetIndex,
    isDirty: true,
    isDirtySinceHistory: false,
    pendingNote: null,
  };
}

// Data that follows the lyrics joins the step that changed them, so undo never stops between the two.
// The amend writes the command's root fields too, or a step that deletes lines keeps parts that name them.
function amendCurrentStep(
  state: ProjectState,
  body:
    | (DocLines & Pick<ProjectState, "groups" | "agents" | "parts" | "passthrough" | "reviewFlags">)
    | Pick<ProjectState, "agentTimings" | "timingReviews">
    | Pick<ProjectState, "alignedTimings" | "alignedRuns" | "timingReviews">,
) {
  if (state.isDirtySinceHistory || state.historyIndex < 0) return { ...body, isDirty: true, isDirtySinceHistory: true };
  const current = state.history[state.historyIndex];
  return {
    ...body,
    isDirty: true,
    history: state.history.with(state.historyIndex, snapshotEntry({ ...state, ...body }, current.note)),
  };
}

function withoutLineIds(previous: ProjectState["timingReviews"], ids: readonly string[]) {
  let next = previous;
  for (const id of ids) {
    if (next[id] === undefined) continue;
    if (next === previous) next = { ...previous };
    delete next[id];
  }
  return next;
}

function recordTimingStep(
  state: ProjectState,
  timings:
    | Pick<ProjectState, "agentTimings" | "agentModels">
    | Pick<ProjectState, "alignedTimings" | "alignedRuns" | "alignedWith">,
  ids: readonly string[],
) {
  const timingReviews = withoutLineIds(state.timingReviews, ids);
  const agentTimings = "agentTimings" in timings ? timings.agentTimings : withoutLineIds(state.agentTimings, ids);
  return amendCurrentStep(state, { ...timings, timingReviews, agentTimings });
}

function commitTimingReviews(state: ProjectState, reviews: ProjectState["timingReviews"]) {
  const timingReviews = { ...state.timingReviews, ...reviews };
  if (isStructurallyEqual(state.timingReviews, timingReviews)) return state;
  return commitHistory(state, { timingReviews }, { note: { command: "review timing", args: [] } });
}

function commitReviewFlags(state: ProjectState, reviewFlags: ProjectState["reviewFlags"]) {
  if (isStructurallyEqual(state.reviewFlags, reviewFlags)) return state;
  return commitHistory(state, { reviewFlags }, { note: { command: "review flags", args: [] } });
}

function canUndoFrom(state: ProjectState): boolean {
  return state.historyIndex > 0 || (state.isDirtySinceHistory && state.historyIndex >= 0);
}

// -- Exports ------------------------------------------------------------------

export {
  amendCurrentStep,
  canUndoFrom,
  commitBeatGridOffset,
  commitHistory,
  commitPendingEdit,
  commitReviewFlags,
  commitSnapPointEdit,
  commitTimingReviews,
  MAX_HISTORY_SIZE,
  recordTimingStep,
  redoState,
  undoState,
};
