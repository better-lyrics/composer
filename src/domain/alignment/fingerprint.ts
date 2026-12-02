import { effectiveTrackWords } from "@/domain/line/effective-words";
import type { LyricLine } from "@/domain/line/model";
import type { WordTiming } from "@/domain/word/timing";

// -- Types --------------------------------------------------------------------

type AlignedTimings = Record<string, string>;

type TimingSpan = [begin: number, end: number];

/** The word spans a fingerprint was taken from, per track. */
interface FingerprintSpans {
  word: TimingSpan[];
  bg: TimingSpan[];
}

// -- Constants ----------------------------------------------------------------

const SPAN_PATTERN = /^(-?\d+\.\d+)-(-?\d+\.\d+)$/;

// -- Functions ----------------------------------------------------------------

function trackFingerprint(words: readonly WordTiming[] | undefined): string {
  return (words ?? []).map((word) => `${word.begin.toFixed(3)}-${word.end.toFixed(3)}`).join(",");
}

function timingFingerprint(line: LyricLine): string {
  return `${trackFingerprint(effectiveTrackWords(line, "word"))}|${trackFingerprint(effectiveTrackWords(line, "bg"))}`;
}

function fingerprintChanged(before: LyricLine | undefined, after: LyricLine): boolean {
  return before !== undefined && before !== after && timingFingerprint(before) !== timingFingerprint(after);
}

function trackSpans(part: string | undefined): TimingSpan[] {
  if (!part) return [];
  return part.split(",").flatMap((span) => {
    const match = SPAN_PATTERN.exec(span);
    return match ? [[Number(match[1]), Number(match[2])] satisfies TimingSpan] : [];
  });
}

/** Reads a `timingFingerprint` back into the spans it records, to the millisecond. */
function fingerprintSpans(fingerprint: string): FingerprintSpans {
  const [word, bg] = fingerprint.split("|");
  return { word: trackSpans(word), bg: trackSpans(bg) };
}

function readAlignedTimings(value: unknown): AlignedTimings {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

function readAlignedWith(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

// -- Exports ------------------------------------------------------------------

export { fingerprintChanged, fingerprintSpans, readAlignedTimings, readAlignedWith, timingFingerprint };
export type { AlignedTimings, FingerprintSpans };
