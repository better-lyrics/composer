import type { ScrubFrame } from "@/audio/scrub-frame";

// -- Options ------------------------------------------------------------------

// The delays are how far the sound trails the playhead while scrubbing, at 44.1 kHz
const SCRUB_FRAME_OPTIONS: { value: ScrubFrame; label: string; detail: string }[] = [
  { value: "full", label: "4096 (full)", detail: "Smoothest. The sound trails the playhead by about 50 ms." },
  { value: "2048", label: "2048", detail: "About 26 ms behind the playhead." },
  { value: "1024", label: "1024", detail: "About 14 ms behind. Low voices and bass sound rougher." },
  { value: "512", label: "512", detail: "About 8 ms behind. The roughest." },
];

// -- Exports ------------------------------------------------------------------

export { SCRUB_FRAME_OPTIONS };
