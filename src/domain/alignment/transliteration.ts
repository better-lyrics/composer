import { lineTransliteration } from "@braccato/insync/language-line-languages";
import { pieceOf } from "@braccato/insync/language-pieces";
import type { LyricLine } from "@braccato/insync/line";
import { backgroundText, lineText } from "@braccato/insync/line-text";
import { trackRole, trackWords, type WordTrack } from "@braccato/insync/line-track";
import { getSplitCharacter } from "@/utils/split-character";

// -- Functions ----------------------------------------------------------------

function comparable(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, "");
}

/**
 * The romanization of a line's lyrics or its background vocals, used as what's
 * actually sung: lyrics-specific readings (運命 as "sadame") beat the
 * dictionaries. Lines whose "transliteration" is just the line again (English
 * lines in a Japanese song) use the dictionaries, as do stale transliterations
 * of edited lyrics.
 */
function sungTransliteration(line: LyricLine, type: WordTrack = "word"): string | null {
  const track = lineTransliteration(line);
  if (!track || track.stale) return null;
  const splitChar = getSplitCharacter();
  const role = trackRole(type);
  const sung = role === "main" ? lineText(line, splitChar) : (backgroundText(line, splitChar) ?? "");
  const side = track[role];
  const text =
    side?.text?.trim() ||
    (trackWords(line, type) ?? [])
      .map((word) => pieceOf(side?.pieces, word)?.text ?? "")
      .join(" ")
      .trim();
  if (!text || comparable(text) === comparable(sung)) return null;
  return text;
}

// -- Exports ------------------------------------------------------------------

export { sungTransliteration };
