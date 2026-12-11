import { DEFAULT_AGENTS } from "@braccato/insync/agent-colors";
import { isMetadataKey } from "@braccato/insync/project-imported-metadata";
import { normalizeLoadedMetadata } from "@braccato/insync/project-normalize-metadata";
import { restorePlayedRanges } from "@/audio/playback-ranges";
import { readAlignedRuns } from "@/domain/alignment/aligned-runs";
import { readAlignedTimings, readAlignedWith } from "@/domain/alignment/fingerprint";
import { readPlayedRanges } from "@/domain/alignment/played-ranges";
import { savedExportTiming } from "@/domain/project/export-timing";
import { DEFAULT_SYLLABLE_SPLIT_DEFAULTS } from "@/domain/project/syllable-split-defaults";
import { readBeatGrid } from "@/domain/tempo/read-beat-grid";
import { readUnisonLyricId } from "@/domain/unison/lyric-id";
import { linesFromSaved, type SavedProject } from "@/lib/saved-project";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";

// -- Types --------------------------------------------------------------------

type SavedProjectOrigin = "storage" | "file";

// -- Helpers ------------------------------------------------------------------

function malformedFieldsOf(project: SavedProject): string[] {
  const issues: string[] = [];
  if (!project.lines) issues.push("missing lines");
  if (!project.agents || project.agents.length === 0) issues.push("missing or empty agents");
  if (project.granularity === undefined) issues.push("missing granularity");
  return issues;
}

// -- Public API ---------------------------------------------------------------

function applySavedProject(project: SavedProject, origin: SavedProjectOrigin): string[] {
  const state = useProjectStore.getState();
  state.setMetadata(normalizeLoadedMetadata(project.metadata));
  state.restoreLyrics({
    lines: linesFromSaved(project.lines ?? []),
    groups: project.groups ?? [],
    parts: project.parts ?? [],
    passthrough: project.passthrough ?? {},
    agents: project.agents && project.agents.length > 0 ? project.agents : DEFAULT_AGENTS,
  });
  state.setGranularity(project.granularity ?? useSettingsStore.getState().defaultGranularity);
  state.setExportTiming(savedExportTiming(project.exportTiming));
  state.setSyllableSplitDefaults(project.syllableSplitDefaults ?? DEFAULT_SYLLABLE_SPLIT_DEFAULTS);
  state.setDismissedSuggestions(project.dismissedSuggestions ?? []);
  state.setDismissedExplicitSuggestions(project.dismissedExplicitSuggestions ?? []);
  state.setDismissedMetadataMatches(project.dismissedMetadataMatches ?? []);
  // The flags describe stored timings against the stored audio, which a project file does not carry.
  if (origin === "storage") {
    state.setPrimingStripped(project.primingStripped ?? false);
    state.setPrimingCorrected(project.primingCorrected ?? false);
  }
  state.setCustomSnapPoints(project.customSnapPoints ?? []);
  state.setBeatGrid(readBeatGrid(project.beatGrid));
  if (origin === "file" || project.hasUnexportedImport) state.markSongDetailsImported();
  state.restoreImportedMetadataKeys((project.importedMetadataKeys ?? []).filter(isMetadataKey));
  state.setTtmlEditState(project.ttmlEditState ?? null);
  state.restoreUnisonLink(readUnisonLyricId(project.unisonLyricId));
  state.restoreAlignmentReview(
    {
      alignedTimings: readAlignedTimings(project.alignedTimings),
      alignedWith: readAlignedWith(project.alignedWith),
      alignedRuns: readAlignedRuns(project.alignedRuns),
      agentTimings: readAlignedTimings(project.agentTimings),
      agentModels: readAlignedWith(project.agentModels),
      reviewFlags: readAlignedTimings(project.reviewFlags),
    },
    project.alignmentNoticeDismissed === true,
  );
  restorePlayedRanges(readPlayedRanges(project.playedRanges));
  if (origin === "file") state.clearHistory();
  state.markClean();
  return malformedFieldsOf(project);
}

// -- Exports ------------------------------------------------------------------

export { applySavedProject };
