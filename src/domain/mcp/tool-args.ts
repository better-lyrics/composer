import { MAX_ROW_BATCH } from "@/domain/mcp/tool-definition";

// -- Types --------------------------------------------------------------------

type ToolArgs = Record<string, unknown>;

interface LanguageLineArg {
  lineId: string;
  text: string;
  backgroundText?: string;
}

interface EditedLineArg {
  lineId: string;
  /** New main lyrics; left out to change only the background vocals. */
  text?: string;
  /** New background vocals; an empty string clears them. */
  backgroundText?: string;
}

interface AlignmentLineArg {
  lineId: string;
  part: "main" | "background";
  slices: string[];
}

// -- Errors -------------------------------------------------------------------

/** A tool call the agent can fix by changing its arguments. */
class ToolInputError extends Error {}

// -- Readers ------------------------------------------------------------------

function isRecord(value: unknown): value is ToolArgs {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toolArgs(value: unknown): ToolArgs {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) throw new ToolInputError("Arguments must be an object.");
  return value;
}

function optionalString(args: ToolArgs, key: string): string | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new ToolInputError(`${key} must be a string.`);
  return value;
}

function requiredString(args: ToolArgs, key: string): string {
  const value = optionalString(args, key);
  if (value === undefined || !value.trim()) throw new ToolInputError(`${key} is required.`);
  return value;
}

function optionalBoolean(args: ToolArgs, key: string): boolean {
  const value = args[key];
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new ToolInputError(`${key} must be true or false.`);
  return value;
}

function optionalInteger(args: ToolArgs, key: string, fallback: number, min: number, max: number): number {
  const value = args[key];
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new ToolInputError(`${key} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

function optionalNumber(args: ToolArgs, key: string, fallback: number, min: number, max: number): number {
  const value = args[key];
  if (value === undefined) return fallback;
  return numberIn(value, key, min, max);
}

function requiredNumber(args: ToolArgs, key: string, min: number, max: number): number {
  if (args[key] === undefined) throw new ToolInputError(`${key} is required.`);
  return numberIn(args[key], key, min, max);
}

function numberIn(value: unknown, key: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new ToolInputError(`${key} must be a number from ${min} to ${max}.`);
  }
  return value;
}

function stringList(value: unknown, key: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new ToolInputError(`${key} must be a list of strings.`);
  }
  return value;
}

function optionalStringList(args: ToolArgs, key: string): string[] | undefined {
  return args[key] === undefined ? undefined : stringList(args[key], key);
}

/** A row tool's list, refused past MAX_ROW_BATCH so one call never folds the project hundreds of times. */
function rowBatch<T>(list: T[], key: string): T[] {
  if (list.length > MAX_ROW_BATCH) {
    throw new ToolInputError(`${key} takes at most ${MAX_ROW_BATCH} lines per call. Send the rest in another call.`);
  }
  return list;
}

function records(args: ToolArgs, key: string): ToolArgs[] {
  const value = args[key];
  if (!Array.isArray(value) || value.length === 0 || !value.every(isRecord)) {
    throw new ToolInputError(`${key} must be a non-empty list of objects.`);
  }
  return value;
}

function languageLines(args: ToolArgs): LanguageLineArg[] {
  return records(args, "lines").map((line, index) => {
    const at = `lines[${index}]`;
    const text = line.text;
    const backgroundText = line.backgroundText;
    if (typeof text !== "string") throw new ToolInputError(`${at}.text must be a string.`);
    if (backgroundText !== undefined && typeof backgroundText !== "string") {
      throw new ToolInputError(`${at}.backgroundText must be a string.`);
    }
    return {
      lineId: requiredString(line, "lineId"),
      text,
      ...(backgroundText !== undefined ? { backgroundText } : {}),
    };
  });
}

/** A row's new text, without its id: what edit_lines and insert_lines both take. */
function rowText(line: ToolArgs, at: string, textRequired: boolean): Omit<EditedLineArg, "lineId"> {
  const { text, backgroundText } = line;
  if (backgroundText !== undefined && typeof backgroundText !== "string") {
    throw new ToolInputError(`${at}.backgroundText must be a string.`);
  }
  if (backgroundText?.includes("\n")) throw new ToolInputError(`${at} must be a single line.`);
  if (text === undefined && backgroundText !== undefined && !textRequired) return { backgroundText };
  if (typeof text !== "string" || !text.trim()) throw new ToolInputError(`${at}.text must be non-empty text.`);
  if (text.includes("\n")) throw new ToolInputError(`${at} must be a single line.`);
  return { text, ...(backgroundText !== undefined ? { backgroundText } : {}) };
}

function editedLines(args: ToolArgs): EditedLineArg[] {
  return rowBatch(records(args, "lines"), "lines").map((line, index) => ({
    lineId: requiredString(line, "lineId"),
    ...rowText(line, `lines[${index}]`, false),
  }));
}

function alignmentLines(args: ToolArgs): AlignmentLineArg[] {
  return records(args, "lines").map((line, index) => {
    const part = line.part ?? "main";
    if (part !== "main" && part !== "background") {
      throw new ToolInputError(`lines[${index}].part must be main or background.`);
    }
    return { lineId: requiredString(line, "lineId"), part, slices: stringList(line.slices, `lines[${index}].slices`) };
  });
}

// -- Exports ------------------------------------------------------------------

export type { EditedLineArg, LanguageLineArg, ToolArgs };
export {
  alignmentLines,
  editedLines,
  languageLines,
  numberIn,
  optionalBoolean,
  optionalInteger,
  optionalNumber,
  optionalString,
  optionalStringList,
  records,
  requiredNumber,
  requiredString,
  rowBatch,
  rowText,
  stringList,
  ToolInputError,
  toolArgs,
};
