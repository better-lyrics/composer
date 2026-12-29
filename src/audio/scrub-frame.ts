// -- Constants ----------------------------------------------------------------

// The FFT frames the scrub preview can use. "full" is Bibby's default (4096 at 44.1 or 48 kHz).
const SCRUB_FRAMES = ["full", "2048", "1024", "512"] as const;

// -- Types --------------------------------------------------------------------

type ScrubFrame = (typeof SCRUB_FRAMES)[number];

// -- Functions ----------------------------------------------------------------

function isScrubFrame(value: unknown): value is ScrubFrame {
  return typeof value === "string" && (SCRUB_FRAMES as readonly string[]).includes(value);
}

// Bibby's fftSize for a scrub frame: 0 is its default
function scrubFftSize(frame: ScrubFrame): number {
  return frame === "full" ? 0 : Number(frame);
}

// -- Exports ------------------------------------------------------------------

export type { ScrubFrame };
export { isScrubFrame, scrubFftSize };
