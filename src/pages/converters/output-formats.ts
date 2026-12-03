import type { LyricFormat } from "@braccato/highlight";
import { generateTTML } from "@braccato/insync/ttml/write";
import { writeLrc } from "@/utils/lyrics-writers/lrc";
import { writeQrc } from "@/utils/lyrics-writers/qrc";
import type { LyricsWriterInput } from "@/utils/lyrics-writers/shared";
import { writeSrt } from "@/utils/lyrics-writers/srt";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

interface OutputFormat {
  label: string;
  extension: Exclude<LyricFormat, "plain">;
  mimeType: string;
  write: (document: LyricsWriterInput) => string;
}

// -- Constants ----------------------------------------------------------------

const TTML_OUTPUT: OutputFormat = {
  label: "TTML",
  extension: "ttml",
  mimeType: "application/ttml+xml",
  write: (document) => generateTTML({ ...document, splitChar: getSplitCharacter() }),
};
const LRC_OUTPUT: OutputFormat = { label: "LRC", extension: "lrc", mimeType: "text/plain", write: writeLrc };
const SRT_OUTPUT: OutputFormat = { label: "SRT", extension: "srt", mimeType: "application/x-subrip", write: writeSrt };
const QRC_OUTPUT: OutputFormat = { label: "QRC", extension: "qrc", mimeType: "text/plain", write: writeQrc };

// -- Exports ------------------------------------------------------------------

export type { OutputFormat };
export { LRC_OUTPUT, QRC_OUTPUT, SRT_OUTPUT, TTML_OUTPUT };
