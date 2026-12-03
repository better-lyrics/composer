import type { LinkGroup } from "@braccato/insync/group";
import type { LyricLine } from "@braccato/insync/line";
import { backgroundText, lineText } from "@braccato/insync/line-text";
import { backgroundTrack, mainTrack, timedSyllables } from "@braccato/insync/line-track";
import { splitIntoWordsWithMeta } from "@braccato/insync/lyric-words";
import type { WordTiming } from "@braccato/insync/word-timing";
import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types ---------------------------------------------------------------------

interface LinkedInstance {
  lineId: string;
  lineIndex: number;
  instanceIdx: number;
}

interface LinkedInfo {
  groupId: string;
  groupLabel: string;
  instanceCount: number;
  instances: LinkedInstance[];
}

interface ExplicitSuggestion {
  lineId: string;
  lineIndex: number;
  field: "words" | "backgroundWords";
  wordIndices: number[];
  word: string;
  fingerprint: string;
  linked?: LinkedInfo;
}

interface FieldHit {
  wordIndices: number[];
  word: string;
}

interface RawHit extends FieldHit {
  line: LyricLine;
  lineIndex: number;
  field: "words" | "backgroundWords";
}

// -- Matcher (singleton) -------------------------------------------------------

let cachedMatcher: RegExpMatcher | null = null;

function getMatcher(): RegExpMatcher {
  if (cachedMatcher) return cachedMatcher;
  cachedMatcher = new RegExpMatcher({
    ...englishDataset.build(),
    ...englishRecommendedTransformers,
  });
  return cachedMatcher;
}

// -- Word-range mapping --------------------------------------------------------

interface WordRange {
  start: number;
  end: number;
  text: string;
  syllableIndices: number[];
}

function buildWordRanges(text: string): { canonical: string; ranges: WordRange[] } {
  const { parts, trailingSpace } = splitIntoWordsWithMeta(text, getSplitCharacter());
  if (parts.length === 0) return { canonical: "", ranges: [] };

  const ranges: WordRange[] = [];
  const pieces: string[] = [];
  let offset = 0;
  let syllableBuffer: number[] = [];
  let textBuffer = "";

  for (let i = 0; i < parts.length; i++) {
    syllableBuffer.push(i);
    textBuffer += parts[i];
    const finishesWord = trailingSpace[i] || i === parts.length - 1;
    if (!finishesWord) continue;

    const start = offset;
    const end = start + textBuffer.length;
    pieces.push(textBuffer);
    ranges.push({ start, end, text: textBuffer, syllableIndices: syllableBuffer });

    if (i < parts.length - 1) {
      pieces.push(" ");
      offset = end + 1;
    } else {
      offset = end;
    }
    syllableBuffer = [];
    textBuffer = "";
  }

  return { canonical: pieces.join(""), ranges };
}

function rangeForOffset(ranges: WordRange[], startIndex: number): WordRange | null {
  for (const r of ranges) {
    if (startIndex >= r.start && startIndex < r.end) return r;
  }
  return null;
}

// -- Fingerprint ---------------------------------------------------------------

