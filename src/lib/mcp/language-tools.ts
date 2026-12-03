import { setLanguageLines } from "@braccato/insync/commands/languages";
import type { LanguagePieces, LineLanguage } from "@braccato/insync/language";
import { alignTrackToLine } from "@braccato/insync/language-align";
import { languageSourceFingerprint } from "@braccato/insync/language-fingerprint";
import { lineTranslations, lineTransliteration, withLanguages } from "@braccato/insync/language-line-languages";
import { wholeLineSegments } from "@braccato/insync/language-manual-segments";
import { pieceOf, trackPieces } from "@braccato/insync/language-pieces";
import type { LineUpdate, LyricLine } from "@braccato/insync/line";
import { backgroundText, lineText } from "@braccato/insync/line-text";
import { roleWords } from "@braccato/insync/line-track";
import type { WordTiming } from "@braccato/insync/word-timing";
import {
  type LanguageLineArg,
  languageLines,
  optionalString,
  requiredString,
  type ToolArgs,
} from "@/domain/mcp/tool-args";
import { linesById, requireEditableLines, requireOpenProject } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";
import { getSplitCharacter } from "@/utils/split-character";

// -- Helpers ------------------------------------------------------------------

function prepare(args: ToolArgs): { input: LanguageLineArg[]; byId: Map<string, LyricLine> } {
  requireOpenProject(optionalString(args, "projectId"));
  const lines = requireEditableLines();
  const input = languageLines(args);
  return {
    input,
    byId: linesById(
      lines,
      input.map((line) => line.lineId),
    ),
  };
}

function lineFor(byId: Map<string, LyricLine>, id: string): LyricLine {
  const line = byId.get(id);
  if (!line) throw new Error(`line ${id} vanished after validation`);
  return line;
}

function mappedSyllables(
  words: WordTiming[] | undefined,
  pieces: LanguagePieces | undefined,
): Array<{ text: string; transliteration: string }> | undefined {
  return words?.map((word) => ({ text: word.text, transliteration: pieceOf(pieces, word)?.text ?? "" }));
}

// A language-only write: never let it reshape the lyrics or reach the shared timing copy.
function commit(updates: LineUpdate[]): void {
  useProjectStore.getState().commit(setLanguageLines(updates));
}

// -- Tools --------------------------------------------------------------------

function setTransliterations(args: ToolArgs): unknown {
  const { input, byId } = prepare(args);
  const requestedLanguage = optionalString(args, "language")?.trim();
  const songLanguage = useProjectStore.getState().metadata.language;
  const splitChar = getSplitCharacter();
  const updates: LineUpdate[] = [];
  const results = input.map(({ lineId, text, backgroundText: backgroundReading }) => {
    const line = lineFor(byId, lineId);
    const existing = lineTransliteration(line);
    const source = lineText(line, splitChar);
    const sourceBackground = backgroundText(line, splitChar);
    const main = text.trim();
    const background = (backgroundReading ?? existing?.bg?.text ?? "").trim();
    const track: LineLanguage = {
      language: requestedLanguage || existing?.language || `${songLanguage || "und"}-Latn`,
      main: { text: main, segments: wholeLineSegments(source, main) },
      ...(background
        ? { bg: { text: background, segments: wholeLineSegments(sourceBackground ?? "", background) } }
        : {}),
      origin: "import",
      sourceFingerprint: languageSourceFingerprint(splitChar, source, sourceBackground),
    };
    const lineUpdates =
      main || background
        ? alignTrackToLine(line, track, splitChar)
        : withLanguages(line, { transliteration: undefined });
    updates.push({ id: lineId, updates: lineUpdates });
    const next = { ...line, ...lineUpdates };
    const written = lineTransliteration(next);
    return {
      lineId,
      alignment: written?.main.alignmentStatus ?? null,
      syllables: mappedSyllables(roleWords(next, "main"), trackPieces(next, "main")),
      ...(background
        ? {
            backgroundAlignment: written?.bg?.alignmentStatus ?? null,
            backgroundSyllables: mappedSyllables(roleWords(next, "bg"), trackPieces(next, "bg")),
          }
        : {}),
    };
  });
  commit(updates);
  return { saved: results.length, lines: results };
}

function setTranslations(args: ToolArgs): unknown {
  const { input, byId } = prepare(args);
  const language = requiredString(args, "language").trim();
  const splitChar = getSplitCharacter();
  const updates: LineUpdate[] = input.map(({ lineId, text, backgroundText: backgroundTranslation }) => {
    const line = lineFor(byId, lineId);
    const { [language]: existing, ...others } = lineTranslations(line) ?? {};
    const main = text.trim();
    const background = (backgroundTranslation ?? existing?.bg?.text ?? "").trim();
    if (!main && !background) return { id: lineId, updates: withLanguages(line, { translations: others }) };
    const track: LineLanguage = {
      language,
      main: { text: main },
      ...(background ? { bg: { text: background } } : {}),
      origin: "import",
      sourceFingerprint: languageSourceFingerprint(
        splitChar,
        lineText(line, splitChar),
        backgroundText(line, splitChar),
      ),
    };
    return { id: lineId, updates: withLanguages(line, { translations: { ...others, [language]: track } }) };
  });
  commit(updates);
  return { saved: updates.length, language };
}

// -- Exports ------------------------------------------------------------------

export { mappedSyllables, setTranslations, setTransliterations };
