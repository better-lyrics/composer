import type { ParseResult, ParserFn } from "@braccato/insync/parse-result";
import { parseTtml } from "@braccato/insync/ttml/read";
import { detectFileType, type LyricsFileType } from "@/utils/lyrics-parsers/detect";
import { parseLrc } from "@/utils/lyrics-parsers/lrc";
import { parseQrc } from "@/utils/lyrics-parsers/qrc";
import { parseSrt } from "@/utils/lyrics-parsers/srt";
import { parseTxt } from "@/utils/lyrics-parsers/txt";
import { getSplitCharacter } from "@/utils/split-character";

// -- Registry -----------------------------------------------------------------

const PARSERS: Record<Exclude<LyricsFileType, "unknown">, ParserFn> = {
  txt: parseTxt,
  lrc: parseLrc,
  srt: parseSrt,
  ttml: (content) => parseTtml(content, getSplitCharacter()),
  qrc: parseQrc,
};

// -- Main Parser --------------------------------------------------------------

function parseLyricsFile(filename: string, content: string, fallbackDuration?: number): ParseResult {
  const fileType = detectFileType(filename, content);
  const parser = fileType === "unknown" ? parseTxt : PARSERS[fileType];
  return parser(content, fallbackDuration);
}

// -- Exports ------------------------------------------------------------------

export type { ParseResult };
export { PARSERS, parseLyricsFile };
