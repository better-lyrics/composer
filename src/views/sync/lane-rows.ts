import type { Agent } from "@braccato/insync/agent";
import { getAgentColor } from "@braccato/insync/agent-colors";
import { agentDisplayName } from "@braccato/insync/agent-display-name";
import { getLanguageDisplayLine, type LanguageDisplayLine } from "@braccato/insync/language-display";
import type { LyricLine } from "@braccato/insync/line";
import { lineText } from "@braccato/insync/line-text";
import { mainTrack } from "@braccato/insync/line-track";
import { splitIntoWords, splitIntoWordsWithMeta } from "@braccato/insync/lyric-words";
import { getSplitCharacter } from "@/utils/split-character";
import type { LaneGroupTag } from "@/views/sync/shared-sync-tags";

// -- Interfaces ---------------------------------------------------------------

interface LaneSinger {
  name: string;
  color: string;
}

interface WordRun {
  start: number;
  end: number;
}

interface LaneRow {
  line: LyricLine;
  lineIndex: number;
  text: string;
  wordTexts: string[];
  wordRuns: WordRun[];
  backgroundText?: string;
  singer?: LaneSinger;
  groupTag?: LaneGroupTag;
  folded: boolean;
}

interface LineWords {
  display: LanguageDisplayLine;
  splitCharacter: string;
  wordTexts: string[];
  wordRuns: WordRun[];
}

interface LaneRowsInput {
  lines: readonly LyricLine[];
  displayLines: readonly LanguageDisplayLine[];
  agents: readonly Agent[];
  groupTags: ReadonlyMap<string, LaneGroupTag>;
  folded: ReadonlySet<string>;
}

// -- Cache --------------------------------------------------------------------

// A tap replaces one line object, so every other line keeps its split words and its row.
const wordsByLine = new WeakMap<LyricLine, LineWords>();
const rowByLine = new WeakMap<LyricLine, LaneRow>();

// -- Functions ----------------------------------------------------------------

function laneSinger(agentId: string, agents: readonly Agent[]): LaneSinger {
  const agent = agents.find((candidate) => candidate.id === agentId);
  return { name: agent ? agentDisplayName(agent) : agentId, color: getAgentColor(agentId) };
}

// Syllables split from one word share a run, so the lane spaces words apart and keeps syllables joined.
function wordRunsOf(text: string, slotCount: number): WordRun[] {
  const { trailingSpace } = splitIntoWordsWithMeta(text, getSplitCharacter());
  const runs: WordRun[] = [];
  let start = 0;
  for (let index = 0; index < slotCount; index++) {
    const endsWord = trailingSpace.length !== slotCount || trailingSpace[index] || index === slotCount - 1;
    if (!endsWord) continue;
    runs.push({ start, end: index });
    start = index + 1;
  }
  return runs;
}

function lineWords(line: LyricLine, display: LanguageDisplayLine): LineWords {
  const splitCharacter = getSplitCharacter();
  const cached = wordsByLine.get(line);
  if (cached?.display === display && cached.splitCharacter === splitCharacter) return cached;
  const wordTexts = display.wordTexts ?? splitIntoWords(display.text, getSplitCharacter());
  const words = {
    display,
    splitCharacter,
    wordTexts,
    wordRuns: wordRunsOf(lineText(line, getSplitCharacter()), wordTexts.length),
  };
  wordsByLine.set(line, words);
  return words;
}

function sameSinger(a: LaneSinger | undefined, b: LaneSinger | undefined): boolean {
  return a === b || (a !== undefined && b !== undefined && a.name === b.name && a.color === b.color);
}

function reusedRow(previous: LaneRow | undefined, next: LaneRow): LaneRow {
  const unchanged =
    previous !== undefined &&
    previous.lineIndex === next.lineIndex &&
    previous.wordTexts === next.wordTexts &&
    previous.text === next.text &&
    previous.backgroundText === next.backgroundText &&
    previous.groupTag === next.groupTag &&
    previous.folded === next.folded &&
    sameSinger(previous.singer, next.singer);
  return unchanged ? previous : next;
}

function buildLaneRows({ lines, displayLines, agents, groupTags, folded }: LaneRowsInput): LaneRow[] {
  const showsSingers = new Set(lines.map((line) => mainTrack(line).agentId)).size > 1;
  let previousAgentId: string | null = null;
  return lines.map((line, lineIndex) => {
    const display = displayLines[lineIndex] ?? getLanguageDisplayLine(line, "original", getSplitCharacter());
    const isFolded = folded.has(line.id);
    const singerChanged = !isFolded && mainTrack(line).agentId !== previousAgentId;
    if (!isFolded) previousAgentId = mainTrack(line).agentId;
    const { wordTexts, wordRuns } = lineWords(line, display);
    const row = reusedRow(rowByLine.get(line), {
      line,
      lineIndex,
      text: display.text,
      wordTexts,
      wordRuns,
      backgroundText: display.backgroundText,
      singer: showsSingers && singerChanged ? laneSinger(mainTrack(line).agentId, agents) : undefined,
      groupTag: groupTags.get(line.id),
      folded: isFolded,
    });
    rowByLine.set(line, row);
    return row;
  });
}

// -- Exports ------------------------------------------------------------------

export type { LaneRow };
export { buildLaneRows };
