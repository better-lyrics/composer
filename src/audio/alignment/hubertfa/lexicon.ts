import { hasLatinLetter } from "@braccato/insync/language-script-detection";
import { hasLetterOrDigit } from "@braccato/insync/letter-or-digit";
import { lookupInflected } from "@/audio/alignment/hubertfa/inflection";
import { guessPhones } from "@/audio/alignment/hubertfa/letter-to-sound";
import { stripMarks } from "@/audio/alignment/hubertfa/romanization";

// Word → phone lookup against HubertFA's English dictionary (ds_cmudict-07b).
// Mirrors the benchmark's normalisation so lyric spellings like "Don’t,",
// "lovin'" and "oh-oh" find an entry. Words with no entry are reported rather
// than dropped: dropping one shifts every later word in the line. A word made
// of letters gets a pronunciation guessed from its spelling instead, so the
// rest of its line still aligns.

// -- Types --------------------------------------------------------------------

type Pronunciations = Map<string, string[]>;

type Lookup =
  | { kind: "phones"; phones: string[] }
  | { kind: "guessed"; phones: string[]; key: string }
  | { kind: "silent" }
  | { kind: "unknown"; key: string };

// -- Constants ----------------------------------------------------------------

const CONTRACTION_SUFFIXES = ["n't", "'re", "'ll", "'ve", "'s", "'d", "'m"];
// Lyric spellings the dictionary doesn't have, as phones (ARPAbet, schwa as ax).
const LYRIC_SPELLINGS: Record<string, string[]> = {
  woah: ["w", "ow"],
  tryna: ["t", "r", "ay", "n", "ax"],
  imma: ["ay", "m", "ax"],
  finna: ["f", "ih", "n", "ax"],
  cuz: ["k", "ax", "z"],
  coz: ["k", "ax", "z"],
};

// Cyrillic and Greek letters drawn like Latin ones, by code point because they can't be told apart on screen.
// Lyrics copied from the web sometimes carry them inside an English word ("really" with a Cyrillic e), and dropping
// the letter would look up "rally".
const LOOKALIKE_LETTERS: Record<string, string> = Object.fromEntries(
  [
    // Cyrillic capitals, then small letters.
    ["\u0410\u0412\u0415\u041a\u041c\u041d\u041e\u0420\u0421\u0422\u0425", "ABEKMHOPCTX"],
    ["\u0430\u0435\u043e\u0440\u0441\u0443\u0445\u0455\u0456\u0458", "aeopcyxsij"],
    // Greek capitals and omicron.
    ["\u0391\u0392\u0395\u0397\u0399\u039a\u039c\u039d\u039f\u03a1\u03a4\u03a7\u03bf", "ABEHIKMNOPTXo"],
  ].flatMap(([from = "", to = ""]) => [...from].map((letter, index): [string, string] => [letter, to.charAt(index)])),
);
const LOOKALIKE_PATTERN = new RegExp(`[${Object.keys(LOOKALIKE_LETTERS).join("")}]`, "g");

// -- Functions ----------------------------------------------------------------

function parseDictionary(text: string): Pronunciations {
  const entries: Pronunciations = new Map();
  for (const line of text.split("\n")) {
    const tab = line.indexOf("\t");
    if (tab <= 0) continue;
    const word = line.slice(0, tab).trim();
    const phones = line
      .slice(tab + 1)
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (word && phones.length > 0 && !entries.has(word)) entries.set(word, phones);
  }
  return entries;
}

// Only a word that also has a Latin letter is read this way: one without is in the other script.
function foldLookalikes(word: string): string {
  if (!hasLatinLetter(word)) return word;
  return word.replace(LOOKALIKE_PATTERN, (letter) => LOOKALIKE_LETTERS[letter] ?? letter);
}

function normalizeWord(word: string): string {
  return foldLookalikes(stripMarks(word.normalize("NFKC")))
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[^a-z0-9'\- ]/g, "")
    .replace(/^-+|-+$/g, "");
}

// Spellings to try, best first: as written, without edge apostrophes,
// g-dropping restored ("lovin'" → "loving"), apostrophes removed, and a
// missing contraction apostrophe put back ("thats" → "that's").
function spellingVariants(word: string): string[] {
  const bare = word.replace(/^'+|'+$/g, "");
  const variants = [word, bare];
  if (word.endsWith("in'")) variants.push(`${word.slice(0, -1)}g`);
  variants.push(bare.replaceAll("'", ""));
  const plain = bare.replaceAll("'", "");
  for (const suffix of CONTRACTION_SUFFIXES) {
    const letters = suffix.replace("'", "");
    if (plain.length > letters.length && plain.endsWith(letters)) {
      const stem = plain.slice(0, plain.length - letters.length);
      variants.push(suffix === "n't" ? `${stem}n't` : `${stem}${suffix}`);
    }
  }
  return variants.filter((v) => v.length > 0);
}

function lookupNormalized(word: string, dictionary: Pronunciations): string[] | null {
  const exact = dictionary.get(word) ?? LYRIC_SPELLINGS[word];
  if (exact) return [...exact];
  // "lovin'" / "lovin" sound like "loving" with the final ng sung as n.
  const stem = word.replace(/'+$/, "");
  const withG = dictionary.get(`${stem}g`);
  if (stem.endsWith("in") && withG) {
    const phones = [...withG];
    if (phones[phones.length - 1] === "ng") phones[phones.length - 1] = "n";
    return phones;
  }
  for (const variant of spellingVariants(word)) {
    const hit = dictionary.get(variant);
    if (hit) return [...hit];
  }
  const inflected = lookupInflected(stem, (base) => dictionary.get(base));
  if (inflected) return inflected;
  if (/[- ]/.test(word)) {
    const phones: string[] = [];
    for (const piece of word.split(/[- ]+/).filter(Boolean)) {
      const hit = lookupNormalized(piece, dictionary);
      if (!hit) return null;
      phones.push(...hit);
    }
    return phones;
  }
  return null;
}

// Punctuation and symbols ("—", "♪") are silent. A word in a script the
// dictionary doesn't cover is unknown, not silent, so its line falls back
// instead of being aligned as if it had no lyrics.
function lookupWord(word: string, dictionary: Pronunciations): Lookup {
  if (!hasLetterOrDigit(word)) return { kind: "silent" };
  const key = normalizeWord(word);
  if (!/[a-z0-9]/.test(key)) return { kind: "unknown", key: word.trim() };
  const phones = lookupNormalized(key, dictionary);
  if (phones) return { kind: "phones", phones };
  // Numbers need spelling out; a guess from their digits would be nonsense.
  const guess = /\d/.test(key) ? null : guessPhones(key);
  return guess ? { kind: "guessed", phones: guess, key } : { kind: "unknown", key };
}

// -- Exports ------------------------------------------------------------------

export type { Pronunciations };
export { lookupWord, parseDictionary };
