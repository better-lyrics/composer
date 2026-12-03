import type { LinkGroup } from "@braccato/insync/group";
import { instanceCount, instanceOrdinal } from "@braccato/insync/instance-enumerate";
import type { LyricLine } from "@braccato/insync/line";
import { isLineSynced } from "@braccato/insync/line-predicates";
import { pluralize } from "@braccato/insync/pluralize";
import type { SyllableAddress } from "@braccato/insync/selection-model";
import { wordAt } from "@braccato/insync/selection-resolve";
import type { WordTiming } from "@braccato/insync/word-timing";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

interface GroupHighlight {
  accentColor: string;
  label: string;
}

interface MultiSelectionSummary {
  wordCount: number;
  lineCount: number;
  begin: number;
  end: number;
}

// -- Helpers ------------------------------------------------------------------

function selectedWord(selection: SyllableAddress, lines: readonly LyricLine[]): WordTiming | null {
  return wordAt(lines, selection, getSplitCharacter());
}

// -- Functions ----------------------------------------------------------------

function selectionGroupHighlight(
  selection: readonly SyllableAddress[],
  rawLines: readonly LyricLine[],
  groups: readonly LinkGroup[],
): GroupHighlight | null {
  const rawLinesById = new Map(rawLines.map((l) => [l.id, l] as const));
  const instances = new Set<number>();
  let groupId: string | undefined;
  for (const sel of selection) {
    const line = rawLinesById.get(sel.lineId);
    if (!line?.groupId || line.instanceIdx === undefined) return null;
    if (groupId !== undefined && line.groupId !== groupId) return null;
    groupId = line.groupId;
    instances.add(line.instanceIdx);
  }
  const group = groups.find((g) => g.id === groupId);
  if (groupId === undefined || !group) return null;
  const [onlyInstance] = instances;
  const label =
    instances.size === 1
      ? `${group.label} · ${instanceOrdinal(rawLines, groupId, onlyInstance)} of ${instanceCount(rawLines, groupId)}`
      : `${group.label} · ${instances.size} instances`;
  return { accentColor: group.color, label };
}

function selectedWordTiming(
  selection: SyllableAddress,
  lines: readonly LyricLine[],
): Pick<WordTiming, "text" | "begin" | "end"> | null {
  const word = selectedWord(selection, lines);
  return word ? { text: word.text + word.sep, begin: word.begin, end: word.end } : null;
}

function multiSelectionSummary(
  selection: readonly SyllableAddress[],
  lines: readonly LyricLine[],
): MultiSelectionSummary | null {
  if (selection.length <= 1) return null;
  const linesById = new Map(lines.map((l) => [l.id, l] as const));
  const countedLineIds = new Set<string>();
  let begin = Number.POSITIVE_INFINITY;
  let end = 0;
  for (const sel of selection) {
    const word = selectedWord(sel, lines);
    if (!word) continue;
    begin = Math.min(begin, word.begin);
    end = Math.max(end, word.end);
    const line = sel.type === "word" ? linesById.get(sel.lineId) : undefined;
    if (line && isLineSynced(line)) countedLineIds.add(line.id);
  }
  if (begin === Number.POSITIVE_INFINITY) return null;
  const lineCount = countedLineIds.size;
  return { wordCount: selection.length - lineCount, lineCount, begin, end };
}

function selectionCountLabel(wordCount: number, lineCount: number): string {
  const parts = [
    wordCount > 0 || lineCount === 0 ? pluralize(wordCount, "word") : null,
    lineCount > 0 ? pluralize(lineCount, "line") : null,
  ].filter((part) => part !== null);
  return `${parts.join(", ")} selected`;
}

// -- Exports ------------------------------------------------------------------

export type { GroupHighlight, MultiSelectionSummary };
export { multiSelectionSummary, selectedWordTiming, selectionCountLabel, selectionGroupHighlight };
