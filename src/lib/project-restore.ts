import { isLanguageTextVariant, type LanguageTextVariant } from "@braccato/insync/language-display";
import { hasTransliteration } from "@braccato/insync/language-has-transliteration";
import { isResumePosition, type ResumePosition } from "@/domain/project/resume-position";
import { isProjectTab, type ProjectTab } from "@/domain/project/tab";
import { applySavedProject } from "@/lib/apply-saved-project";
import { migratePrimingTimings, repairProjectStems } from "@/lib/priming-migration";
import { loadProjectAudio } from "@/lib/project-audio";
import { loadProjectIndexEntry, saveProjectRecord } from "@/lib/project-repository";
import { loadProjectRecord } from "@/lib/project-storage";
import { isFromNewerComposer, NewerProjectError, type SavedProject, upgradeSavedProject } from "@/lib/saved-project";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { useSettingsStore } from "@/stores/settings";
import { useTimelineStore } from "@/views/timeline/timeline-store";

// -- Types --------------------------------------------------------------------

interface RestorePayload {
  project: SavedProject | undefined;
  audio: File | undefined;
  lastTab: ProjectTab | undefined;
  resumePosition: ResumePosition | undefined;
  textVariant: LanguageTextVariant | undefined;
}

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[ProjectRestore]";
const EMPTY_RESTORE: RestorePayload = {
  project: undefined,
  audio: undefined,
  lastTab: undefined,
  resumePosition: undefined,
  textVariant: undefined,
};

// -- Module state -------------------------------------------------------------

let restoring = false;

// -- Loading ------------------------------------------------------------------

async function loadProjectForRestore(id: string): Promise<RestorePayload> {
  const [stored, audio, entry] = await Promise.all([
    loadProjectRecord(id),
    loadProjectAudio(id),
    loadProjectIndexEntry(id),
  ]);
  if (isFromNewerComposer(stored)) throw new NewerProjectError(id);
  const project = stored && upgradeSavedProject(stored);
  if (project) {
    const upgraded = project !== stored;
    const migrated = await migratePrimingTimings(project, audio);
    await repairProjectStems(id, audio);
    if (upgraded || migrated) await saveProjectRecord(id, project);
  }
  return {
    project,
    audio,
    lastTab: isProjectTab(entry?.lastTab) ? entry.lastTab : undefined,
    resumePosition: isResumePosition(entry?.resumePosition) ? entry.resumePosition : undefined,
    textVariant: isLanguageTextVariant(entry?.textVariant) ? entry.textVariant : undefined,
  };
}

function hasStoredProject(payload: RestorePayload): boolean {
  return payload.project !== undefined;
}

function hasRestorableContent(payload: RestorePayload): boolean {
  return payload.project !== undefined || payload.audio !== undefined;
}

// -- Applying -----------------------------------------------------------------

function resetProjectScopedStores(): void {
  useProjectStore.getState().reset();
  useAudioStore.getState().setSource(null);
  useSeparationStore.getState().reset();
  useTimelineStore.getState().resetProjectScope();
}

function applyStoredProject(project: SavedProject, audio: File | undefined): void {
  // The stem goes first: useAutoSeparate keeps it only if it is set before the source changes.
  if (project.currentStem) useSeparationStore.getState().restoreCurrentStem(project.currentStem);

  const savedSource = project.audioSource;
  if (savedSource?.kind === "youtube" && audio)
    useAudioStore.getState().setYouTubeSource(savedSource.videoId, audio, savedSource.details);
  else if (audio) useAudioStore.getState().setSource({ type: "file", file: audio });
  else if (savedSource) useAudioStore.getState().expectProjectAudio(savedSource);

  const issues = applySavedProject(project, "storage");
  if (issues.length === 0) return;
  console.warn(
    `${LOG_PREFIX} loaded project has malformed fields (${issues.join(", ")}); using safe defaults. The raw record is still in IndexedDB; visit /recover to download it.`,
  );
}

// Runs after the source is set, because setting a source resets the playhead to 0.
function resumeTimeline(position: ResumePosition): void {
  useTimelineStore.getState().setZoom(position.zoom);
  useAudioStore.getState().seekTo(position.time);
  useTimelineStore.getState().setPendingResumeView(position);
}

function applyProjectToStores(payload: RestorePayload): void {
  restoring = true;
  try {
    resetProjectScopedStores();
    if (payload.project) applyStoredProject(payload.project, payload.audio);
    else if (payload.audio) useAudioStore.getState().setSource({ type: "file", file: payload.audio });
    if (payload.lastTab) useProjectStore.getState().setActiveTab(payload.lastTab);
    if (payload.textVariant && hasTransliteration(useProjectStore.getState().lines)) {
      useTimelineStore.getState().setTextVariant(payload.textVariant);
    }
    resumeTimeline(payload.resumePosition ?? { time: 0, zoom: useSettingsStore.getState().defaultZoom });
    useProjectStore.getState().markClean();
  } finally {
    restoring = false;
  }
}

function isRestoringProject(): boolean {
  return restoring;
}

// -- Exports ------------------------------------------------------------------

export type { RestorePayload };
export {
  applyProjectToStores,
  EMPTY_RESTORE,
  hasRestorableContent,
  hasStoredProject,
  isRestoringProject,
  loadProjectForRestore,
};
