import type { LyricCommand } from "@braccato/insync/commands/command";
import { placeLineAt } from "@braccato/insync/commands/line-timing";
import { shiftSyncLine } from "@braccato/insync/commands/sync";
import { retimeWord } from "@braccato/insync/commands/word-timing";
import type { LyricLine } from "@braccato/insync/line";
import { isWordSynced } from "@braccato/insync/line-predicates";
import { roleWords, type WordTrack } from "@braccato/insync/line-track";
import { songEndOrUnbounded } from "@braccato/insync/song-end";
import { lineView } from "@/domain/mcp/line-view";
import { planSyllableEdits, type SyllableEdit } from "@/domain/mcp/syllable-edits";
import {
  numberIn,
  optionalString,
  records,
  requiredString,
  type ToolArgs,
  ToolInputError,
} from "@/domain/mcp/tool-args";
import { commitAsAgent, requireTimingVersions } from "@/lib/mcp/agent-commit";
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

function lineTimingArgs(args: ToolArgs): LineTimingArg[] {
  return records(args, "lines").map((line, index) => {
    const at = `lines[${index}]`;
    const begin = seconds(line.begin, `${at}.begin`);
    if (begin === undefined) throw new ToolInputError(`${at}.begin is required.`);
    const end = seconds(line.end, `${at}.end`);
    if (end !== undefined && end < begin) throw new ToolInputError(`${at}.end comes before its begin.`);
    return { lineId: requiredString(line, "lineId"), begin, end, clearWordTiming: line.clearWordTiming === true };
  });
}

function lineTimingCommand(line: LyricLine, arg: LineTimingArg): LyricCommand {
  if (isWordSynced(line) && !arg.clearWordTiming) {
    if (arg.end !== undefined) {
      throw new ToolInputError(
        `${line.id} has word timing, so it moves whole and keeps its length: leave out end, or pass clearWordTiming to place it as a line again.`,
      );
    }
    return shiftSyncLine(line.id, { to: arg.begin }, useAudioStore.getState().duration);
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
    if (shiftMs === undefined && begin === undefined && end === undefined) {
      throw new ToolInputError(`${at} needs begin, end or shiftMs.`);
    }
    return {
      lineId: requiredString(edit, "lineId"),
      track: part === "main" ? "word" : "bg",
      syllableId: requiredString(edit, "syllableId"),
      ...(begin !== undefined ? { begin } : {}),
      ...(end !== undefined ? { end } : {}),
      ...(shiftMs !== undefined ? { shift: shiftMs / 1000, edge } : {}),
    };
  });
}

// -- Tools --------------------------------------------------------------------

/** Line mode, for an agent: places lines, or moves a word-timed line whole. */
function setLineTiming(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const lines = requireEditableLines();
  const input = lineTimingArgs(args);
  const byId = linesById(
    lines,
    input.map((line) => line.lineId),
  );
  requireTimingVersions(expectedVersions(records(args, "lines")));
  const commands = input.map((arg) => lineTimingCommand(byId.get(arg.lineId)!, arg));
  const changed = commitAsAgent(commands);
  return { changedLineIds: changed, lines: changedLinesView(input.map((line) => line.lineId)) };
}

/** The Timeline's drag and nudge, for an agent: sets syllable edges, checked per track before anything is saved. */
function setWordTiming(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const lines = requireEditableLines();
  const edits = syllableEditArgs(args);
  const byId = linesById(
    lines,
    edits.map((edit) => edit.lineId),
  );
  requireTimingVersions(expectedVersions(records(args, "edits")));
  const limits = { minDuration: useSettingsStore.getState().minWordDuration, songEnd: songEnd() };
  const commands: LyricCommand[] = [];
  const tracks = new Map<string, typeof edits>();
  for (const edit of edits) {
    const key = `${edit.lineId}:${edit.track}`;
    tracks.set(key, [...(tracks.get(key) ?? []), edit]);
  }
  for (const trackEdits of tracks.values()) {
    const { lineId, track } = trackEdits[0];
    const line = byId.get(lineId)!;
    const words = roleWords(line, track === "word" ? "main" : "bg");
    if (!words?.length || (track === "word" && !isWordSynced(line))) {
      throw new ToolInputError(`${lineId} has no word timing on that part. Use set_line_timing, then auto_align.`);
    }
    const plan = planSyllableEdits(words, trackEdits, limits);
    if (!plan.ok) throw new ToolInputError(`${lineId}: ${plan.error}`);
    for (const word of plan.words) {
      const address = { lineId, type: track, syllableId: words[word.index].id };
      commands.push(retimeWord({ address, updates: { begin: word.begin, end: word.end } }));
    }
  }
  const changed = commitAsAgent(commands);
  return { changedLineIds: changed, lines: changedLinesView([...new Set(edits.map((edit) => edit.lineId))]) };
}

// -- Exports ------------------------------------------------------------------

export { setLineTiming, setWordTiming };