function normalizeWordKey(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function standaloneFingerprint(
  lineId: string,
  field: "words" | "backgroundWords",
  wordIndex: number,
  word: string,
): string {
  return `${lineId}:${field}:${wordIndex}:${normalizeWordKey(word)}`;
}

function linkedFingerprint(
  groupId: string,
  templateLineIdx: number,
  field: "words" | "backgroundWords",
  wordIndex: number,
  word: string,
): string {
  return `group:${groupId}:${templateLineIdx}:${field}:${wordIndex}:${normalizeWordKey(word)}`;
}

// -- Detection -----------------------------------------------------------------

function scanField(source: string, alreadyMarked: Set<number>): FieldHit[] {
  const { canonical, ranges } = buildWordRanges(source);
  if (canonical.length === 0) return [];
  const matches = getMatcher().getAllMatches(canonical, true);
  const seenStart = new Set<number>();
  const hits: FieldHit[] = [];
  for (const m of matches) {
    const range = rangeForOffset(ranges, m.startIndex);
    if (!range) continue;
    if (seenStart.has(range.start)) continue;
    const allMarked = range.syllableIndices.every((idx) => alreadyMarked.has(idx));
    if (allMarked) continue;
    seenStart.add(range.start);
    hits.push({ wordIndices: range.syllableIndices, word: range.text });
  }
  return hits;
}

// Earlier lyrics kept beside the current ones: about two full rewrites of a 2000 line song.
const RETAINED_EARLIER_FIELDS = 4096;

let scannedSplitChar = "";
const hitsByField = new Map<string, FieldHit[]>();

function fieldHits(source: string, words: readonly WordTiming[] | undefined): FieldHit[] {
  const marked = alreadyMarkedSet(words);
  const key = `${[...marked].join(",")}\u0000${source}`;
  const cached = hitsByField.get(key);
  if (cached) hitsByField.delete(key);
  const hits = cached ?? scanField(source, marked);
  hitsByField.set(key, hits);
  return hits;
}

// Only timed words take a mark, so a word not yet timed, or a line-synced line, gets no suggestion.
function timedHits(source: string, words: readonly WordTiming[]): FieldHit[] {
  return fieldHits(source, words).filter((hit) => hit.wordIndices.every((index) => index < words.length));
}

function forgetOldestFields(fieldsInRun: number): void {
  let excess = hitsByField.size - fieldsInRun - RETAINED_EARLIER_FIELDS;
  for (const key of hitsByField.keys()) {
    if (excess-- <= 0) return;
    hitsByField.delete(key);
  }
}

function alreadyMarkedSet(words: readonly WordTiming[] | undefined): Set<number> {
  const set = new Set<number>();
  if (!words) return set;
  for (let i = 0; i < words.length; i++) {
    if (words[i].explicit === true) set.add(i);
  }
  return set;
}

function isLinked(line: LyricLine): boolean {
  return line.groupId !== undefined && line.templateLineIdx !== undefined && !line.detached;
}

function findExplicitWords(lines: LyricLine[], groups: LinkGroup[] = []): ExplicitSuggestion[] {
  const splitChar = getSplitCharacter();
  if (splitChar !== scannedSplitChar) {
    hitsByField.clear();
    scannedSplitChar = splitChar;
  }
  const raw: RawHit[] = [];
  let fieldsInRun = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const mainText = lineText(line, getSplitCharacter());
    if (mainText && mainText.trim().length > 0) {
      fieldsInRun++;
      for (const hit of timedHits(mainText, timedSyllables(mainTrack(line)))) {
        raw.push({ ...hit, line, lineIndex: i, field: "words" });
      }
    }
    const bgText = backgroundText(line, getSplitCharacter());
    if (bgText && bgText.trim().length > 0) {
      fieldsInRun++;
      for (const hit of timedHits(bgText, timedSyllables(backgroundTrack(line)))) {
        raw.push({ ...hit, line, lineIndex: i, field: "backgroundWords" });
      }
    }
  }
  forgetOldestFields(fieldsInRun);

  const groupLabelById = new Map(groups.map((g) => [g.id, g.label]));
  const linkedBuckets = new Map<string, RawHit[]>();
  const standaloneHits: RawHit[] = [];

  for (const hit of raw) {
    if (!isLinked(hit.line)) {
      standaloneHits.push(hit);
      continue;
    }
    const key = linkedFingerprint(
      hit.line.groupId as string,
      hit.line.templateLineIdx as number,
      hit.field,
      hit.wordIndices[0],
      hit.word,
    );
    const bucket = linkedBuckets.get(key);
    if (bucket) bucket.push(hit);
    else linkedBuckets.set(key, [hit]);
  }

  const out: ExplicitSuggestion[] = [];

  for (const [fingerprint, hits] of linkedBuckets) {
    if (hits.length === 1) {
      const hit = hits[0];
      out.push({
        lineId: hit.line.id,
        lineIndex: hit.lineIndex,
        field: hit.field,
        wordIndices: hit.wordIndices,
        word: hit.word,
        fingerprint: standaloneFingerprint(hit.line.id, hit.field, hit.wordIndices[0], hit.word),
      });
      continue;
    }

    const sorted = hits.toSorted((a, b) => (a.line.instanceIdx ?? 0) - (b.line.instanceIdx ?? 0));
    const representative = sorted[0];
    out.push({
      lineId: representative.line.id,
      lineIndex: representative.lineIndex,
      field: representative.field,
      wordIndices: representative.wordIndices,
      word: representative.word,
      fingerprint,
      linked: {
        groupId: representative.line.groupId as string,
        groupLabel: groupLabelById.get(representative.line.groupId as string) ?? "Group",
        instanceCount: sorted.length,
        instances: sorted.map((h) => ({
          lineId: h.line.id,
          lineIndex: h.lineIndex,
          instanceIdx: h.line.instanceIdx ?? 0,
        })),
      },
    });
  }

  for (const hit of standaloneHits) {
    out.push({
      lineId: hit.line.id,
      lineIndex: hit.lineIndex,
      field: hit.field,
      wordIndices: hit.wordIndices,
      word: hit.word,
      fingerprint: standaloneFingerprint(hit.line.id, hit.field, hit.wordIndices[0], hit.word),
    });
  }

  return out;
}

// -- Exports -------------------------------------------------------------------

export type { ExplicitSuggestion };
export { findExplicitWords };
