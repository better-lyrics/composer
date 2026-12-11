import { playedRanges } from "@/audio/playback-ranges";
import {
  type SharedAudio,
  type SharedLine,
  type TimingSharePayload,
  timingShareLines,
  type UnisonSendKind,
} from "@/domain/alignment/timing-share";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import type { ProjectState } from "@/stores/project/types";
import { useSettingsStore } from "@/stores/settings";

// Sends the timing data behind a Unison submission to Composer's own
// collection worker (workers/alignment-telemetry), once Unison accepted it.
// It never blocks or fails the submission.

// -- Types --------------------------------------------------------------------

/** The project's timing, taken when the submission started, so a project switch mid-request can't swap it. */
interface CapturedTiming {
  aligners: string[];
  agents: string[];
  audio: SharedAudio | null;
  lines: SharedLine[];
}

interface AcceptedSubmission {
  lyricId: number;
  kind: UnisonSendKind;
  ttml: string;
}

// -- Constants ----------------------------------------------------------------

const TIMING_SHARE_URL = "https://composer-alignment-telemetry.dacubeking.workers.dev/v1/timing";
const LOG_PREFIX = "[timing-share]";

// -- Functions ----------------------------------------------------------------

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The submitted TTML holds the project's word timing unless Export was edited by hand or set to line timing.
function submitsProjectTiming({ ttmlEditState, exportTiming }: Pick<ProjectState, "ttmlEditState" | "exportTiming">) {
  return ttmlEditState === null && exportTiming === "word";
}

/** The open project's timing when sharing is on, auto-align timed any of it and it is what was submitted, else null. */
function captureTimingShare(): CapturedTiming | null {
  if (
    !import.meta.env.PROD ||
    !useSettingsStore.getState().shareAlignmentTiming ||
    !submitsProjectTiming(useProjectStore.getState())
  )
    return null;
  const project = useProjectStore.getState();
  const shared = timingShareLines(project.lines, project, playedRanges());
  if (!shared.some((line) => line.aligned !== null)) return null;
  const { duration, source } = useAudioStore.getState();
  const loaded = source !== null && Number.isFinite(duration) && duration > 0;
  const audio = loaded ? { seconds: duration, source: source.type } : null;
  return { aligners: project.alignedWith, agents: project.agentModels, audio, lines: shared };
}

async function post(captured: CapturedTiming, accepted: AcceptedSubmission): Promise<void> {
  const payload: TimingSharePayload = {
    schemaVersion: 3,
    app: { version: __APP_VERSION__, commit: __APP_COMMIT__ },
    unison: { lyricId: accepted.lyricId, kind: accepted.kind },
    ttmlSha256: await sha256Hex(accepted.ttml),
    aligners: captured.aligners,
    agents: captured.agents,
    audio: captured.audio,
    lines: captured.lines,
  };
  const response = await fetch(TIMING_SHARE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`timing share answered ${response.status}`);
}

/** Fire and forget: a failure is only logged. */
function sendTimingShare(captured: CapturedTiming | null, accepted: AcceptedSubmission): void {
  if (!captured) return;
  post(captured, accepted).catch((error: unknown) => console.warn(LOG_PREFIX, "couldn't send", error));
}

// -- Exports ------------------------------------------------------------------

export { captureTimingShare, sendTimingShare, submitsProjectTiming };
