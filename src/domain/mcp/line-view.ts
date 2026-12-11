import type { LanguagePieces, TransliterationAlignmentStatus } from "@braccato/insync/language";
import {
  planTransliterationAlignment,
  timedPrefixText,
  withAlignedTransliteration,
} from "@braccato/insync/language-align";
import { lineTranslations, lineTransliteration } from "@braccato/insync/language-line-languages";
import { mappedTransliteration, pieceOf, trackPieces } from "@braccato/insync/language-pieces";
import { getLanguageReviewTracks } from "@braccato/insync/language-review";
import type { LyricLine } from "@braccato/insync/line";
import { isLineSynced, isWordSynced } from "@braccato/insync/line-predicates";
import { backgroundText, lineText } from "@braccato/insync/line-text";
import { mainTrack, roleWords, untimedSyllablesOf } from "@braccato/insync/line-track";
import type { WordTiming } from "@braccato/insync/word-timing";
import { fnv1a } from "@braccato/insync/fnv1a";
import { mainBounds } from "@braccato/insync/line-bounds";
import { timingFingerprint } from "@/domain/alignment/fingerprint";

// -- Types --------------------------------------------------------------------

interface SyllableView {
  /** The syllable's id for set_word_timing. Ids last until Composer reloads. */
  id: string;
  text: string;
  begin: number;
  end: number;
  transliteration?: string;
}

interface LineView {
  lineId: string;
  number: number;
  text: string;
  /** The singer's agent id, as get_project lists them. */
  singer: string;
  backgroundText?: string;
  timing: "word" | "line" | "none";
  /** Changes whenever the line's timing does; pass it back to timing writes to refuse a stale edit. */
  timingVersion: string;
  /** The line's span, for line timing; word timing is in the syllables. */
  begin?: number;
  end?: number;
  /** Without word timing: the syllable slots set_line_timing's syllables time, in order. */
  slots?: string[];
  syllables?: SyllableView[];
  backgroundSyllables?: SyllableView[];
  transliteration?: {
    language: string;
    text: string;
    backgroundText?: string;
    alignment?: TransliterationAlignmentStatus;
    backgroundAlignment?: TransliterationAlignmentStatus;
    /** "estimated": Composer computes this split on the fly; nothing is saved on the syllables yet. */
    split?: "saved" | "estimated";
    backgroundSplit?: "saved" | "estimated";
  };
  translations?: Record<string, { text: string; backgroundText?: string }>;
  issues: string[];
}

// -- Helpers ------------------------------------------------------------------

