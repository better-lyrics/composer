import type { LyricLine } from "@braccato/insync/line";
import { anyTrackBounds } from "@braccato/insync/line-bounds";
import { projectAudioSource } from "@/audio/project-audio-source";
import { mergeRanges, type PlayedRange, withoutSpans } from "@/domain/alignment/played-ranges";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";

// -- Constants ----------------------------------------------------------------

const MAX_CONTINUOUS_STEP_SECONDS = 1;

// -- State --------------------------------------------------------------------

let scope: { session: number; song: string | null } | null = null;
let closed: PlayedRange[] = [];
let open: PlayedRange | null = null;
let lastTime: number | null = null;

// -- Functions ----------------------------------------------------------------

function currentSong(): string | null {
  const audio = projectAudioSource(useAudioStore.getState());
  if (!audio) return null;
  return audio.kind === "file" ? `file:${audio.name}` : `youtube:${audio.videoId}`;
}

function followSongScope(): void {
  const session = useProjectStore.getState().projectSession;
  const song = currentSong();
  if (scope?.session === session && (scope.song === song || scope.song === null)) {
    scope.song = song;
    return;
  }
  scope = { session, song };
  closed = [];
  open = null;
  lastTime = null;
}

function notePlaybackTime(event: Event): void {
  const audio = event.currentTarget;
  if (!(audio instanceof HTMLMediaElement) || audio !== useAudioStore.getState().audioElement) return;
  if (event.type === "seeking" || audio.seeking || audio.muted || audio.volume === 0) {
    lastTime = null;
    return;
  }
  followSongScope();
  if (event.type === "playing") {
    lastTime = audio.currentTime;
    return;
  }
  if (audio.paused && event.type !== "pause") return;
  const time = audio.currentTime;
  if (lastTime !== null && time >= lastTime && time - lastTime <= MAX_CONTINUOUS_STEP_SECONDS) {
    if (open !== null && open[1] === lastTime) open[1] = time;
    else {
      if (open !== null) closed = mergeRanges([...closed, open]);
      open = [lastTime, time];
    }
  }
  lastTime = audio.paused ? null : time;
}

function playedRanges(): PlayedRange[] {
  if (scope?.session !== useProjectStore.getState().projectSession) followSongScope();
  const song = currentSong();
  if (scope?.song && song && scope.song !== song) return [];
  return mergeRanges(open === null ? closed : [...closed, open]);
}

function restorePlayedRanges(ranges: PlayedRange[]): void {
  followSongScope();
  closed = mergeRanges(ranges);
  open = null;
  lastTime = null;
}

function closePlayedRange(): boolean {
  if (!open || scope?.session !== useProjectStore.getState().projectSession || scope.song !== currentSong())
    return false;
  closed = mergeRanges([...closed, open]);
  open = null;
  return true;
}

function forgetPlayedLines(lines: readonly LyricLine[]): void {
  if (!lines.length) return;
  followSongScope();
  closed = withoutSpans(
    playedRanges(),
    lines.flatMap((line) => anyTrackBounds(line) ?? []),
  );
  open = null;
  lastTime = null;
}

// -- Exports ------------------------------------------------------------------

export { closePlayedRange, forgetPlayedLines, notePlaybackTime, playedRanges, restorePlayedRanges };
