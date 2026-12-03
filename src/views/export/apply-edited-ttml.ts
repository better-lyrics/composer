import type { LyricLine } from "@braccato/insync/line";
import { mergedEditedKept } from "@braccato/insync/line-edited-ttml-kept";
import { holdsEveryLine, mergedLineIdsByKey, mergeEditedTtmlLines } from "@braccato/insync/line-edited-ttml-lines";
import { isProjectFullySynced } from "@braccato/insync/line-sync-progress";
import { type ParseResult, skippedLineCount } from "@braccato/insync/parse-result";
import {
  changedParts,
  type EditedLyrics,
  editedLyricsWrite,
  type ProjectPart,
} from "@braccato/insync/project-edited-lyrics";
import { canonicalLineKeys, lineKeyIds, renumberLineKeys } from "@braccato/insync/ttml/line-keys";
import { generateProjectTtml } from "@braccato/insync/ttml/write";
import { useProjectStore } from "@/stores/project";
import type { ProjectStore } from "@/stores/project/types";
import { getSplitCharacter } from "@/utils/split-character";
import { crossedProjectChange } from "@/views/export/ttml-edit-state";
import { readTtmlLyrics } from "@/views/lyrics-import-modal/import-lyrics";

// -- Types --------------------------------------------------------------------

type EditedTtmlApply =
  | { status: "applied"; skipped: number; keptInExport: boolean }
  | { status: "export-only"; reason: "not-synced"; message?: string }
  | { status: "export-only"; reason: "not-held"; part: ProjectPart }
  | { status: "export-only"; reason: "lyrics-changed" }
  | { status: "unreadable"; message: string };

// -- Constants ----------------------------------------------------------------

const EDITED_TTML = "the edited TTML";
const OWN_EXPORT = "the exported TTML";

// -- Helpers ------------------------------------------------------------------

function editedLyricsFrom(stored: readonly LyricLine[], parsed: ParseResult): EditedLyrics {
  const lines = mergeEditedTtmlLines(stored, parsed, getSplitCharacter());
  return {
    lines,
    groups: parsed.groups ?? [],
    agents: parsed.agents,
    metadata: parsed.metadata,
    kept: mergedEditedKept(stored, parsed, lines, getSplitCharacter()),
  };
}

function partNotHeld(project: ProjectStore, audioDuration: number, youtubeVideoId?: string): ProjectPart | undefined {
  const ownExport = generateProjectTtml(project, audioDuration, getSplitCharacter(), undefined, youtubeVideoId);
  const own = readTtmlLyrics(ownExport, OWN_EXPORT, audioDuration);
  if (own.status === "unreadable" || !holdsEveryLine(project.lines, own.parsed.lines, getSplitCharacter()))
    return "lines";
  const roundTrip = editedLyricsFrom(project.lines, own.parsed);
  return changedParts(project, editedLyricsWrite(project, roundTrip))[0];
}

// -- Apply --------------------------------------------------------------------

function applyEditedTtml(content: string, audioDuration: number, youtubeVideoId?: string): EditedTtmlApply {
  const project = useProjectStore.getState();
  const read = readTtmlLyrics(content, EDITED_TTML, audioDuration);
  if (!isProjectFullySynced(project.lines, getSplitCharacter())) {
    return read.status === "unreadable"
      ? { status: "export-only", reason: "not-synced", message: read.message }
      : { status: "export-only", reason: "not-synced" };
  }
  if (read.status === "unreadable") return read;
  const edit = project.ttmlEditState;
  if (
    edit &&
    crossedProjectChange(
      edit,
      generateProjectTtml(project, audioDuration, getSplitCharacter(), undefined, youtubeVideoId),
    )
  ) {
    return { status: "export-only", reason: "lyrics-changed" };
  }
  const notHeld = partNotHeld(project, audioDuration, youtubeVideoId);
  if (notHeld) return { status: "export-only", reason: "not-held", part: notHeld };
  project.applyEditedLyricsWithHistory(editedLyricsFrom(project.lines, read.parsed));
  const applied = useProjectStore.getState();
  const regenerated = generateProjectTtml(applied, audioDuration, getSplitCharacter(), undefined, youtubeVideoId);
  const keptInExport = canonicalLineKeys(regenerated) !== canonicalLineKeys(content);
  const keptContent = renumberLineKeys(
    content,
    mergedLineIdsByKey(project.lines, read.parsed, getSplitCharacter()),
    lineKeyIds(applied.lines, getSplitCharacter()),
  );
  applied.setTtmlEditState(keptInExport ? { source: regenerated, content: keptContent } : null);
  return { status: "applied", skipped: skippedLineCount(read.parsed.issues), keptInExport };
}

// -- Exports ------------------------------------------------------------------

export { applyEditedTtml };
