import { releaseClipAudio } from "@/lib/mcp/clip-audio";
import { releasePitchAccess } from "@/lib/mcp/pitch-access";
import { releaseSpectrumAnalysis } from "@/views/timeline/spectrum/use-spectrum-session";
import { closeWaveformCache, openWaveformCache } from "@/views/timeline/waveform-data-cache";
import { useEffect } from "react";

// -- Hooks ---------------------------------------------------------------------

// The cache closes rather than only clearing, because the waveform's destroy can run after this cleanup.
function useReleaseTimelineCachesWithEditor(): void {
  useEffect(() => {
    openWaveformCache();
    return () => {
      releaseSpectrumAnalysis();
      releaseClipAudio();
      releasePitchAccess();
      closeWaveformCache();
    };
  }, []);
}

// -- Exports -------------------------------------------------------------------

export { useReleaseTimelineCachesWithEditor };
