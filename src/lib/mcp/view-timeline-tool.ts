import { optionalInteger, optionalString, type ToolArgs } from "@/domain/mcp/tool-args";
import { clipSource, sliceSeconds, sourcePcm } from "@/lib/mcp/clip-audio";
import { clipRange } from "@/lib/mcp/clip-range";
import { pitchTrack } from "@/lib/mcp/pitch-access";
import { IMAGE_LAYOUT, renderTimelineImage } from "@/lib/mcp/timeline-image";
import { base64Of, MediaResult, textContent } from "@/lib/mcp/tool-content";
import { openSong, requireOpenProject, requireSameSong } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { getSplitCharacter } from "@/utils/split-character";

// -- Constants ----------------------------------------------------------------

const MAX_VIEW_SECONDS = 30;
const DEFAULT_WIDTH = 1600;

// -- Functions ----------------------------------------------------------------

function round(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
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
  const { png, legend, pitchScale } = await renderTimelineImage({
    from,
    to,
    width,
    samples: sliceSeconds(pcm, from, to),
    sampleRate: pcm.sampleRate,
    lines: useProjectStore.getState().lines,
    splitChar: getSplitCharacter(),
    pitch: pitch && "track" in pitch ? pitch.track : null,
  });
  const pixelsPerSecond = width / (to - from);
  return new MediaResult([
    { type: "image", data: await base64Of(png), mimeType: "image/png" },
    textContent({
      from,
      to,
      source,
      size: { width, height: IMAGE_LAYOUT.height },
      xToSeconds: `songTime = ${from} + x / ${round(pixelsPerSecond)}`,
      bands: IMAGE_LAYOUT.bands,
      pitchScale,
      ...(pitch && "pending" in pitch ? { pitch: "still analysing; the pitch lane is empty", job: pitch.pending } : {}),
      ...(!hasVocals ? { pitch: "needs the vocal stem; call separate_vocals" } : {}),
      blocks: legend.map((block) => ({ ...block, begin: round(block.begin), end: round(block.end) })),
      tip: "Read exact times from get_vocal_activity and the blocks list, not from pixels.",
    }),
  ]);
}

// -- Exports ------------------------------------------------------------------

export { viewTimeline };
