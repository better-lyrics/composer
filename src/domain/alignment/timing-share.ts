import { type AlignedTimings, type FingerprintSpans, fingerprintSpans } from "@/domain/alignment/fingerprint";
import type { PlayedRange } from "@/domain/alignment/played-ranges";
import { alignmentBreakdown } from "@/domain/alignment/review-state";
import { effectiveTrackWords } from "@/domain/line/effective-words";
import type { LyricLine } from "@/domain/line/model";
import type { WordTiming } from "@/domain/word/timing";
import { isExportedLine } from "@/utils/ttml-line-keys";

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

function sharedWords(words: readonly WordTiming[] | undefined): SharedWord[] {
  return (words ?? []).map(({ text, begin, end }) => ({ text, begin, end }));
}

function hasAlignedLine(lines: readonly LyricLine[], alignedTimings: AlignedTimings): boolean {
  return lines.some((line) => alignedTimings[line.id] !== undefined);
}

function timingShareLines(
  lines: readonly LyricLine[],
  alignedTimings: AlignedTimings,
  played: readonly PlayedRange[],
): SharedLine[] {
  const { lineStates } = alignmentBreakdown(lines, alignedTimings, played);
  return lines.filter(isExportedLine).map((line, index) => {
    const fingerprint = alignedTimings[line.id];
    return {
      state: lineStates[index],
      text: line.text,
      aligned: fingerprint === undefined ? null : fingerprintSpans(fingerprint),
      final: { word: sharedWords(effectiveTrackWords(line, "word")), bg: sharedWords(effectiveTrackWords(line, "bg")) },
    };
  });
}

// -- Exports ------------------------------------------------------------------

export { hasAlignedLine, timingShareLines };
export type { SharedLine, TimingSharePayload, UnisonSendKind };
