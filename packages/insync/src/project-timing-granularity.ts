import type { LyricLine } from "./line";
import { mainBounds } from "./line-bounds";
import { isWordSynced } from "./line-predicates";
import { backgroundTrack, timedSyllables } from "./line-track";

// -- Types --------------------------------------------------------------------

type TimingGranularity = "line" | "word";

// -- Derivation ---------------------------------------------------------------

// A line-synced main sets the line's granularity; background words only count on a line whose main is untimed.
function isWordTimedLine(line: LyricLine): boolean {
  return isWordSynced(line) || (mainBounds(line) === null && timedSyllables(backgroundTrack(line)).length > 0);
}

function timingGranularityOf(lines: readonly LyricLine[]): TimingGranularity {
  return lines.some(isWordTimedLine) ? "word" : "line";
}

// -- Exports ------------------------------------------------------------------

export { timingGranularityOf };
export type { TimingGranularity };
