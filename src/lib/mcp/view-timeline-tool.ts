import type { LyricLine } from "@braccato/insync/line";
import { optionalInteger, optionalString, type ToolArgs } from "@/domain/mcp/tool-args";
import { clipSource, type SourcePcm, sliceSeconds, sourcePcm } from "@/lib/mcp/clip-audio";
import { clipRange } from "@/lib/mcp/clip-range";
import { type PitchAccess, pitchTrack } from "@/lib/mcp/pitch-access";
import { IMAGE_LAYOUT, renderTimelineImage } from "@/lib/mcp/timeline-image";
import { base64Of, MediaResult, type ToolContent, textContent } from "@/lib/mcp/tool-content";
import { openSong, requireOpenProject, requireSameSong } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

interface TimelineViewInput {
  from: number;
  to: number;
  width: number;
  pcm: SourcePcm;
  lines: readonly LyricLine[];
  /** Null when there is no vocal stem to read pitch from. */
  pitch: PitchAccess | null;
}

// -- Constants ----------------------------------------------------------------

const MAX_VIEW_SECONDS = 30;
const DEFAULT_WIDTH = 1600;

// -- Functions ----------------------------------------------------------------

function round(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

/** A Timeline window drawn off screen, with the numbers that map its pixels back to song time. */
async function timelineView(
  input: TimelineViewInput,
): Promise<{ image: ToolContent; details: Record<string, unknown> }> {
  const { from, to, width, pcm, pitch } = input;
  const { png, legend, pitchScale } = await renderTimelineImage({
    from,
    to,
    width,
    samples: sliceSeconds(pcm, from, to),
    sampleRate: pcm.sampleRate,
    lines: input.lines,
    splitChar: getSplitCharacter(),
    pitch: pitch && "track" in pitch ? pitch.track : null,
  });
  return {
    image: { type: "image", data: await base64Of(png), mimeType: "image/png" },
    details: {
      size: { width, height: IMAGE_LAYOUT.height },
      xToSeconds: `songTime = ${from} + x / ${round(width / (to - from))}`,
      bands: IMAGE_LAYOUT.bands,
      pitchScale,
      ...(pitch && "pending" in pitch ? { pitch: "still analysing; the pitch lane is empty", job: pitch.pending } : {}),
      ...(pitch === null ? { pitch: "needs the vocal stem; call separate_vocals" } : {}),
      blocks: legend.map((block) => ({ ...block, begin: round(block.begin), end: round(block.end) })),
    },
  };
}

// -- Tool ---------------------------------------------------------------------

/** Draws a Timeline window for the agent, off screen, so the user's own view never moves. */
async function viewTimeline(args: ToolArgs): Promise<MediaResult> {
  const song = openSong(requireOpenProject(optionalString(args, "projectId")));
  const { from, to } = clipRange(args, MAX_VIEW_SECONDS);
  const hasVocals = useSeparationStore.getState().stemUrls.vocals !== undefined;
  const source = clipSource(args.source ?? (hasVocals ? "vocals" : "mix"));
  const width = optionalInteger(args, "width", DEFAULT_WIDTH, 400, 2400);
  const pcm = await sourcePcm(source);
  const pitch = hasVocals ? await pitchTrack() : null;
  requireSameSong(song);
  const lines = useProjectStore.getState().lines;
  const { image, details } = await timelineView({ from, to, width, pcm, lines, pitch });
  return new MediaResult([
    image,
    textContent({
      from,
      to,
      source,
      ...details,
      tip: "Read exact times from get_vocal_activity and the blocks list, not from pixels.",
    }),
  ]);
}

// -- Exports ------------------------------------------------------------------

export { DEFAULT_WIDTH, timelineView, viewTimeline };