function seconds(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function syllables(words: WordTiming[] | undefined, pieces: LanguagePieces | undefined): SyllableView[] | undefined {
  return words?.map((word) => {
    const reading = pieceOf(pieces, word)?.text;
    return {
      id: word.id,
      text: word.text,
      begin: seconds(word.begin),
      end: seconds(word.end),
      ...(reading !== undefined ? { transliteration: reading } : {}),
    };
  });
}

function spanOf(line: LyricLine): { begin?: number; end?: number } {
  const bounds = mainBounds(line);
  return bounds ? { begin: seconds(bounds.begin), end: seconds(bounds.end) } : {};
}

// -- Functions ----------------------------------------------------------------

function timingVersion(line: LyricLine): string {
  return fnv1a(timingFingerprint(line)).toString(36);
}

/**
 * Auto-align and lyric edits can leave syllables with no stored reading. Composer
 * then estimates the split wherever it shows or exports the line, so report that
 * estimate's status rather than treating the syllables as empty.
 */
function estimatedStatus(
  words: WordTiming[] | undefined,
  pieces: LanguagePieces | undefined,
  text: string,
  reading: string | undefined,
): TransliterationAlignmentStatus | null {
  if (!reading?.trim() || !words?.length || mappedTransliteration(words, pieces) !== null) return null;
  return planTransliterationAlignment(words, pieces, timedPrefixText(text, words, reading)).status;
}

interface PartSplit {
  /** The estimate's status for an estimated split; the saved status, which auto-align leaves stale, otherwise. */
  status?: TransliterationAlignmentStatus;
  estimated: boolean;
}

function partSplits(line: LyricLine, splitChar: string): { main: PartSplit; background: PartSplit } {
  const track = lineTransliteration(line);
  const main = estimatedStatus(
    roleWords(line, "main"),
    trackPieces(line, "main"),
    lineText(line, splitChar),
    track?.main.text,
  );
  const background = estimatedStatus(
    roleWords(line, "bg"),
    trackPieces(line, "bg"),
    backgroundText(line, splitChar) ?? "",
    track?.bg?.text,
  );
  return {
    main: { status: main ?? track?.main.alignmentStatus, estimated: main !== null },
    background: { status: background ?? track?.bg?.alignmentStatus, estimated: background !== null },
  };
}

/** The same warnings the Languages tab shows, as stable codes an agent can act on. */
function lineIssues(line: LyricLine, splitChar: string): string[] {
  const issues = getLanguageReviewTracks(line, splitChar).flatMap((track) =>
    track.kind === "translation"
      ? [`translation-source-changed:${track.language}`]
      : track.reasons.map((reason) =>
          reason === "alignment" ? "transliteration-alignment-needs-review" : "transliteration-source-changed",
        ),
  );
  const parts = Object.values(partSplits(line, splitChar));
  if (parts.some((part) => part.status === "unresolved")) issues.push("transliteration-does-not-fit-syllables");
  const guessed = parts.some((part) => part.estimated && part.status === "needs-review");
  if (guessed && !issues.includes("transliteration-alignment-needs-review")) {
    issues.push("transliteration-alignment-needs-review");
  }
  return issues;
}

function lineView(line: LyricLine, index: number, splitChar: string): LineView {
  const track = lineTransliteration(line);
  const aligned = withAlignedTransliteration(line, splitChar);
  const words = roleWords(aligned, "main");
  const backgroundWords = roleWords(aligned, "bg");
  const background = backgroundText(line, splitChar);
  const splits = partSplits(line, splitChar);
  const translations = Object.entries(lineTranslations(line) ?? {});
  return {
    lineId: line.id,
    number: index + 1,
    text: lineText(line, splitChar),
    singer: mainTrack(line).agentId,
    ...(background ? { backgroundText: background } : {}),
    timing: isWordSynced(line) ? "word" : isLineSynced(line) ? "line" : "none",
    timingVersion: timingVersion(line),
    ...spanOf(line),
    ...(isWordSynced(line) ? {} : { slots: untimedSyllablesOf(line, "main").map((slot) => slot.text) }),
    ...(words?.length ? { syllables: syllables(words, trackPieces(aligned, "main")) } : {}),
    ...(backgroundWords?.length ? { backgroundSyllables: syllables(backgroundWords, trackPieces(aligned, "bg")) } : {}),
    ...(track
      ? {
          transliteration: {
            language: track.language,
            text: track.main.text,
            ...(track.bg?.text ? { backgroundText: track.bg.text } : {}),
            ...(splits.main.status ? { alignment: splits.main.status } : {}),
            ...(splits.background.status ? { backgroundAlignment: splits.background.status } : {}),
            ...(track.main.text.trim() && words?.length
              ? { split: splits.main.estimated ? "estimated" : "saved" }
              : {}),
            ...(track.bg?.text?.trim() && backgroundWords?.length
              ? { backgroundSplit: splits.background.estimated ? "estimated" : "saved" }
              : {}),
          },
        }
      : {}),
    ...(translations.length > 0
      ? {
          translations: Object.fromEntries(
            translations.map(([language, translation]) => [
              language,
              {
                text: translation.main.text,
                ...(translation.bg?.text ? { backgroundText: translation.bg.text } : {}),
              },
            ]),
          ),
        }
      : {}),
    issues: lineIssues(line, splitChar),
  };
}

// -- Exports ------------------------------------------------------------------

export { lineIssues, lineView, timingVersion };
