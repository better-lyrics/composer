import type { LyricLine } from "@braccato/insync/line";
import { encodeWav } from "@/audio/wav-encode";
import { wsolaStretch } from "@/audio/wsola-stretch";
import { type CueKind, clipCues, withClicks } from "@/domain/mcp/clip-cues";
import { optionalString, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";
import { clipSource, type SourcePcm, sliceSeconds, sourcePcm } from "@/lib/mcp/clip-audio";
import { clipRange } from "@/lib/mcp/clip-range";
import { base64Of, MediaResult, type ToolContent, textContent } from "@/lib/mcp/tool-content";
import { openSong, requireOpenProject, requireSameSong } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

interface CuedClipInput {
  pcm: SourcePcm;
  from: number;
  to: number;
  lines: readonly LyricLine[];
  kind: CueKind;
  speed: number;
}

// -- Constants ----------------------------------------------------------------

const MAX_CLIP_SECONDS = 60;
const CUE_KINDS: readonly CueKind[] = ["none", "lines", "syllables"];
const SPEEDS = [0.5, 0.75, 1];

// -- Functions ----------------------------------------------------------------

function cueKind(value: unknown): CueKind {
  if (value === undefined) return "syllables";
  if (CUE_KINDS.includes(value as CueKind)) return value as CueKind;
  throw new ToolInputError(`cues must be one of ${CUE_KINDS.join(", ")}.`);
}

function speedOf(value: unknown): number {
  if (value === undefined) return 1;
  if (SPEEDS.includes(value as number)) return value as number;
  throw new ToolInputError(`speed must be one of ${SPEEDS.join(", ")}.`);
}

function round(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

/** A clip of the song, slowed if asked, with a click wherever the current timing starts a cue. */
async function cuedClip(input: CuedClipInput): Promise<{ audio: ToolContent; details: Record<string, unknown> }> {
  const { pcm, from, to, kind, speed } = input;
  const cues = clipCues(input.lines, from, to, kind, getSplitCharacter());
  const clip = sliceSeconds(pcm, from, to);
  const slowed = speed === 1 ? clip : wsolaStretch(clip, pcm.sampleRate, speed);
  const samples = withClicks(slowed, pcm.sampleRate, from, cues, speed);
  const wav = new Blob([encodeWav([samples], pcm.sampleRate)], { type: "audio/wav" });
  return {
    audio: { type: "audio", data: await base64Of(wav), mimeType: "audio/wav" },
    details: {
      speed,
      clipToSong:
        speed === 1 ? `songTime = ${from} + clipTime` : `songTime = ${from} + clipTime * ${speed} (the clip is slowed)`,
      cues:
        kind === "none"
          ? "none"
          : "A click marks each cue: low for the first syllable of a line, high for the others. Background vocals are listed with part background.",
      cueList: cues.map((cue, index) => ({
        n: index + 1,
        songTime: round(cue.time),
        clipTime: round((cue.time - from) / speed),
        text: cue.text,
        lineId: cue.lineId,
        syllableId: cue.syllableId,
        ...(cue.part === "background" ? { part: cue.part } : {}),
      })),
    },
  };
}

// -- Tool ---------------------------------------------------------------------

/** Plays part of the song to the agent, off the user's player, with a click wherever a syllable starts. */
async function listen(args: ToolArgs): Promise<MediaResult> {
  const song = openSong(requireOpenProject(optionalString(args, "projectId")));
  const speed = speedOf(args.speed);
  // The clip itself stays at most a minute long, so a slowed one covers less of the song.
  const { from, to } = clipRange(args, MAX_CLIP_SECONDS * speed);
  const source = clipSource(args.source);
  const kind = cueKind(args.cues);
  const pcm = await sourcePcm(source);
  requireSameSong(song);
  const { audio, details } = await cuedClip({ pcm, from, to, lines: useProjectStore.getState().lines, kind, speed });
  return new MediaResult([audio, textContent({ source, from, to, ...details })]);
}

// -- Exports ------------------------------------------------------------------

export { cuedClip, listen, speedOf };
