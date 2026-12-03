import { isLinked } from "@braccato/insync/instance-predicates";
import type { LyricLine } from "@braccato/insync/line";
import { isAddressed } from "@braccato/insync/selection-identity";
import type { SyllableAddress } from "@braccato/insync/selection-model";
import { getWordsInInstance } from "@/views/timeline/utils";

// -- Types --------------------------------------------------------------------

interface InstanceRef {
  groupId: string;
  instanceIdx: number;
}

// -- Functions ----------------------------------------------------------------

function selectedBannerInstance(
  lines: readonly LyricLine[],
  selectedWords: readonly SyllableAddress[],
): InstanceRef | null {
  const first = selectedWords[0];
  if (!first) return null;
  const line = lines.find((candidate) => candidate.id === first.lineId);
  if (!line || !isLinked(line)) return null;
  const instanceWords = getWordsInInstance(lines, line.groupId, line.instanceIdx);
  if (instanceWords.length !== selectedWords.length) return null;
  const selectsWholeInstance = instanceWords.every((word) =>
    isAddressed(selectedWords, word.lineId, word.type, word.syllableId),
  );
  return selectsWholeInstance ? { groupId: line.groupId, instanceIdx: line.instanceIdx } : null;
}

// -- Exports ------------------------------------------------------------------

export type { InstanceRef };
export { selectedBannerInstance };
