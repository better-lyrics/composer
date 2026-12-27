import { scrubPreview } from "@/audio/scrub-preview";
import { useFrameLoop } from "@/hooks/use-frame-loop";
import { useOverviewBandHeight } from "@/views/timeline/overview-band-height";
import { useTimelineStore } from "@/views/timeline/timeline-store";
import { useRef } from "react";

// -- Constants -----------------------------------------------------------------

// The line eases toward the heard position over this long, which takes the shake out of the engine's 60 Hz reports
const SMOOTHING_S = 0.035;
// A jump this far, such as a restart where the pointer stopped, is shown at once
const SNAP_S = 0.25;

// -- Component -----------------------------------------------------------------

// While a drag scrubs the song, a faint playhead over the audio band marks what the engine is sounding, which trails
// the dragged playhead a little. Hidden otherwise.
const EngineScrubLine: React.FC = () => {
  const lineRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef<{ time: number; at: number } | null>(null);
  const bandHeight = useOverviewBandHeight();

  useFrameLoop((now) => {
    const line = lineRef.current;
    if (!line) return;
    const heard = scrubPreview.heardTime();
    if (heard === null) {
      shownRef.current = null;
      line.style.visibility = "hidden";
      return;
    }
    let shown = shownRef.current;
    if (!shown || Math.abs(heard - shown.time) > SNAP_S) {
      shown = { time: heard, at: now };
      shownRef.current = shown;
    } else {
      shown.time += (heard - shown.time) * (1 - Math.exp(-Math.max(0, now - shown.at) / 1000 / SMOOTHING_S));
      shown.at = now;
    }
    line.style.visibility = "visible";
    line.style.transform = `translateX(${shown.time * useTimelineStore.getState().zoom - 1}px)`;
  }, "engine-scrub-line");

  return (
    // react-doctor-disable-next-line react-doctor/no-permanent-will-change -- moved by the frame loop every frame while scrubbing
    <div
      ref={lineRef}
      aria-hidden="true"
      data-playback-style="visibility transform"
      className="absolute top-0 left-0 z-20 w-0.5 rounded-b-[1px] bg-composer-accent opacity-50 pointer-events-none will-change-transform"
      style={{ height: bandHeight - 1, visibility: "hidden" }}
    />
  );
};

// -- Exports -------------------------------------------------------------------

export { EngineScrubLine };
