import { loadPitchTrack } from "@/audio/pitch/load-pitch-track";
import type { PitchTrack } from "@/domain/pitch/track";
import { ToolInputError } from "@/domain/mcp/tool-args";
import { jobView, startJob } from "@/lib/mcp/tool-jobs";
import { useSeparationStore } from "@/stores/separation";

// The pitch lane's track for the agent: the same detection and the same
// cache as the Timeline's, so a finished detection is never run again.

// -- Types --------------------------------------------------------------------

type PitchAccess = { track: PitchTrack } | { pending: Record<string, unknown> };

// -- Constants ----------------------------------------------------------------

const WAIT_SECONDS = 30;

// -- State --------------------------------------------------------------------

let detected: { vocalsUrl: string; track: PitchTrack } | null = null;

// -- Functions ----------------------------------------------------------------

function vocalsUrl(): string {
  const url = useSeparationStore.getState().stemUrls.vocals;
  if (!url) throw new ToolInputError("Pitch is read from the vocal stem. Call separate_vocals first.");
  return url;
}

// The pitch lane's session track fills in while it is detected, so only a finished track is used: this one, or
// the cache loadPitchTrack reads before detecting.
function knownTrack(url: string): PitchTrack | null {
  return detected?.vocalsUrl === url ? detected.track : null;
}

/** The pitch track, waiting a while for detection; past that the reply names the job to wait on. */
async function pitchTrack(): Promise<PitchAccess> {
  const url = vocalsUrl();
  const known = knownTrack(url);
  if (known) return { track: known };
  const controller = new AbortController();
  const job = startJob(
    "pitch",
    async () => {
      const track = await loadPitchTrack({
        jobKey: useSeparationStore.getState().jobKey,
        vocalsUrl: url,
        signal: controller.signal,
        focusTime: () => 0,
        onProgress: () => undefined,
        onFocusSetter: () => undefined,
      });
      detected = { vocalsUrl: url, track };
      return { pitch: "ready" };
    },
    { scope: url, cancel: () => controller.abort() },
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([job.settled, new Promise((resolve) => (timer = setTimeout(resolve, WAIT_SECONDS * 1000)))]);
  clearTimeout(timer);
  const track = knownTrack(url);
  return track ? { track } : { pending: jobView(job) };
}

function releasePitchAccess(): void {
  detected = null;
}

// -- Exports ------------------------------------------------------------------

export type { PitchAccess };
export { pitchTrack, releasePitchAccess };
