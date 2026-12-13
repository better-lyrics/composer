import { lineTranslations, lineTransliteration } from "@braccato/insync/language-line-languages";
import type { LyricLine } from "@braccato/insync/line";
import { anyTrackBounds, effectiveBounds } from "@braccato/insync/line-bounds";
import { isWordSynced } from "@braccato/insync/line-predicates";
import { timingFingerprint } from "@/domain/alignment/fingerprint";
import { timingSource } from "@/domain/alignment/review-state";
import { lineIssues, lineView } from "@/domain/mcp/line-view";
import {
  optionalBoolean,
  optionalInteger,
  optionalNumber,
  optionalString,
  optionalStringList,
  type ToolArgs,
} from "@/domain/mcp/tool-args";
import { singerView } from "@/lib/mcp/singer-tool";
import { linesById, requireOpenProject } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";
import { getSplitCharacter } from "@/utils/split-character";

// -- Constants ----------------------------------------------------------------

const DEFAULT_LINE_LIMIT = 50;
const MAX_LINE_LIMIT = 200;

// -- Tools --------------------------------------------------------------------

function getProject(args: ToolArgs): unknown {
  const projectId = requireOpenProject(optionalString(args, "projectId"));
  const { metadata, lines, agents } = useProjectStore.getState();
  const splitChar = getSplitCharacter();
  const issueCounts: Record<string, number> = {};
  const translationLines: Record<string, number> = {};
  let linesWithIssues = 0;
  let transliteratedLines = 0;
  for (const line of lines) {
    const issues = lineIssues(line, splitChar);
    if (issues.length > 0) linesWithIssues++;
    for (const issue of issues) issueCounts[issue] = (issueCounts[issue] ?? 0) + 1;
    if (lineTransliteration(line)?.main.text) transliteratedLines++;
    for (const [language, track] of Object.entries(lineTranslations(line) ?? {})) {
      if (track.main.text) translationLines[language] = (translationLines[language] ?? 0) + 1;
    }
  }
  return {
    projectId,
    title: metadata.title,
    artists: metadata.artists,
    album: metadata.album,
    language: metadata.language || null,
    lineCount: lines.length,
    singers: agents.map(singerView),
    splitCharacter: splitChar,
    wordSyncedLines: lines.filter(isWordSynced).length,
    transliteration: {
      language: lines.map(lineTransliteration).find((track) => track)?.language ?? null,
      lines: transliteratedLines,
    },
    translations: translationLines,
    linesWithIssues,
    issueCounts,
  };
}

function overlaps(line: LyricLine, from: number, to: number): boolean {
  const bounds = effectiveBounds(line);
  return bounds !== null && bounds.end >= from && bounds.begin <= to;
}

function getLines(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const { lines, alignedTimings, agentTimings, timingReviews, reviewFlags } = useProjectStore.getState();
  const lineIds = optionalStringList(args, "lineIds");
  if (lineIds) linesById(lines, lineIds);
  const wanted = lineIds ? new Set(lineIds) : null;
  const withIssues = optionalBoolean(args, "withIssues");
  const from = optionalNumber(
    args,
    "from",
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.POSITIVE_INFINITY,
  );
  const to = optionalNumber(args, "to", Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY);
  const inRange = (line: LyricLine) => (args.from === undefined && args.to === undefined) || overlaps(line, from, to);
  const matching = lines
    .flatMap((line, index) => {
      if (!inRange(line)) return [];
      const view = lineView(line, index, getSplitCharacter());
      const source = anyTrackBounds(line) ? timingSource(line, alignedTimings, agentTimings) : null;
      const flag = reviewFlags[line.id];
      return [
        {
          ...view,
          ...(source
            ? { timingSource: source, timingReviewed: timingReviews[line.id] === timingFingerprint(line) }
            : {}),
          ...(flag ? { reviewFlag: flag } : {}),
        },
      ];
    })
    .filter((view) => (!wanted || wanted.has(view.lineId)) && (!withIssues || view.issues.length > 0));
  const offset = optionalInteger(args, "offset", 0, 0, Number.MAX_SAFE_INTEGER);
  const limit = optionalInteger(args, "limit", DEFAULT_LINE_LIMIT, 1, MAX_LINE_LIMIT);
  const page = matching.slice(offset, offset + limit);
  return {
    total: matching.length,
    offset,
    lines: page,
    ...(offset + page.length < matching.length ? { nextOffset: offset + page.length } : {}),
  };
}

// -- Exports ------------------------------------------------------------------

export { getLines, getProject, overlaps };
