import type { LyricLine } from "@braccato/insync/line";
import { loadVocalOnsets } from "@/audio/vocal-onset-snap-points";
import { optionalString, type ToolArgs } from "@/domain/mcp/tool-args";
import { pitchRuns, syllableActivity } from "@/domain/mcp/vocal-activity";
import type { PitchTrack } from "@/domain/pitch/track";
import { requireAudioFile } from "@/lib/mcp/clip-audio";
import { clipRange } from "@/lib/mcp/clip-range";
import { pitchTrack } from "@/lib/mcp/pitch-access";
import { openSong, requireOpenProject, requireSameSong } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { getSplitCharacter } from "@/utils/split-character";

// -- Constants ----------------------------------------------------------------

const MAX_ACTIVITY_SECONDS = 30;
const ACTIVITY_NOTES = [
  "voicedRuns: stretches the singer holds a pitch, split at breaths and at jumps over 5 semitones; contour samples every 50 ms.",
  "onsets: where a new sound starts in the vocal stem (consonants, note changes). Syllables usually begin at or just before one.",
  "syllables[].beginOffsetMs: the syllable's begin minus the nearest onset.",
];

// -- Types --------------------------------------------------------------------

interface VocalActivityInput {
  lines: readonly LyricLine[];
  track: PitchTrack;
  onsets: readonly number[];
  from: number;
  to: number;
}

// -- State --------------------------------------------------------------------

let songOnsets: { url: string; onsets: Promise<number[]> } | null = null;

// -- Functions ----------------------------------------------------------------

// The Timeline's onset snap points: detected over the whole stem, since the detector normalises across what it is given.
async function songVocalOnsets(url: string): Promise<number[]> {
  if (songOnsets?.url !== url) {
    const onsets = loadVocalOnsets({
      jobKey: useSeparationStore.getState().jobKey,
      vocalsUrl: url,
      signal: new AbortController().signal,
      onDetectionStart: () => undefined,
    });
    songOnsets = { url, onsets };
    onsets.catch(() => {
      if (songOnsets?.onsets === onsets) songOnsets = null;
    });
  }
  return (await songOnsets.onsets).map((t) => Math.round(t * 1000) / 1000);
}

function releaseVocalOnsets(): void {
  songOnsets = null;
}

/** How the timed syllables of a window sit against the stem's voiced runs and onsets. */
function vocalActivity(input: VocalActivityInput): Record<string, unknown> {
  const { lines, track, onsets, from, to } = input;
  return {
    voicedRuns: pitchRuns(track, from, to),
    onsets: onsets.filter((time) => time >= from && time <= to),
    syllables: syllableActivity(lines, track, onsets, from, to, getSplitCharacter()),
  };
}

// -- Tool ---------------------------------------------------------------------

/** The pitch lane and the vocal onsets over a range, and how each timed syllable sits against them. */
async function getVocalActivity(args: ToolArgs): Promise<unknown> {
  const song = openSong(requireOpenProject(optionalString(args, "projectId")));
  requireAudioFile();
  const { from, to } = clipRange(args, MAX_ACTIVITY_SECONDS);
  const pitch = await pitchTrack();
  if ("pending" in pitch) {
    return { pitch: "analysing", job: pitch.pending, next: "Call wait_for_job, then get_vocal_activity again." };
  }
  const url = useSeparationStore.getState().stemUrls.vocals!;
  // Syllables at the window's edges are matched against onsets just outside it too.
  const onsets = await songVocalOnsets(url);
  requireSameSong(song);
  const lines = useProjectStore.getState().lines;
  return {
    from,
    to,
    ...vocalActivity({ lines, track: pitch.track, onsets, from, to }),
    notes: ACTIVITY_NOTES,
  };
}

// -- Exports ------------------------------------------------------------------

export { ACTIVITY_NOTES, getVocalActivity, releaseVocalOnsets, songVocalOnsets, vocalActivity };
