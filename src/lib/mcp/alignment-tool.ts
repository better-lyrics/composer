import { setLanguageLines } from "@braccato/insync/commands/languages";
import { trackPieces } from "@braccato/insync/language-pieces";
import { alignLineToSlices } from "@braccato/insync/language-slice-alignment";
import type { LineUpdate } from "@braccato/insync/line";
import { roleWords } from "@braccato/insync/line-track";
import { lineIssues } from "@/domain/mcp/line-view";
import { alignmentLines, optionalBoolean, optionalString, type ToolArgs } from "@/domain/mcp/tool-args";
import { mappedSyllables } from "@/lib/mcp/language-tools";
import { linesById, requireEditableLines, requireOpenProject } from "@/lib/mcp/tool-project";
import { useProjectStore } from "@/stores/project";
import { getSplitCharacter } from "@/utils/split-character";

// -- Tool ---------------------------------------------------------------------

function alignTransliteration(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const lines = requireEditableLines();
  const input = alignmentLines(args);
  const dryRun = optionalBoolean(args, "dryRun");
  const splitChar = getSplitCharacter();
  const working = linesById(
    lines,
    input.map((line) => line.lineId),
  );
  const updates = new Map<string, LineUpdate>();
  const results = input.map(({ lineId, part, slices }) => {
    const line = working.get(lineId);
    if (!line) return { lineId, part, error: "Unknown line." };
    const aligned = alignLineToSlices(line, part, slices, splitChar);
    if ("error" in aligned) return { lineId, part, error: aligned.error };
    const next = { ...line, ...aligned.updates };
    working.set(lineId, next);
    updates.set(lineId, { id: lineId, updates: aligned.updates });
    const side = part === "main" ? "main" : "bg";
    return {
      lineId,
      part,
      syllables: mappedSyllables(roleWords(next, side), trackPieces(next, side)),
      remainingIssues: lineIssues(next, splitChar),
    };
  });
  const saved = results.filter((result) => !("error" in result)).length;
  // Same write as the Align dialog's Save: a language-only edit that never reaches the shared timing copy, as one step.
  if (!dryRun && updates.size > 0) useProjectStore.getState().commit(setLanguageLines([...updates.values()]));
  return { dryRun, saved: dryRun ? 0 : saved, failed: results.length - saved, lines: results };
}

// -- Exports ------------------------------------------------------------------

export { alignTransliteration };
