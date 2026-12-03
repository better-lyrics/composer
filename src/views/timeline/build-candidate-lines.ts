import type { LyricLine } from "@braccato/insync/line";
import { drawnLine, drawnSyllables } from "@braccato/insync/line-drawn-track";
import { selectionIndexesByLine } from "@braccato/insync/selection-indexes-by-line";
import type { SyllableAddress } from "@braccato/insync/selection-model";
import { resolveAddresses } from "@braccato/insync/selection-resolve";
import { getSplitCharacter } from "@/utils/split-character";

function buildCandidateLines(
  lines: readonly LyricLine[],
  addresses: ReadonlyArray<SyllableAddress>,
): LyricLine[] | undefined {
  if (addresses.length === 0) return undefined;
  const selectedWords = resolveAddresses(lines, addresses, getSplitCharacter());
  if (selectedWords.length !== addresses.length) return undefined;

  const byLine = selectionIndexesByLine(selectedWords);

  const linesById = new Map<string, LyricLine>();
  for (const l of lines) linesById.set(l.id, l);

  const candidates: { line: LyricLine; lineIndex: number }[] = [];
  for (const [lineId, { mainIdxs, bgIdxs, first }] of byLine) {
    const line = linesById.get(lineId);
    if (!line) return undefined;
    const totalMain = drawnSyllables(line, "main", getSplitCharacter()).length;
    const totalBg = drawnSyllables(line, "bg", getSplitCharacter()).length;
    if (mainIdxs.size !== totalMain) return undefined;
    if (bgIdxs.size !== totalBg) return undefined;
    candidates.push({ line, lineIndex: first.lineIndex });
  }

  candidates.sort((a, b) => a.lineIndex - b.lineIndex);
  return candidates.map((c) => drawnLine(c.line, getSplitCharacter()));
}

export { buildCandidateLines };
