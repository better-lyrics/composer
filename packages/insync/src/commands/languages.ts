import type { LyricCommand } from "./command";
import { lineEditCommand, patchLines } from "./line-edits";
import { refused } from "./outcome";
import { lineTranslations, withLanguages } from "../language-line-languages";
import type { LanguagePieces } from "../language";
import { withConfirmedPieces } from "../language-review";
import type { LineUpdate, LyricLine } from "../line";

// -- Constants ----------------------------------------------------------------

const ALIGN_TRANSLITERATION = "align transliteration";
// Typed and confirmed language fields never reach the shared timing copy.
const LANGUAGE_FIELD_EDIT = { copiesSharedTiming: false } as const;

// -- Helpers ------------------------------------------------------------------

function languageUpdates(command: string, updates: readonly LineUpdate[]): LyricCommand {
  return lineEditCommand({ command, args: updates.map((update) => update.id) }, () => updates);
}

// -- Commands -----------------------------------------------------------------

function setLanguageFields(lineId: string, fields: Partial<LyricLine>): LyricCommand {
  return lineEditCommand(
    { command: "set language fields", args: [lineId] },
    (root) =>
      root.lines.some((line) => line.id === lineId)
        ? [{ id: lineId, updates: fields }]
        : refused({ reason: "line-gone", lineId }),
    LANGUAGE_FIELD_EDIT,
  );
}

function saveTransliterationAlignment(
  lineId: string,
  field: "words" | "backgroundWords",
  pieces: LanguagePieces | undefined,
): LyricCommand {
  return lineEditCommand(
    { command: ALIGN_TRANSLITERATION, args: [lineId, field] },
    (root, ctx) => {
      const line = root.lines.find((candidate) => candidate.id === lineId);
      if (!line) return refused({ reason: "line-gone", lineId });
      return [{ id: lineId, updates: withConfirmedPieces(line, field, pieces, ctx.splitChar) }];
    },
    LANGUAGE_FIELD_EDIT,
  );
}

// Language fields of many lines written as one step, as an agent writes them over MCP.
function setLanguageLines(updates: readonly LineUpdate[]): LyricCommand {
  return lineEditCommand(
    { command: "set language lines", args: updates.map((update) => update.id) },
    () => updates,
    LANGUAGE_FIELD_EDIT,
  );
}

function applyGeneratedLanguages(updates: readonly LineUpdate[]): LyricCommand {
  return languageUpdates("generate languages", updates);
}

function pasteLanguageLines(updates: readonly LineUpdate[]): LyricCommand {
  return languageUpdates("paste languages", updates);
}

function removeTranslation(language: string): LyricCommand {
  return lineEditCommand({ command: "remove translation", args: [language] }, (root) =>
    root.lines.flatMap((line) => {
      const current = lineTranslations(line);
      if (!current?.[language]) return [];
      const translations = { ...current };
      delete translations[language];
      return [{ id: line.id, updates: withLanguages(line, { translations }) }];
    }),
  );
}

// Joins the step that changed the lyrics (mode "amend"), so it never copies shared timing or derives text.
function refreshGeneratedLanguages(updates: readonly LineUpdate[]): LyricCommand {
  return { ...patchLines(updates), note: { command: "refresh languages", args: updates.map((update) => update.id) } };
}

// -- Exports ------------------------------------------------------------------

export {
  ALIGN_TRANSLITERATION,
  applyGeneratedLanguages,
  pasteLanguageLines,
  refreshGeneratedLanguages,
  removeTranslation,
  saveTransliterationAlignment,
  setLanguageFields,
  setLanguageLines,
};
