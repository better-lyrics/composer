import { selectionBounds } from "@braccato/insync/selection-bounds";
import { sameAddress } from "@braccato/insync/selection-identity";
import { lineWordSelections } from "@braccato/insync/selection-line-selections";
import type { LoopRegion } from "@braccato/insync/selection-loop-region";
import type { SyllableAddress } from "@braccato/insync/selection-model";
import { playbackRange } from "@braccato/insync/selection-playback-range";
import type { Bounds } from "@braccato/insync/word-bounds";
import type { SeekReveal } from "@/audio/seek-reveal-intent";
import { noteGuideSignal } from "@/lib/guide-signals";
import { livePlaybackTime, useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { getSplitCharacter } from "@/utils/split-character";
import { currentEffectiveFocus } from "@/views/timeline/effective-focus";
import { focusBounds } from "@/views/timeline/group-focus";
import { soloPlayStart } from "@/views/timeline/solo-playback";
import { type SelectionPlaybackMode, useTimelineStore } from "@/views/timeline/timeline-store";

// -- State --------------------------------------------------------------------

let skipRegionAdoption = false;

// A play() that never starts reverts to paused, so the skip must not outlive it.
useAudioStore.subscribe((state, previous) => {
  if (previous.isPlaying && !state.isPlaying) skipRegionAdoption = false;
});

// -- Reads --------------------------------------------------------------------

function currentSelectionBounds(): Bounds | null {
  return selectionBounds(
    useProjectStore.getState().lines,
    useTimelineStore.getState().selectedWords,
    getSplitCharacter(),
  );
}

function currentPlaybackRange(): Bounds | null {
  const focus = currentEffectiveFocus();
  const { selectionPlayback, loopRegion } = useTimelineStore.getState();
  const playing = selectionPlayback !== null;
  return playbackRange({
    region: playing ? loopRegion : null,
    selection: playing ? currentSelectionBounds() : null,
    focus: focus ? focusBounds(useProjectStore.getState().lines, focus) : null,
    leadIn: useSettingsStore.getState().selectionLeadIn,
    duration: useAudioStore.getState().duration,
  });
}

function loopsRange(
  selectionPlayback: SelectionPlaybackMode | null,
  loopOpenGroup: boolean,
  loopRegion: LoopRegion | null,
): boolean {
  if (selectionPlayback !== null) return selectionPlayback === "loop";
  return loopRegion ? loopRegion.loops : loopOpenGroup;
}

// A paused region only arms the next play; until it plays, the open group keeps its own loop setting.
function currentlyLoops(): boolean {
  return loopsRange(useTimelineStore.getState().selectionPlayback, useSettingsStore.getState().loopOpenGroup, null);
}

// -- Actions ------------------------------------------------------------------

function playSelection(mode: SelectionPlaybackMode = "once"): boolean {
  if (!currentSelectionBounds()) return false;
  useTimelineStore.getState().setSelectionPlayback(mode);
  const range = currentPlaybackRange();
  if (!range) return false;
  const audio = useAudioStore.getState();
  audio.seekTo(range.begin);
  audio.setIsPlaying(true);
  return true;
}

function loopSelection(): boolean {
  return playSelection("loop");
}

function stopSelectionPlayback({ pause }: { pause: boolean }): void {
  useTimelineStore.getState().setSelectionPlayback(null);
  if (pause) useAudioStore.getState().setIsPlaying(false);
}

function playLoopRegion(mode: SelectionPlaybackMode): boolean {
  const { loopRegion, setLoopRegion, setSelectionPlayback } = useTimelineStore.getState();
  if (!loopRegion) return false;
  setLoopRegion({ ...loopRegion, loops: mode === "loop" });
  setSelectionPlayback(mode);
  const audio = useAudioStore.getState();
  const start = soloPlayStart(livePlaybackTime(), loopRegion);
  if (start !== null) audio.seekTo(start);
  audio.setIsPlaying(true);
  return true;
}

// Plain playback from a point: ends any selection playback and leaves a drawn region alone.
// Only a play that starts from paused fires the adoption, so only that one may skip it.
function skipLoopRegionOnNextPlay(): void {
  skipRegionAdoption = !useAudioStore.getState().isPlaying && useTimelineStore.getState().loopRegion !== null;
}

// An open group still bounds plain playback; already-playing audio fires no play event to enforce it.
function playPlain(from: number, reveal?: SeekReveal): number {
  stopSelectionPlayback({ pause: false });
  skipLoopRegionOnNextPlay();
  const range = currentPlaybackRange();
  const start = (range && soloPlayStart(from, range)) ?? from;
  const audio = useAudioStore.getState();
  audio.seekTo(start, reveal);
  audio.setIsPlaying(true);
  return start;
}

// Transport Play on the Timeline plays a drawn region, looped or once as its Loop toggle says.
function adoptLoopRegionForPlay(): void {
  if (skipRegionAdoption) {
    skipRegionAdoption = false;
    return;
  }
  const { loopRegion, selectionPlayback, setSelectionPlayback } = useTimelineStore.getState();
  if (!loopRegion || selectionPlayback !== null || useProjectStore.getState().activeTab !== "timeline") return;
  setSelectionPlayback(loopRegion.loops ? "loop" : "once");
}

// Drawing prepares the loop: Loop on, playhead at the start; audio already playing jumps in.
function commitDrawnLoopRegion(bounds: Bounds): void {
  const timeline = useTimelineStore.getState();
  const audio = useAudioStore.getState();
  timeline.setLoopRegion({ begin: bounds.begin, end: bounds.end, loops: true });
  timeline.setSelectionPlayback(audio.isPlaying ? "loop" : null);
  audio.seekTo(bounds.begin);
}

function clearLoopRegion(): void {
  const { loopRegion, loopRegionDrag, selectionPlayback, setLoopRegion, setLoopRegionDrag } =
    useTimelineStore.getState();
  if (loopRegionDrag) setLoopRegionDrag(null);
  if (!loopRegion) return;
  if (selectionPlayback !== null) stopSelectionPlayback({ pause: false });
  setLoopRegion(null);
}

function noteLoopOn(): void {
  const { selectionPlayback, loopRegion } = useTimelineStore.getState();
  if (loopsRange(selectionPlayback, useSettingsStore.getState().loopOpenGroup, loopRegion)) {
    noteGuideSignal("timeline.loop");
  }
}

function toggleLoop(): void {
  const { selectionPlayback, setSelectionPlayback, loopRegion, setLoopRegion } = useTimelineStore.getState();
  if (selectionPlayback !== null) {
    const next = selectionPlayback === "loop" ? "once" : "loop";
    setSelectionPlayback(next);
    if (loopRegion) setLoopRegion({ ...loopRegion, loops: next === "loop" });
  } else if (loopRegion) {
    setLoopRegion({ ...loopRegion, loops: !loopRegion.loops });
  } else {
    useSettingsStore.getState().toggle("loopOpenGroup");
  }
  noteLoopOn();
}

// Away from the Timeline only a range that is already running can change.
function toggleActiveRangeLoop(): void {
  if (useTimelineStore.getState().selectionPlayback === null && currentEffectiveFocus() === null) return;
  toggleLoop();
}

function toggleLoopShortcut(): void {
  if (useProjectStore.getState().activeTab === "timeline") toggleRangeLoop();
  else toggleActiveRangeLoop();
}

// Same order as Play: a playing range, then a drawn region, then a timed selection, then the open group.
function toggleRangeLoop(): boolean {
  if (useTimelineStore.getState().selectionPlayback !== null) {
    toggleLoop();
    return true;
  }
  if (playLoopRegion("loop") || loopSelection()) {
    noteGuideSignal("timeline.loop");
    return true;
  }
  if (currentEffectiveFocus() === null) return false;
  toggleLoop();
  return true;
}

function selectWordUnlessSelected(target: SyllableAddress): void {
  const { selectedWords, setSelectedWords } = useTimelineStore.getState();
  if (!selectedWords.some((selected) => sameAddress(selected, target))) setSelectedWords([target]);
}

function selectLine(lineId: string): void {
  const line = useProjectStore.getState().lines.find((candidate) => candidate.id === lineId);
  if (line) useTimelineStore.getState().setSelectedWords(lineWordSelections(line, getSplitCharacter()));
}

// -- Exports ------------------------------------------------------------------

export {
  adoptLoopRegionForPlay,
  clearLoopRegion,
  commitDrawnLoopRegion,
  currentlyLoops,
  currentPlaybackRange,
  currentSelectionBounds,
  loopSelection,
  loopsRange,
  playLoopRegion,
  playPlain,
  playSelection,
  selectLine,
  selectWordUnlessSelected,
  skipLoopRegionOnNextPlay,
  stopSelectionPlayback,
  toggleLoop,
  toggleLoopShortcut,
};
