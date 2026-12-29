import type { BibbyState } from "bibby";
import { sharedAudioContext } from "@/audio/shared-audio-context";

// -- Types ---------------------------------------------------------------------

// The engine's last word on where the sound is: `position` (seconds) reaches the output at `contextTime`.
interface ClockAnchor {
  position: number;
  contextTime: number;
  advancing: boolean;
}

// -- Constants -----------------------------------------------------------------

// Reports come every 1/60 s; past this the audio thread has stalled, so the time waits instead of running on.
const MAX_EXTRAPOLATION_S = 0.2;

// -- Functions -----------------------------------------------------------------

// The anchor a report gives, on a track at `trackRate`. It holds where the sound is, not the playhead: with the pitch
// lock on the engine plays the playhead's path a latency (about 50 ms) late, so the lyrics would run that far ahead.
function reportAnchor(report: BibbyState, trackRate: number, advancing: boolean): ClockAnchor {
  return { position: report.heard / trackRate, contextTime: report.time, advancing };
}

// The context time of the sample at the speakers now: reports say when a position is rendered, not when it is heard.
function heardContextTime(): number {
  const context = sharedAudioContext();
  const { contextTime, performanceTime } = context.getOutputTimestamp();
  if (!contextTime || performanceTime === undefined) return context.currentTime;
  return contextTime + (performance.now() - performanceTime) / 1000;
}

// The position being heard now, moving on from the anchor at `rate`. Never before `floor`, where the run started:
// nothing of it is heard before then.
function heardPosition(anchor: ClockAnchor, rate: number, floor: number, duration: number): number {
  if (sharedAudioContext().state !== "running") return anchor.position;
  const elapsed = Math.min(heardContextTime() - anchor.contextTime, MAX_EXTRAPOLATION_S);
  return Math.min(duration, Math.max(floor, anchor.position + elapsed * rate));
}

function resumeContext(): void {
  const context = sharedAudioContext();
  if (context.state === "suspended") void context.resume();
}

// -- Exports -------------------------------------------------------------------

export type { ClockAnchor };
export { heardContextTime, heardPosition, reportAnchor, resumeContext };
