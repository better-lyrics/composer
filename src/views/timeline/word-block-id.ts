import type { LyricLine } from "@braccato/insync/line";
import type { WordTrack } from "@braccato/insync/line-track";
import type { SyllableAddress } from "@braccato/insync/selection-model";
import { resolveAddress } from "@braccato/insync/selection-resolve";
import { getSplitCharacter } from "@/utils/split-character";

// -- Functions ----------------------------------------------------------------

// Index based on purpose: tests and overlays find a block by its place in the track.
function wordBlockId(lineId: string, type: WordTrack, wordIndex: number): string {
  return `${lineId}-${type}-${wordIndex}`;
}

function addressedBlockId(lines: readonly LyricLine[], address: SyllableAddress): string | null {
  const resolved = resolveAddress(lines, address, getSplitCharacter());
  return resolved ? wordBlockId(resolved.lineId, resolved.type, resolved.wordIndex) : null;
}

// -- Exports ------------------------------------------------------------------

export { addressedBlockId, wordBlockId };
