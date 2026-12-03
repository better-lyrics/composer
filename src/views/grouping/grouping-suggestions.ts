import type { LyricLine } from "@braccato/insync/line";
import { backgroundText, lineText } from "@braccato/insync/line-text";
import { backgroundTrack, mainTrack, timedSyllables } from "@braccato/insync/line-track";
import type { WordTiming } from "@braccato/insync/word-timing";
import { getSplitCharacter } from "@/utils/split-character";
import { findRepeatingStandaloneSections, type RepeatingSection } from "@/views/grouping/repeating-sections";

// -- Interfaces ----------------------------------------------------------------

interface LastScan {
  lines: LyricLine[];
  splitChar: string;
  settingsSplitChar: string;
  sections: RepeatingSection[];
}

// -- State ---------------------------------------------------------------------

let lastScan: LastScan | null = null;

// -- Helpers -------------------------------------------------------------------

function sameWordTexts(a: readonly WordTiming[], b: readonly WordTiming[]): boolean {
  if (a === b) return true;
  const length = a.length;
  if (length !== b.length) return false;
  for (let i = 0; i < length; i++) if (a[i].text !== b[i].text || a[i].sep !== b[i].sep) return false;
  return true;
}

// Exactly the fields findRepeatingStandaloneSections reads, so timing edits reuse the last scan.
function sameScanInputLine(a: LyricLine, b: LyricLine): boolean {
  return (
    a === b ||
    (lineText(a, getSplitCharacter()) === lineText(b, getSplitCharacter()) &&
      mainTrack(a).agentId === mainTrack(b).agentId &&
      backgroundText(a, getSplitCharacter()) === backgroundText(b, getSplitCharacter()) &&
      (a.groupId === undefined) === (b.groupId === undefined) &&
      sameWordTexts(timedSyllables(mainTrack(a)), timedSyllables(mainTrack(b))) &&
      sameWordTexts(timedSyllables(backgroundTrack(a)), timedSyllables(backgroundTrack(b))))
  );
}

function sameScanInput(a: readonly LyricLine[], b: readonly LyricLine[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!sameScanInputLine(a[i], b[i])) return false;
  return true;
}

// -- Functions -----------------------------------------------------------------

function groupingSuggestions(lines: LyricLine[], splitChar: string): RepeatingSection[] {
  const settingsSplitChar = getSplitCharacter();
  if (
    lastScan &&
    lastScan.splitChar === splitChar &&
    lastScan.settingsSplitChar === settingsSplitChar &&
    sameScanInput(lastScan.lines, lines)
  ) {
    lastScan.lines = lines;
    return lastScan.sections;
  }
  const sections = findRepeatingStandaloneSections(lines, splitChar);
  lastScan = { lines, splitChar, settingsSplitChar, sections };
  return sections;
}

// -- Exports -------------------------------------------------------------------

export { groupingSuggestions };
