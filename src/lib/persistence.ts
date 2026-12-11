import type { Agent } from "@braccato/insync/agent";
import type { LinkGroup } from "@braccato/insync/group";
import type { LyricLine } from "@braccato/insync/line";
import type { ProjectMetadata } from "@braccato/insync/metadata";
import type { Part } from "@braccato/insync/part";
import type { DocPassthrough } from "@braccato/insync/passthrough";
import type { MetadataKey } from "@braccato/insync/project-imported-metadata";
import type { TimingGranularity } from "@braccato/insync/project-timing-granularity";
import type { Stem } from "@/audio/separation/types";
import type { AlignedRuns } from "@/domain/alignment/aligned-runs";
import type { AlignedTimings } from "@/domain/alignment/fingerprint";
import type { PlayedRange } from "@/domain/alignment/played-ranges";
import type { SavedAudioSource } from "@/domain/project/audio-source";
import type { SyllableSplitDefaults } from "@/domain/project/syllable-split-defaults";
import type { SnapPoint } from "@/domain/snap-point/model";
import type { BeatGrid } from "@/domain/tempo/beat-grid";
import { ensureOpenProjectId, findOpenProjectId } from "@/lib/open-project-session";
import { deleteProjectAudio, saveProjectAudio } from "@/lib/project-audio";
import type { IndexViewFields } from "@/lib/project-index-write";
import { saveProjectRecord } from "@/lib/project-repository";
import { SAVED_PROJECT_VERSION, type SavedProject, savedKeptRoot, savedLines } from "@/lib/saved-project";
import type { GranularityMode } from "@/stores/project";
import type { TtmlEditState } from "@/stores/project/types";

// -- Types --------------------------------------------------------------------

interface ProjectSaveInput {
  metadata: ProjectMetadata;
  agents: Agent[];
  lines: LyricLine[];
  groups: LinkGroup[];
  parts?: readonly Part[];
  passthrough?: DocPassthrough;
  granularity: GranularityMode;
  exportTiming: TimingGranularity;
  syllableSplitDefaults: SyllableSplitDefaults;
  audioSource: SavedAudioSource | undefined;
  dismissedSuggestions: string[];
  dismissedExplicitSuggestions: string[];
  dismissedMetadataMatches: string[];
  currentStem: Stem;
  primingStripped: boolean;
  primingCorrected: boolean;
  customSnapPoints: SnapPoint[];
  beatGrid: BeatGrid | null;
  hasUnexportedImport: boolean;
  importedMetadataKeys: MetadataKey[];
  ttmlEditState: TtmlEditState;
  alignedTimings: AlignedTimings;
  alignedWith: string[];
  alignedRuns: AlignedRuns;
  agentTimings: AlignedTimings;
  agentModels: string[];
  reviewFlags: Record<string, string>;
  alignmentNoticeDismissed: boolean;
  unisonLyricId: string | null;
  playedRanges: PlayedRange[];
}

// -- Records ------------------------------------------------------------------

function buildSavedProject(input: ProjectSaveInput): SavedProject {
  const { unisonLyricId, parts, passthrough, ...fields } = input;
  const audioFileName = input.audioSource?.kind === "file" ? input.audioSource.name : undefined;
  return {
    version: SAVED_PROJECT_VERSION,
    savedAt: Date.now(),
    ...fields,
    lines: savedLines(input.lines),
    audioFileName,
    ...savedKeptRoot({ parts, passthrough }),
    ...(unisonLyricId ? { unisonLyricId } : {}),
  };
}

async function saveProjectTo(target: Promise<string>, input: ProjectSaveInput, view?: IndexViewFields): Promise<void> {
  const project = buildSavedProject(input);
  await saveProjectRecord(await target, project, { view, lines: input.lines });
}

// -- Public API ---------------------------------------------------------------

function saveCurrentProject(input: ProjectSaveInput, view?: IndexViewFields): Promise<void> {
  return saveProjectTo(ensureOpenProjectId(), input, view);
}

// -- Audio File Persistence ---------------------------------------------------

async function saveAudioFile(file: File): Promise<void> {
  await saveProjectAudio(await ensureOpenProjectId(), file);
}

async function clearAudioFile(): Promise<void> {
  const id = await findOpenProjectId();
  if (id) await deleteProjectAudio(id);
}

// -- Exports ------------------------------------------------------------------

export type { ProjectSaveInput };
export { buildSavedProject, clearAudioFile, saveAudioFile, saveCurrentProject, saveProjectTo };
