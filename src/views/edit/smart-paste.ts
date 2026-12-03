import { readsAsGeniusLyrics, readsAsGeniusPageCopy } from "@braccato/insync/lyrics-file-genius-text";
import { hasUnsupportedTags, type ParseResult } from "@braccato/insync/parse-result";
import { QRC_LINE_HEADER_REGEX, QRC_WORD_TAG_REGEX } from "@/domain/lyrics-file/qrc-syntax";
import type { ProjectFileContents } from "@/lib/project-file-read";
import { PARSERS } from "@/utils/lyrics-parsers";
import { detectFileType, type LyricsFileType } from "@/utils/lyrics-parsers/detect";
import { readProjectFileText } from "@/views/lyrics-import-modal/import-lyrics-source";

// -- Types --------------------------------------------------------------------

type PastedText =
  | { kind: "project-file"; contents: ProjectFileContents }
  | { kind: "lyrics-file"; parsed: ParseResult }
  | { kind: "typed-text" };

type PasteScope = "whole-text" | "insert";

// -- Constants ----------------------------------------------------------------

const TYPED_TEXT: PastedText = { kind: "typed-text" };
const LEADING_BOM_AND_BLANK_LINES = /^\uFEFF?(?:[ \t]*\r?\n)*/;
const TTML_DOCUMENT_START = /^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<tt[\s>]/;
const QRC_LINE_AT_LINE_START = new RegExp(`^\\s*${QRC_LINE_HEADER_REGEX.source}`, "m");

// -- Helpers ------------------------------------------------------------------

// File sniffing finds a format anywhere in the text; a paste only counts when the text reads as a whole document.
// Tagged lyrics without the Genius page header may be a fragment, so they import only over the whole text.
function readsAsWholeDocument(fileType: LyricsFileType, text: string, scope: PasteScope): boolean {
  if (fileType === "txt") return readsAsGeniusPageCopy(text) || (scope === "whole-text" && readsAsGeniusLyrics(text));
  if (fileType === "ttml") return TTML_DOCUMENT_START.test(text);
  if (fileType === "qrc") {
    return text.includes("<QrcInfos") || (QRC_LINE_AT_LINE_START.test(text) && QRC_WORD_TAG_REGEX.test(text));
  }
  return fileType === "lrc" || fileType === "srt";
}

// -- Classification -----------------------------------------------------------

function classifyPastedText(text: string, fallbackDuration?: number, scope: PasteScope = "whole-text"): PastedText {
  const contents = readProjectFileText(text);
  if (contents) return { kind: "project-file", contents };
  const body = text.replace(LEADING_BOM_AND_BLANK_LINES, "");
  const fileType = detectFileType("", body);
  if (fileType === "unknown" || !readsAsWholeDocument(fileType, body, scope)) return TYPED_TEXT;
  const parsed = PARSERS[fileType](body, fallbackDuration);
  return parsed.lines.length > 0 || hasUnsupportedTags(parsed.issues) ? { kind: "lyrics-file", parsed } : TYPED_TEXT;
}

// -- Exports ------------------------------------------------------------------

export type { PasteScope };
export { classifyPastedText };
