import type { LyricCommand } from "@braccato/insync/commands/command";
import { convertToWordTiming, placeLineAt } from "@braccato/insync/commands/line-timing";
import { refused } from "@braccato/insync/commands/outcome";
import { shiftSyncLine } from "@braccato/insync/commands/sync";
import type { LyricLine } from "@braccato/insync/line";
import { mainBounds } from "@braccato/insync/line-bounds";
import { isWordSynced } from "@braccato/insync/line-predicates";
import { convertMainToWord } from "@braccato/insync/line-span-to-words";
import { mainTrack, roleWords, timedSyllables, type WordTrack } from "@braccato/insync/line-track";
import { withMainTrack, withRoleWords, withTrackSpan } from "@braccato/insync/line-track-writes";
import { songEndOrUnbounded } from "@braccato/insync/song-end";
import { lineView } from "@/domain/mcp/line-view";
import { planSyllableEdits, type SyllableEdit } from "@/domain/mcp/syllable-edits";
import {
  numberIn,
  optionalString,
  records,
  requiredString,
  rowBatch,
  type ToolArgs,
  ToolInputError,
} from "@/domain/mcp/tool-args";
import { commitAsAgent, requireTimingVersions } from "@/lib/mcp/agent-commit";
import { requireAgentIdentity } from "@/lib/mcp/agent-identity";
import { retimeTracks } from "@/lib/mcp/retime-command";
import { linesById, requireEditableLines, requireOpenProject } from "@/lib/mcp/tool-project";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

interface LineTimingArg {
  lineId: string;
  begin: number;
  end?: number;
  clearWordTiming: boolean;
  /** One span per syllable slot, to give the line word timing directly. */
  syllables?: Array<{ begin: number; end: number }>;
}

// -- Helpers ------------------------------------------------------------------

function songEnd(): number {
  return songEndOrUnbounded(useAudioStore.getState().duration);
}

function seconds(value: unknown, key: string): number | undefined {
  return value === undefined ? undefined : numberIn(value, key, 0, songEnd());
}

function expectedVersions(items: readonly ToolArgs[]): Map<string, string> {
  return new Map(
    items.flatMap((item) =>
      typeof item.timingVersion === "string" ? [[String(item.lineId), item.timingVersion]] : [],
    ),
  );
}

function changedLinesView(lineIds: readonly string[]): unknown[] {
  const wanted = new Set(lineIds);
  return useProjectStore
    .getState()
    .lines.flatMap((line, index) => (wanted.has(line.id) ? [lineView(line, index, getSplitCharacter())] : []));
}

function syllableSpans(value: unknown, at: string): LineTimingArg["syllables"] {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0) throw new ToolInputError(`${at} must be a non-empty list.`);
  return value.map((span: unknown, index) => {
    const item = span as ToolArgs | null;
    const begin = seconds(item?.begin, `${at}[${index}].begin`);
    const end = seconds(item?.end, `${at}[${index}].end`);
    if (begin === undefined || end === undefined) throw new ToolInputError(`${at}[${index}] needs begin and end.`);
    return { begin, end };
  });
}

function lineTimingArgs(args: ToolArgs): LineTimingArg[] {
  return rowBatch(records(args, "lines"), "lines").map((line, index) => {
    const at = `lines[${index}]`;
    const syllables = syllableSpans(line.syllables, `${at}.syllables`);
    const begin = seconds(line.begin, `${at}.begin`) ?? syllables?.[0].begin;
    if (begin === undefined) throw new ToolInputError(`${at}.begin is required.`);
    const end = seconds(line.end, `${at}.end`);
    if (end !== undefined && end < begin) throw new ToolInputError(`${at}.end comes before its begin.`);
    const clearWordTiming = line.clearWordTiming === true;
    return { lineId: requiredString(line, "lineId"), begin, end, clearWordTiming, ...(syllables ? { syllables } : {}) };
  });
}

// Splits the line into its syllable slots, as the Timeline's Split into words does, then times each slot as given.
function wordTimingCommand(line: LyricLine, spans: NonNullable<LineTimingArg["syllables"]>): LyricCommand {
  const placed = withMainTrack(line, withTrackSpan(mainTrack(line), spans[0].begin, spans[spans.length - 1].end));
  const converted = convertMainToWord(placed);
  const words = timedSyllables(mainTrack(converted));
  if (words.length !== spans.length) {
    throw new ToolInputError(
      `${line.id} has ${words.length} syllable slots (${words.map((word) => word.text).join(" | ")}), but ${spans.length} spans were given.`,
    );
  }
  const limits = { minDuration: useSettingsStore.getState().minWordDuration, songEnd: songEnd() };
  const edits = words.map((word, index) => ({ syllableId: word.id, ...spans[index] }));
  const plan = planSyllableEdits(words, edits, limits);
  if (!plan.ok) throw new ToolInputError(`${line.id}: ${plan.error}`);
  const timed = words.map((word, index) => ({ ...word, begin: plan.words[index].begin, end: plan.words[index].end }));
  return convertToWordTiming([{ id: line.id, updates: { tracks: withRoleWords(converted, "main", timed).tracks } }]);
}

