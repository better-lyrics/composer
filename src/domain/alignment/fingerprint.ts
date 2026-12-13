import type { LyricLine } from "@braccato/insync/line";
import { drawnSyllables } from "@braccato/insync/line-drawn-track";
import { memoBySplitCharacter } from "@braccato/insync/memo-by-identity";
import { type Ms, msFromSeconds, secondsFromMs } from "@braccato/insync/time";
import type { WordTiming } from "@braccato/insync/word-timing";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

type AlignedTimings = Record<string, string>;

type TimingSpan = [begin: number, end: number];

/** The word spans a fingerprint was taken from, per track. */
interface FingerprintSpans {
  word: TimingSpan[];
  bg: TimingSpan[];
}

// -- Constants ----------------------------------------------------------------

const SPAN_PATTERN = /^(-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)$/;

// -- Functions ----------------------------------------------------------------

type TimeKey = (seconds: number) => string | number;

// Whole milliseconds, as a save keeps them, so a mark taken in a session still matches after a reload.
const savedTimeKey: TimeKey = msFromSeconds;
// What projects saved before format 4 stored; an edited line keeps it after the upgrade.
const v3TimeKey: TimeKey = (seconds) => seconds.toFixed(3);

function trackFingerprint(words: readonly WordTiming[] | undefined, key: TimeKey): string {
  return (words ?? []).map((word) => `${key(word.begin)}-${key(word.end)}`).join(",");
}

function fingerprintBy(line: LyricLine, key: TimeKey, splitChar: string): string {
  return `${trackFingerprint(drawnSyllables(line, "main", splitChar), key)}|${trackFingerprint(drawnSyllables(line, "bg", splitChar), key)}`;
}

const savedFingerprint = memoBySplitCharacter((line: LyricLine, splitChar) =>
  fingerprintBy(line, savedTimeKey, splitChar),
);

function timingFingerprint(line: LyricLine): string {
  return savedFingerprint(line, getSplitCharacter());
}

function v3TimingFingerprint(line: LyricLine): string {
  return fingerprintBy(line, v3TimeKey, getSplitCharacter());
}

function fingerprintChanged(before: LyricLine | undefined, after: LyricLine): boolean {
  return before !== undefined && before !== after && timingFingerprint(before) !== timingFingerprint(after);
}

// Seconds with a decimal point come from a format 3 fingerprint; whole numbers are milliseconds.
function spanSeconds(value: string): number {
  return value.includes(".") ? Number(value) : secondsFromMs(Number(value) as Ms);
}

function trackSpans(part: string | undefined): TimingSpan[] {
  if (!part) return [];
  return part.split(",").flatMap((span) => {
    const match = SPAN_PATTERN.exec(span);
    return match ? [[spanSeconds(match[1]), spanSeconds(match[2])] satisfies TimingSpan] : [];
  });
}

/** Reads a `timingFingerprint` back into the spans it records, in seconds. */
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

export type { AlignedTimings, FingerprintSpans, TimingSpan };
export {
  fingerprintChanged,
  fingerprintSpans,
  readAlignedTimings,
  readAlignedWith,
  timingFingerprint,
  v3TimingFingerprint,
};
