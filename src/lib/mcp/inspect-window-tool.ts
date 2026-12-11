import type { LyricLine } from "@braccato/insync/line";
import { lineView } from "@/domain/mcp/line-view";
import { optionalInteger, optionalString, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";
import { requireAudioFile, sourcePcm } from "@/lib/mcp/clip-audio";
import { clipRange } from "@/lib/mcp/clip-range";
import { cuedClip, speedOf } from "@/lib/mcp/listen-tool";
import { pitchTrack } from "@/lib/mcp/pitch-access";
import { overlaps } from "@/lib/mcp/read-tools";
import { MediaResult, textContent } from "@/lib/mcp/tool-content";
import { openSong, requireOpenProject, requireSameSong } from "@/lib/mcp/tool-project";
import { ACTIVITY_NOTES, songVocalOnsets, vocalActivity } from "@/lib/mcp/vocal-activity-tool";
import { DEFAULT_WIDTH, timelineView } from "@/lib/mcp/view-timeline-tool";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { getSplitCharacter } from "@/utils/split-character";

// One refine step in one call: the cued vocals, the Timeline image, the onsets
// and voiced runs, and the syllables to edit, all read at the same moment.

// -- Constants ----------------------------------------------------------------

const MAX_INSPECT_SECONDS = 10;

// -- Functions ----------------------------------------------------------------

// What set_word_timing needs for each line in the window, without its languages and issues.
function windowLines(lines: readonly LyricLine[], from: number, to: number): unknown[] {
  return lines.flatMap((line, index) => {
    if (!overlaps(line, from, to)) return [];
    const { lineId, number, text, timingVersion, begin, end, syllables, backgroundSyllables } = lineView(
      line,
      index,
      getSplitCharacter(),
    );
    return [{ lineId, number, text, timingVersion, begin, end, syllables, backgroundSyllables }];
  });
}

// -- Tool ---------------------------------------------------------------------

async function inspectWindow(args: ToolArgs): Promise<unknown> {
  const song = openSong(requireOpenProject(optionalString(args, "projectId")));
  requireAudioFile();
  const vocals = useSeparationStore.getState().stemUrls.vocals;
  if (!vocals) throw new ToolInputError("inspect_window needs the vocal stem: call separate_vocals first.");
  const speed = speedOf(args.speed);
  const { from, to } = clipRange(args, MAX_INSPECT_SECONDS);
  const width = optionalInteger(args, "width", DEFAULT_WIDTH, 400, 2400);
  const pitch = await pitchTrack();
  if ("pending" in pitch) {
    return { pitch: "analysing", job: pitch.pending, next: "Call wait_for_job, then inspect_window again." };
  }
  const [pcm, onsets] = await Promise.all([sourcePcm("vocals"), songVocalOnsets(vocals)]);
  requireSameSong(song);
  const lines = useProjectStore.getState().lines;
  const [clip, view] = await Promise.all([
    cuedClip({ pcm, from, to, lines, kind: "syllables", speed }),
    timelineView({ from, to, width, pcm, lines, pitch }),
  ]);
  return new MediaResult([
    clip.audio,
    view.image,
    textContent({
      from,
      to,
      source: "vocals",
      audio: clip.details,
      image: view.details,
      activity: { ...vocalActivity({ lines, track: pitch.track, onsets, from, to }), notes: ACTIVITY_NOTES },
      lines: windowLines(lines, from, to),
      tip: "Fix edges with set_word_timing, passing each line's timingVersion from lines. Take times from activity and image.blocks, not from pixels.",
    }),
  ]);
}

// -- Exports ------------------------------------------------------------------

export { inspectWindow };
