import { type ExtractOptions, extractBackgroundVocals } from "@braccato/insync/background-vocal-extraction";
import { detectNonLatinLanguage } from "@braccato/insync/language-script-detection";
import type { LyricLine } from "@braccato/insync/line";
import { withSeededBackground } from "@braccato/insync/line-background";
import { hasAnyTiming } from "@braccato/insync/line-predicates";
import { lineText } from "@braccato/insync/line-text";
import type { ProjectMetadata } from "@braccato/insync/metadata";
import {
  hasUnsupportedTags,
  type ParseIssue,
  type ParseResult,
  skippedLineCount,
  skippedLinesMessage,
  UNSUPPORTED_LRC_TAGS_MESSAGE,
} from "@braccato/insync/parse-result";
import { partsAfterLineChange } from "@braccato/insync/part-membership";
import { pluralize } from "@braccato/insync/pluralize";
import { importableMetadata } from "@braccato/insync/project-imported-metadata";
import { songEndOrUnbounded } from "@braccato/insync/song-end";
import { useMemo } from "react";
import { toast } from "sonner";
import type { LyricsSearchResult } from "@/domain/lyrics-search/result";
import { hasLyricLines } from "@/domain/project/lyrics-presence";
import { noteGuideSignal } from "@/lib/guide-signals";
import type { ProjectFile } from "@/lib/project-file";
import { linesFromSaved } from "@/lib/saved-project";
import { useAudioStore } from "@/stores/audio";
import { type ConfirmOptions, useConfirm, useConfirmStore } from "@/stores/confirm-store";
import { useImportModalStore } from "@/stores/import-modal-store";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { settingsExtractOptions, useExtractOptions } from "@/stores/settings-extract-options";
import { PARSERS, parseLyricsFile } from "@/utils/lyrics-parsers";
import { getSplitCharacter } from "@/utils/split-character";
import { distributeLinesTiming } from "@/views/timeline/utils";

// -- Types --------------------------------------------------------------------

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

interface ImportSourceInfo {
  label: string;
  filename: string;
}

interface ImportContext {
  confirm: ConfirmFn;
  audioDuration: number;
  applyBackgroundExtraction: boolean;
  backgroundExtraction: ExtractOptions;
  sourceLabel: string;
  onResult?: (parsed: ParseResult, source: ImportSourceInfo) => void;
}

type LyricsRead = { status: "readable"; parsed: ParseResult } | { status: "unreadable"; message: string };

interface ImportLyricsInput {
  filename: string;
  content: string;
  searchResult?: LyricsSearchResult;
  parsed?: ParseResult;
}

// -- Copy ---------------------------------------------------------------------

function noLyricsMessage(filename: string, issues: ParseIssue[]): string {
  if (issues.some((issue) => issue.reason === "empty-document")) return `Could not read ${filename}.`;
  if (hasUnsupportedTags(issues)) return `Could not import ${filename}. ${UNSUPPORTED_LRC_TAGS_MESSAGE}`;
  const skipped = skippedLineCount(issues);
  if (skipped === 0) return `No lyrics found in ${filename}.`;
  return `No lyrics could be read from ${filename}. ${skippedLinesMessage(skipped)}`;
}

function partialImportMessage(imported: number, skipped: number): string {
  return `Imported ${pluralize(imported, "line")}. ${skippedLinesMessage(skipped)}`;
}

// -- Helpers ------------------------------------------------------------------

function confirmReplace(confirm: ConfirmFn): Promise<boolean> {
  const existing = useProjectStore.getState().lines.length;
  if (existing === 0) return Promise.resolve(true);
  return confirm({
    title: "Replace existing lyrics?",
    description: `This replaces your ${pluralize(existing, "existing line")}.`,
    confirmLabel: "Replace",
    variant: "destructive",
    settingsKey: "confirmReplaceLyrics",
    recoverable: true,
  });
}

function searchResultMetadata(result: LyricsSearchResult | undefined): Partial<ProjectMetadata> {
  if (!result) return {};
  return {
    ...(result.track ? { title: result.track } : {}),
    ...(result.artist ? { artists: [result.artist] } : {}),
    ...(result.album ? { album: result.album } : {}),
  };
}

function replaceLyrics(
  parsed: ParseResult,
  lines: LyricLine[] = parsed.lines,
  fallbackMetadata: Partial<ProjectMetadata> = {},
): ParseResult {
  const metadata = importableMetadata(parsed.metadata);
  const lineId = (line: LyricLine) => line.id;
  useProjectStore.getState().replaceLyricsWithHistory({
    lines,
    groups: parsed.groups ?? [],
    agents: parsed.agents,
    parts: parsed.parts && partsAfterLineChange(parsed.parts, parsed.lines.map(lineId), lines.map(lineId)),
    passthrough: parsed.passthrough,
    metadata: { ...fallbackMetadata, ...metadata },
  });
  if (parsed.madeInAmllTool) noteGuideSignal("import.amllFile");
  return { ...parsed, metadata };
}

