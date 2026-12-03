import type { LyricLine } from "@braccato/insync/line";
import { drawnSyllables } from "@braccato/insync/line-drawn-track";
import { isExportedLine } from "@braccato/insync/line-export";
import { lineText } from "@braccato/insync/line-text";
import { spacedFromWords } from "@braccato/insync/word-spaced-words";
import type { WordTiming } from "@braccato/insync/word-timing";
import { type AlignedTimings, type FingerprintSpans, fingerprintSpans } from "@/domain/alignment/fingerprint";
import type { PlayedRange } from "@/domain/alignment/played-ranges";
import { alignmentBreakdown } from "@/domain/alignment/review-state";
import { getSplitCharacter } from "@/utils/split-character";

// What "Share timing data" sends after a Unison submission: for every exported
// line, the timing auto-align gave it next to the timing that was submitted.
// Used only to train and benchmark alignment models.

// -- Types --------------------------------------------------------------------

interface SharedWord {
  text: string;
  begin: number;
  end: number;
}

interface SharedLine {
  /** `alignmentBreakdown`'s letter: h timed by hand, f auto-aligned then changed, u untouched, p untouched and played. */
  state: string;
  text: string;
  /** What auto-align gave the line, or null when it was timed by hand. */
  aligned: FingerprintSpans | null;
  final: { word: SharedWord[]; bg: SharedWord[] };
}

type UnisonSendKind = "new" | "update" | "suggest";

interface TimingSharePayload {
  schemaVersion: 2;
  app: { version: string; commit: string };
  unison: { lyricId: number; kind: UnisonSendKind };
  /** SHA-256 of the TTML sent to Unison, to match this to the revision it became. */
  ttmlSha256: string;
  /** Every aligner stamp (`alignerStamp`) that timed lines of the project. */
  aligners: string[];
  lines: SharedLine[];
}

// -- Functions ----------------------------------------------------------------

function sharedWords(words: readonly WordTiming[]): SharedWord[] {
  return spacedFromWords(words).map(({ text, begin, end }) => ({ text, begin, end }));
}

function hasAlignedLine(lines: readonly LyricLine[], alignedTimings: AlignedTimings): boolean {
  return lines.some((line) => alignedTimings[line.id] !== undefined);
}

function timingShareLines(
  lines: readonly LyricLine[],
  alignedTimings: AlignedTimings,
  played: readonly PlayedRange[],
): SharedLine[] {
  const splitChar = getSplitCharacter();
  const { lineStates } = alignmentBreakdown(lines, alignedTimings, played);
  return lines
    .filter((line) => isExportedLine(line, splitChar))
    .map((line, index) => {
      const fingerprint = alignedTimings[line.id];
      return {
        state: lineStates[index],
        text: lineText(line, splitChar),
        aligned: fingerprint === undefined ? null : fingerprintSpans(fingerprint),
        final: {
          word: sharedWords(drawnSyllables(line, "main", splitChar)),
          bg: sharedWords(drawnSyllables(line, "bg", splitChar)),
        },
      };
    });
}

// -- Exports ------------------------------------------------------------------

export type { SharedLine, TimingSharePayload, UnisonSendKind };
export { hasAlignedLine, timingShareLines };
