import type { LyricCommand } from "@braccato/insync/commands/command";
import { lineEditCommand } from "@braccato/insync/commands/line-edits";
import { refused } from "@braccato/insync/commands/outcome";
import type { LyricLine } from "@braccato/insync/line";
import { mainWordsEdit, manualBackgroundWordEdit } from "@braccato/insync/line-lane-word-edits";
import { roleWords, type WordTrack } from "@braccato/insync/line-track";
import type { PlannedSyllable } from "@/domain/mcp/syllable-edits";

// -- Types --------------------------------------------------------------------

interface TrackRetime {
  lineId: string;
  track: WordTrack;
  words: readonly PlannedSyllable[];
}

// -- Functions ----------------------------------------------------------------

/**
 * Every planned syllable of a call as one command, so a batch costs one commit. It writes tracks the way the
 * Timeline's drag does (retimeWord), and linked copies with shared timing follow as they do for a drag.
 */
function retimeTracks(retimes: readonly TrackRetime[]): LyricCommand {
  const lineIds = [...new Set(retimes.map((retime) => retime.lineId))];
  return lineEditCommand({ command: "agent retime syllables", args: lineIds }, (root, ctx) => {
    const updates = new Map<string, Partial<LyricLine>>();
    const byId = new Map(root.lines.map((line) => [line.id, line]));
    for (const { lineId, track, words } of retimes) {
      const line = byId.get(lineId);
      if (!line) return refused({ reason: "line-gone", lineId });
      const pending = updates.get(lineId) ?? {};
      const current = { ...line, ...pending };
      const timed = [...(roleWords(current, track === "word" ? "main" : "bg") ?? [])];
      for (const { index, begin, end } of words) timed[index] = { ...timed[index], begin, end };
      updates.set(
        lineId,
        track === "word"
          ? mainWordsEdit(current, timed, pending)
          : manualBackgroundWordEdit(current, timed, ctx.splitChar, pending),
      );
    }
    return [...updates].map(([id, lineUpdates]) => ({ id, updates: lineUpdates }));
  });
}

// -- Exports ------------------------------------------------------------------

export { retimeTracks };
