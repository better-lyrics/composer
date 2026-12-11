import type { TimingGranularity } from "@braccato/insync/project-timing-granularity";
import { generateProjectTtml } from "@braccato/insync/ttml/write";
import { playedRanges } from "@/audio/playback-ranges";
import { withBuildTag } from "@/domain/alignment/build-tag";
import { withExportTiming } from "@/domain/alignment/export-timing";
import { alignmentBreakdown } from "@/domain/alignment/review-state";
import { useProjectStore } from "@/stores/project";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

interface OutgoingSource {
  editedContent: string | null;
  generatedContent: string;
  duration: number;
  exportTiming: TimingGranularity;
  youtubeVideoId: string | undefined;
}

// -- Functions ----------------------------------------------------------------

function outgoingTtml({
  editedContent,
  generatedContent,
  duration,
  exportTiming,
  youtubeVideoId,
}: OutgoingSource): string {
  const { metadata, agents, lines, groups, parts, passthrough, alignedTimings, alignedWith, agentTimings, agentModels } =
    useProjectStore.getState();
  const { counts, untouchedIds, lineStates } = alignmentBreakdown(lines, alignedTimings, playedRanges(), agentTimings);
  const details = { aligners: alignedWith, lineStates, agents: agentModels };
  if (editedContent !== null && editedContent !== generatedContent)
    return withBuildTag(editedContent, { ...counts, handEdited: true }, details);
  const settled = exportTiming === "line" ? lines : withExportTiming(lines, untouchedIds);
  const ttml = generateProjectTtml(
    { metadata, agents, lines: settled, groups, parts, passthrough },
    duration,
    getSplitCharacter(),
    exportTiming,
    youtubeVideoId,
  );
  return withBuildTag(ttml, { ...counts, handEdited: false }, details);
}

// -- Exports ------------------------------------------------------------------

export { outgoingTtml };