function lineTimingCommand(line: LyricLine, arg: LineTimingArg): LyricCommand {
  if (arg.syllables) {
    if (isWordSynced(line) && !arg.clearWordTiming) {
      throw new ToolInputError(`${line.id} already has word timing: move its syllables with set_word_timing.`);
    }
    return wordTimingCommand(line, arg.syllables);
  }
  if (isWordSynced(line) && !arg.clearWordTiming) {
    if (arg.end !== undefined) {
      throw new ToolInputError(
        `${line.id} has word timing, so it moves whole and keeps its length: leave out end, or pass clearWordTiming to place it as a line again.`,
      );
    }
    // Earlier edits in this batch can move a linked copy's main vocal independently of its backing vocal.
    return {
      note: { command: "shift sync line", args: [line.id] },
      copiesSharedTiming: true,
      run(root, ctx) {
        const current = root.lines.find((row) => row.id === line.id);
        if (!current) return refused({ reason: "line-gone", lineId: line.id });
        const by = arg.begin - mainBounds(current)!.begin;
        return shiftSyncLine(line.id, { by }, ctx.songEnd).run(root, ctx);
      },
    };
  }
  // A Line mode tap opens a line with end equal to begin; Auto-align then reads it as running to the next line.
  return placeLineAt(line.id, arg.begin, arg.end ?? arg.begin);
}

function syllableEditArgs(args: ToolArgs): Array<SyllableEdit & { lineId: string; track: WordTrack }> {
  return records(args, "edits").map((edit, index) => {
    const at = `edits[${index}]`;
    const part = edit.part ?? "main";
    if (part !== "main" && part !== "background") throw new ToolInputError(`${at}.part must be main or background.`);
    const edge = edit.edge ?? "both";
    if (edge !== "begin" && edge !== "end" && edge !== "both") {
      throw new ToolInputError(`${at}.edge must be begin, end or both.`);
    }
    const shiftMs = edit.shiftMs === undefined ? undefined : numberIn(edit.shiftMs, `${at}.shiftMs`, -10_000, 10_000);
    const begin = seconds(edit.begin, `${at}.begin`);
    const end = seconds(edit.end, `${at}.end`);
    const boundaryTo = seconds(edit.boundaryTo, `${at}.boundaryTo`);
    if (boundaryTo !== undefined && edge === "both") {
      throw new ToolInputError(`${at}.boundaryTo needs edge begin or end.`);
    }
    if (shiftMs === undefined && begin === undefined && end === undefined && boundaryTo === undefined) {
      throw new ToolInputError(`${at} needs begin, end, shiftMs or boundaryTo.`);
    }
    return {
      lineId: requiredString(edit, "lineId"),
      track: part === "main" ? "word" : "bg",
      syllableId: requiredString(edit, "syllableId"),
      ...(begin !== undefined ? { begin } : {}),
      ...(end !== undefined ? { end } : {}),
      ...(shiftMs !== undefined ? { shift: shiftMs / 1000, edge } : {}),
      ...(boundaryTo !== undefined && edge !== "both" ? { boundary: { edge, to: boundaryTo } } : {}),
    };
  });
}

// -- Tools --------------------------------------------------------------------

/** Line mode, for an agent: places lines, or moves a word-timed line whole. */
function setLineTiming(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const agent = requireAgentIdentity(args);
  const lines = requireEditableLines();
  const input = lineTimingArgs(args);
  const byId = linesById(
    lines,
    input.map((line) => line.lineId),
  );
  requireTimingVersions(expectedVersions(records(args, "lines")));
  const commands = input.map((arg) => lineTimingCommand(byId.get(arg.lineId)!, arg));
  const changed = commitAsAgent(commands, agent);
  return { changedLineIds: changed, lines: changedLinesView(input.map((line) => line.lineId)) };
}

/** The Timeline's drag and nudge, for an agent: sets syllable edges, checked per track before anything is saved. */
function setWordTiming(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const agent = requireAgentIdentity(args);
  const lines = requireEditableLines();
  const edits = syllableEditArgs(args);
  const byId = linesById(
    lines,
    edits.map((edit) => edit.lineId),
  );
  requireTimingVersions(expectedVersions(records(args, "edits")));
  const limits = { minDuration: useSettingsStore.getState().minWordDuration, songEnd: songEnd() };
  const retimes: Parameters<typeof retimeTracks>[0][number][] = [];
  const tracks = new Map<string, typeof edits>();
  for (const edit of edits) {
    const key = `${edit.lineId}:${edit.track}`;
    const track = tracks.get(key);
    if (track) track.push(edit);
    else tracks.set(key, [edit]);
  }
  for (const trackEdits of tracks.values()) {
    const { lineId, track } = trackEdits[0];
    const line = byId.get(lineId)!;
    const words = roleWords(line, track === "word" ? "main" : "bg");
    if (!words?.length || (track === "word" && !isWordSynced(line))) {
      throw new ToolInputError(
        `${lineId} has no word timing on that part. Use auto_align, or set_line_timing with syllables to time its slots yourself.`,
      );
    }
    const plan = planSyllableEdits(words, trackEdits, limits);
    if (!plan.ok) throw new ToolInputError(`${lineId}: ${plan.error}`);
    retimes.push({ lineId, track, words: plan.words });
  }
  const changed = commitAsAgent([retimeTracks(retimes)], agent);
  return { changedLineIds: changed, lines: changedLinesView([...new Set(edits.map((edit) => edit.lineId))]) };
}

// -- Exports ------------------------------------------------------------------

export { setLineTiming, setWordTiming };
