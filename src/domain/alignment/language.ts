import { detectNonLatinLanguage, hasLatinLetter } from "@braccato/insync/language-script-detection";
import type { LyricLine } from "@braccato/insync/line";
import { backgroundText, lineText } from "@braccato/insync/line-text";
import { languageName } from "@braccato/insync/project-language";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { hasKana } from "@/domain/alignment/cjk";

// -- Types --------------------------------------------------------------------

/** Whether Han characters are read as Mandarin or as Japanese kanji. */
type HanReading = "zh" | "ja";

/** A language whose own spelling rules read the Latin-script words of a song set to it. Malay reads as Indonesian. */
type LatinReader = "es" | "pt" | "fr" | "de" | "it" | "tr" | "id";

/** How a song's scripts are read for alignment. */
interface LineReading {
  hanReading: HanReading;
  /** Null when Latin-script words are read as English. */
  latinReader: LatinReader | null;
}

// -- Constants ----------------------------------------------------------------

const LATIN_READERS: Readonly<Record<string, LatinReader>> = {
  es: "es",
  pt: "pt",
  fr: "fr",
  de: "de",
  it: "it",
  tr: "tr",
  id: "id",
  ms: "id",
};
// English, Mandarin and Japanese read from dictionaries, mixed freely within a
// line; the rest through a language reader. A model's manifest can claim only
// these. Every line is tried whatever the song language; lines in other scripts
// fall back to the character split.
const SUPPORTED_LANGUAGES = new Set(["en", "zh", "ja", "ko", "ar", ...Object.keys(LATIN_READERS)]);
const LANGUAGE_LIST = new Intl.ListFormat("en", { style: "long", type: "conjunction" });
// A longer list reads as its first language and a count.
const MAX_NAMED_LANGUAGES = 3;
// A picker row has room for this many cells beside its label, and its trigger for this many codes.
const MAX_ALIGNED_LANGUAGES = 4;

// -- Functions ----------------------------------------------------------------

/** The primary subtag, lowercased, with Mandarin's `cmn` read as `zh`. Null when empty. */
function baseLanguage(tag: string | undefined): string | null {
  const base = tag?.toLowerCase().split("-")[0];
  if (!base) return null;
  return base === "cmn" ? "zh" : base;
}

function isAlignableLanguage(code: string): boolean {
  const base = baseLanguage(code);
  return base !== null && SUPPORTED_LANGUAGES.has(base);
}

// Han characters are kanji in a Japanese project, or when any line has kana
// (an all-kanji line in a Japanese song would otherwise read as Mandarin),
// background vocals included.
function hanReadingFor(language: string | undefined, lines: readonly LyricLine[]): HanReading {
  const base = baseLanguage(language);
  if (base === "ja" || base === "zh") return base;
  const splitChar = DEFAULT_SPLIT_CHARACTER;
  return lines.some((line) => hasKana(lineText(line, splitChar)) || hasKana(backgroundText(line, splitChar) ?? ""))
    ? "ja"
    : "zh";
}

// Only the project language picks a Latin reader: a song with none set, or set to a
// language in another script, reads its Latin-script words as English.
function lineReadingFor(language: string | undefined, lines: readonly LyricLine[]): LineReading {
  const base = baseLanguage(language);
  return { hanReading: hanReadingFor(language, lines), latinReader: base ? (LATIN_READERS[base] ?? null) : null };
}

// The project language when set, else a guess from the lyrics' script. Kana
// anywhere wins over Han, as in `hanReadingFor`.
function songLanguage(language: string | undefined, lines: readonly LyricLine[]): string | null {
  const base = baseLanguage(language);
  if (base) return base;
  const text = lines.map((value) => lineText(value, DEFAULT_SPLIT_CHARACTER)).join("\n");
  return detectNonLatinLanguage(text) ?? (hasLatinLetter(text) ? "en" : null);
}

function coversLanguage(languages: readonly string[], code: string): boolean {
  return languages.some((language) => baseLanguage(language) === code);
}

/** Every language the lists cover, once each, in first-seen order with the song's first. */
function coverageColumns(languageLists: readonly (readonly string[])[], song: string | null): string[] {
  const columns = new Set<string>();
  for (const language of languageLists.flat()) {
    const base = baseLanguage(language);
    if (base) columns.add(base);
  }
  if (!song || !columns.has(song)) return [...columns];
  return [song, ...[...columns].filter((code) => code !== song)];
}

/** Whether there are too many languages to give each a cell beside a picker label. */
function isLongCoverage(languages: readonly string[]): boolean {
  return languages.length > MAX_ALIGNED_LANGUAGES;
}

/** The languages as prose, the song's first: "English, Chinese, and Japanese", or "Korean and 12 other languages". */
function coverageSummary(languages: readonly string[], song: string | null): string {
  const names = coverageColumns([languages], song).map(languageName);
  if (names.length <= MAX_NAMED_LANGUAGES) return LANGUAGE_LIST.format(names);
  return `${names[0]} and ${names.length - 1} other languages`;
}

// -- Exports ------------------------------------------------------------------

export type { HanReading, LatinReader, LineReading };
export {
  baseLanguage,
  coverageColumns,
  coverageSummary,
  coversLanguage,
  isAlignableLanguage,
  isLongCoverage,
  lineReadingFor,
  songLanguage,
};
