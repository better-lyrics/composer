import type { Agent } from "@braccato/insync/agent";
import { DEFAULT_AGENTS } from "@braccato/insync/agent-colors";
import { hasAnyTiming } from "@braccato/insync/line-predicates";
import type { ProjectMetadata } from "@braccato/insync/metadata";
import { hasUnsupportedTags, skippedLineCount, UNSUPPORTED_LRC_TAGS_MESSAGE } from "@braccato/insync/parse-result";
import { normalizeLoadedMetadata } from "@braccato/insync/project-normalize-metadata";
import { timingGranularityOf } from "@braccato/insync/project-timing-granularity";
import { SAVED_PROJECT_VERSION, savedKeptRoot, savedLinesForLink } from "@/lib/saved-project";
import type { ConvertArgs } from "@/pages/converters/converter-view";
import { parseLyricsFile } from "@/utils/lyrics-parsers";
import type { LyricsFileType } from "@/utils/lyrics-parsers/detect";

// -- Types --------------------------------------------------------------------

interface ParserConversion {
  extension: Exclude<LyricsFileType, "unknown">;
  granularity: "auto" | "line";
  emptyMessage: string;
  failureMessage: string;
  logLabel: string;
}

type ConversionResult = { output: string; projectPayload: string; skippedLines: number } | { error: string };

// -- Conversion ---------------------------------------------------------------

function convertViaParser(conversion: ParserConversion, { input, filename, format }: ConvertArgs): ConversionResult {
  try {
    const suffix = `.${conversion.extension}`;
    const result = parseLyricsFile(filename.endsWith(suffix) ? filename : `input${suffix}`, input);
    if (hasUnsupportedTags(result.issues)) return { error: UNSUPPORTED_LRC_TAGS_MESSAGE };
    if (!result.lines.some(hasAnyTiming)) return { error: conversion.emptyMessage };

    // The converter page never reaches the project store, so this is the only
    // place the parsed songwriters, ISRC and extra fields can survive.
    const metadata: ProjectMetadata = { ...normalizeLoadedMetadata(result.metadata), duration: 0 };
    const agents: Agent[] = result.agents ?? DEFAULT_AGENTS;
    const granularity = conversion.granularity === "line" ? "line" : timingGranularityOf(result.lines);

    return {
      output: format.write({ metadata, agents, lines: result.lines }),
      projectPayload: JSON.stringify({
        version: SAVED_PROJECT_VERSION,
        metadata,
        agents,
        lines: savedLinesForLink(result.lines),
        ...savedKeptRoot(result),
        granularity,
      }),
      skippedLines: skippedLineCount(result.issues),
    };
  } catch (conversionError) {
    console.error(`[Composer] ${conversion.logLabel} conversion failed`, conversionError);
    return { error: conversion.failureMessage };
  }
}

// -- Exports ------------------------------------------------------------------

export type { ConversionResult, ParserConversion };
export { convertViaParser };
