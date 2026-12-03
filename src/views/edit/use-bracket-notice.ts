import type { BackgroundBracketRefusal } from "@braccato/insync/background-vocal-refusals";
import { removeSectionTagLines } from "@braccato/insync/commands/edit-text";
import { isSectionTagLine } from "@braccato/insync/lyrics-file-genius-text";
import { pluralize, pluralWord } from "@braccato/insync/pluralize";
import { IconAlertTriangle, IconTrash } from "@tabler/icons-react";
import { useMemo } from "react";
import { useProjectStore } from "@/stores/project";
import type { NoticeAction, NoticeKind } from "@/ui/notices/notice-model";
import { linesKeepingBracketsAsText } from "@/views/edit/brackets-status";
import type { ParsedLine } from "@/views/edit/parse-lyrics";

// -- Constants ----------------------------------------------------------------

const BACKGROUND_REFUSAL_DETAIL: Record<BackgroundBracketRefusal, string> = {
  own: "This line already has background vocals. Type inside their brackets to add to them.",
  linked: "A linked copy of this line already has background vocals. Type inside their brackets to add to them.",
  glued: "Put a space before the bracket to make it a background vocal.",
};

// -- Helpers ------------------------------------------------------------------

function isRemovableSectionTag(line: ParsedLine): boolean {
  return line.lineId !== "" && line.groupId === undefined && isSectionTagLine(line.text);
}

function removeAction(label: string, lineIds: readonly string[]): NoticeAction {
  return {
    label,
    icon: IconTrash,
    run: () => useProjectStore.getState().commit(removeSectionTagLines(new Set(lineIds))),
  };
}

// -- Hook ---------------------------------------------------------------------

function useBracketNotice(parsed: readonly ParsedLine[]): NoticeKind | null {
  return useMemo(() => {
    const bracketLines = parsed.filter((line) => line.hasBrackets);
    if (bracketLines.length === 0) return null;
    const removableIds = bracketLines.filter(isRemovableSectionTag).map((line) => line.lineId);
    return {
      id: "brackets",
      icon: IconAlertTriangle,
      tone: "warn",
      summary: `${pluralize(bracketLines.length, "line")} ${pluralWord(bracketLines.length, "contains", "contain")} [brackets]`,
      rows: bracketLines.map((line) => {
        const removable = isRemovableSectionTag(line);
        return {
          key: line.lineId,
          fingerprints: [],
          title: `Line ${line.lineNumber} · ${line.text.trim()}`,
          detail: removable
            ? "Section tags are not sung. Remove them before syncing."
            : "Brackets are kept as text. Remove them, or keep them on purpose.",
          accept: removable ? removeAction("Remove", [line.lineId]) : undefined,
          dismissedLabel: `Line ${line.lineNumber}`,
        };
      }),
      acceptAll: removableIds.length > 0 ? removeAction("Remove section tags", removableIds) : undefined,
      dismissedFingerprints: [],
      modalTitle: "Lines with brackets",
    };
  }, [parsed]);
}

// Brackets typed beside a background timed by hand, or held by a timed word, stay as text.
function useBackgroundBracketNotice(parsed: readonly ParsedLine[]): NoticeKind | null {
  return useMemo(() => {
    const keptLines = linesKeepingBracketsAsText(parsed);
    if (keptLines.length === 0) return null;
    return {
      id: "background-brackets",
      icon: IconAlertTriangle,
      tone: "warn",
      summary: `${pluralize(keptLines.length, "line")} ${pluralWord(keptLines.length, "keeps", "keep")} (brackets) as text`,
      rows: keptLines.map((line) => ({
        key: line.lineId,
        fingerprints: [],
        title: `Line ${line.lineNumber} · ${line.text.trim()}`,
        detail: BACKGROUND_REFUSAL_DETAIL[line.backgroundBracketRefusal ?? "own"],
        dismissedLabel: `Line ${line.lineNumber}`,
      })),
      dismissedFingerprints: [],
      modalTitle: "Brackets beside background vocals",
    };
  }, [parsed]);
}

// -- Exports ------------------------------------------------------------------

export { useBackgroundBracketNotice, useBracketNotice };
