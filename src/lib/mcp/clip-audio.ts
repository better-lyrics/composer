import { croppedAudioBuffer, withDecodedSource } from "@/audio/decoded-source-audio";
import { resampleMono } from "@/audio/pitch/resample-mono";
import { fetchVocalStem } from "@/audio/separation/fetch-vocal-stem";
import { ToolInputError } from "@/domain/mcp/tool-args";
import { playableFile, useAudioStore } from "@/stores/audio";
import { useSeparationStore } from "@/stores/separation";
import { fileIdentityKey } from "@/utils/file-identity";

// The song as an agent hears and sees it: mono, 16 kHz, cut from the decoded
// file or stem, never from the user's player.

// -- Types --------------------------------------------------------------------

type ClipSource = "mix" | "vocals" | "instrumental";

interface SourcePcm {
  samples: Float32Array;
  sampleRate: number;
}

// -- Constants ----------------------------------------------------------------

/** Speech models' rate, and enough for the voice band (up to 8 kHz) the spectrogram shows. */
const CLIP_SAMPLE_RATE = 16_000;
const CLIP_SOURCES: readonly ClipSource[] = ["mix", "vocals", "instrumental"];

// -- State --------------------------------------------------------------------

// One decode per source, for the song open now; a full song at 16 kHz is about 15 MB.
const decoded = new Map<ClipSource, { key: string; pcm: Promise<SourcePcm> }>();

// -- Functions ----------------------------------------------------------------

function requireAudioFile(): File {
  const { source } = useAudioStore.getState();
  const file = playableFile(source);
  if (file) return file;
  throw new ToolInputError(
    source?.type === "youtube"
      ? "needs-audio-file: this project plays YouTube without a downloaded file, so Composer cannot read its audio. Ask the user to load the song through Composer Bridge or open the audio file."
      : "needs-audio-file: no audio is loaded in this project. Ask the user to open the song's audio file.",
  );
}

function clipSource(value: unknown): ClipSource {
  if (value === undefined) return "vocals";
  if (CLIP_SOURCES.includes(value as ClipSource)) return value as ClipSource;
  throw new ToolInputError(`source must be one of ${CLIP_SOURCES.join(", ")}.`);
}

function stemUrl(source: Exclude<ClipSource, "mix">): string {
  const url = useSeparationStore.getState().stemUrls[source];
  if (!url) throw new ToolInputError(`There is no ${source} stem yet. Call separate_vocals, or listen to the mix.`);
  return url;
}

async function decodeMono(blob: Blob): Promise<SourcePcm> {
  const samples = await withDecodedSource(blob, (song) => resampleMono(croppedAudioBuffer(song), CLIP_SAMPLE_RATE));
  return { samples, sampleRate: CLIP_SAMPLE_RATE };
}

function sourcePcm(source: ClipSource): Promise<SourcePcm> {
  const file = requireAudioFile();
  const url = source === "mix" ? null : stemUrl(source);
  const key = url ?? fileIdentityKey(file);
  const kept = decoded.get(source);
  if (kept?.key === key) return kept.pcm;
  const pcm = url ? fetchVocalStem(url).then(decodeMono) : decodeMono(file);
  decoded.set(source, { key, pcm });
  pcm.catch(() => {
    if (decoded.get(source)?.pcm === pcm) decoded.delete(source);
  });
  return pcm;
}

function sliceSeconds(pcm: SourcePcm, from: number, to: number): Float32Array {
  const first = Math.max(0, Math.floor(from * pcm.sampleRate));
  const last = Math.min(pcm.samples.length, Math.ceil(to * pcm.sampleRate));
  return pcm.samples.slice(first, Math.max(first, last));
}

function releaseClipAudio(): void {
  decoded.clear();
}

// -- Exports ------------------------------------------------------------------

export type { SourcePcm };
export { clipSource, releaseClipAudio, requireAudioFile, sliceSeconds, sourcePcm };
