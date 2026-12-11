import { encodeWav } from "@/audio/wav-encode";
import { type CueKind, clipCues, withClicks } from "@/domain/mcp/clip-cues";
import { optionalString, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";
import { clipSource, sliceSeconds, sourcePcm } from "@/lib/mcp/clip-audio";
import { clipRange } from "@/lib/mcp/clip-range";
import { base64Of, MediaResult, textContent } from "@/lib/mcp/tool-content";
import { requireOpenProject } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";
import { getSplitCharacter } from "@/utils/split-character";

// -- Constants ----------------------------------------------------------------

const MAX_LISTEN_SECONDS = 60;
const CUE_KINDS: readonly CueKind[] = ["none", "lines", "syllables"];

// -- Functions ----------------------------------------------------------------

function cueKind(value: unknown): CueKind {
  if (value === undefined) return "syllables";
  if (CUE_KINDS.includes(value as CueKind)) return value as CueKind;
  throw new ToolInputError(`cues must be one of ${CUE_KINDS.join(", ")}.`);
}

// -- Tool ---------------------------------------------------------------------

/** Plays part of the song to the agent, off the user's player, with a click wherever a syllable starts. */
async function listen(args: ToolArgs): Promise<MediaResult> {
  requireOpenProject(optionalString(args, "projectId"));
  const { from, to } = clipRange(args, MAX_LISTEN_SECONDS);
  const source = clipSource(args.source);
  const kind = cueKind(args.cues);
  const pcm = await sourcePcm(source);
  const cues = clipCues(useProjectStore.getState().lines, from, to, kind, getSplitCharacter());
  const samples = withClicks(sliceSeconds(pcm, from, to), pcm.sampleRate, from, cues);
  const wav = new Blob([encodeWav([samples], pcm.sampleRate)], { type: "audio/wav" });
  return new MediaResult([
    { type: "audio", data: await base64Of(wav), mimeType: "audio/wav" },
    textContent({
      source,
      from,
      to,
      clipSecondZero: `Second 0 of the clip is song time ${from}.`,
      cues:
        kind === "none"
          ? "none"
          : "A click marks each cue: low for the first syllable of a line, high for the others. Background vocals are listed with part background.",
      cueList: cues.map((cue, index) => ({
        n: index + 1,
        songTime: Math.round(cue.time * 1000) / 1000,
        clipTime: Math.round((cue.time - from) * 1000) / 1000,
        text: cue.text,
        lineId: cue.lineId,
        syllableId: cue.syllableId,
        ...(cue.part === "background" ? { part: cue.part } : {}),
      })),
    }),
  ]);
}

// -- Exports ------------------------------------------------------------------

export { listen };