// -- Action -------------------------------------------------------------------

async function importLyrics(input: ImportLyricsInput, ctx: ImportContext): Promise<boolean> {
  const parsed =
    input.parsed ??
    parseLyricsFile(input.filename, input.content, ctx.audioDuration > 0 ? ctx.audioDuration : undefined);
  if (parsed.lines.length === 0) {
    toast.error(noLyricsMessage(input.filename, parsed.issues));
    return false;
  }

  if (!(await confirmReplace(ctx.confirm))) return false;

  const songEnd = songEndOrUnbounded(ctx.audioDuration);
  let workingLines = ctx.applyBackgroundExtraction
    ? extractBackgroundVocals(parsed.lines, ctx.backgroundExtraction, getSplitCharacter(), songEnd)
    : parsed.lines;

  if (!parsed.hasTimingData && ctx.audioDuration > 0) {
    workingLines = distributeLinesTiming(workingLines, ctx.audioDuration).map((value) =>
      withSeededBackground(value, getSplitCharacter(), songEnd),
    );
  }

  const reported = replaceLyrics(parsed, workingLines, searchResultMetadata(input.searchResult));

  const skipped = skippedLineCount(parsed.issues);
  if (skipped > 0) toast.warning(partialImportMessage(workingLines.length, skipped));

  if (input.searchResult) noteGuideSignal("edit.search");
  if (detectNonLatinLanguage(workingLines.map((line) => lineText(line, getSplitCharacter())).join("\n")))
    noteGuideSignal("edit.nonLatinLyrics");
  ctx.onResult?.(reported, { label: input.searchResult?.sourceLabel ?? ctx.sourceLabel, filename: input.filename });
  return true;
}

function readParsedLyrics(parsed: ParseResult, sourceName: string): LyricsRead {
  if (parsed.lines.length === 0) return { status: "unreadable", message: noLyricsMessage(sourceName, parsed.issues) };
  return { status: "readable", parsed };
}

function readTtmlLyrics(content: string, sourceName: string, audioDuration: number): LyricsRead {
  return readParsedLyrics(PARSERS.ttml(content, audioDuration > 0 ? audioDuration : undefined), sourceName);
}

function readLyricsFile(fileName: string, content: string): LyricsRead {
  return readParsedLyrics(parseLyricsFile(fileName, content, undefined), fileName);
}

function replaceWithParsedLyrics(parsed: ParseResult): number {
  replaceLyrics(parsed);
  return skippedLineCount(parsed.issues);
}

function importProjectLyrics(project: ProjectFile, filename: string, ctx: ImportContext): boolean {
  const lines = linesFromSaved(project.lines);
  if (!hasLyricLines(lines)) {
    toast.error(noLyricsMessage(filename, []));
    return false;
  }
  const reported = replaceLyrics({
    lines,
    metadata: project.metadata,
    hasTimingData: lines.some(hasAnyTiming),
    issues: [],
    agents: project.agents,
    groups: project.groups ?? [],
    parts: project.parts,
    passthrough: project.passthrough,
  });
  ctx.onResult?.(reported, { label: ctx.sourceLabel, filename });
  return true;
}

// -- Context ------------------------------------------------------------------

function buildImportContext(
  sourceLabel: string,
  audioDuration: number,
  confirm: ConfirmFn,
  applyBackgroundExtraction: boolean,
  backgroundExtraction: ExtractOptions,
): ImportContext {
  return {
    confirm,
    audioDuration,
    applyBackgroundExtraction,
    backgroundExtraction,
    sourceLabel,
    onResult: (parsed, source) => useImportModalStore.getState().recordImportResult(parsed, source),
  };
}

function currentImportContext(sourceLabel: string, audioDuration: number): ImportContext {
  return buildImportContext(
    sourceLabel,
    audioDuration,
    useConfirmStore.getState().open,
    useSettingsStore.getState().autoExtractBackgroundVocals,
    settingsExtractOptions(),
  );
}

// -- Hook ---------------------------------------------------------------------

function useImportContext(sourceLabel: string): ImportContext {
  const confirm = useConfirm();
  const audioDuration = useAudioStore((s) => s.duration);
  const autoExtractBackgroundVocals = useSettingsStore((s) => s.autoExtractBackgroundVocals);
  const extractOptions = useExtractOptions();

  return useMemo(
    () => buildImportContext(sourceLabel, audioDuration, confirm, autoExtractBackgroundVocals, extractOptions),
    [confirm, audioDuration, autoExtractBackgroundVocals, extractOptions, sourceLabel],
  );
}

// -- Exports ------------------------------------------------------------------

export type { ImportContext, ImportSourceInfo, LyricsRead };
export {
  currentImportContext,
  importLyrics,
  importProjectLyrics,
  readLyricsFile,
  readTtmlLyrics,
  replaceWithParsedLyrics,
  useImportContext,
};
