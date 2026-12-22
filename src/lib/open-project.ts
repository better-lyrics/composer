import {
  adoptOpenProjectId,
  beginOpeningProject,
  endOpeningProject,
  ensureOpenProjectId,
  findOpenProjectId,
  forgetOpenProjectId,
  openProjectIdSnapshot,
} from "@/lib/open-project-session";
import { buildSavedProject } from "@/lib/persistence";
import {
  cancelPendingSave,
  flushBeforeLeaving,
  flushPendingSave,
  flushPendingSaveQuietly,
  holdSaves,
} from "@/lib/persistence-debounce";
import { storageRequest } from "@/lib/preview-storage/client";
import { storeSelectedCopy } from "@/lib/preview-storage/projects";
import { saveProjectAudio } from "@/lib/project-audio";
import {
  createProjectId,
  markProjectOpened,
  removeProjectData,
  saveProjectRecord,
  setOpenProjectId,
} from "@/lib/project-repository";
import {
  applyProjectToStores,
  EMPTY_RESTORE,
  hasRestorableContent,
  hasStoredProject,
  loadProjectForRestore,
  type RestorePayload,
} from "@/lib/project-restore";
import { buildSaveInput, openProjectView, storedAudioFile } from "@/lib/project-snapshot";
import { clearAllProjects } from "@/lib/project-storage";
import { isProjectDeleted, ProjectDeletedError } from "@/lib/project-tombstones";
import { saveResumePositionNow } from "@/lib/resume-position";
import { awaitInFlightSaves, trackSave } from "@/lib/save-status";
import { NewerProjectError } from "@/lib/saved-project";
import { useAudioStore } from "@/stores/audio";
import { useGuideStore } from "@/stores/guide";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { saveOpenStemsTo } from "@/stores/stem-fork";

// -- Types --------------------------------------------------------------------

interface NewSongProject {
  newId: string;
  previousId: string;
  previousTitle: string;
}

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[OpenProject]";

// -- Module state -------------------------------------------------------------

let latestRequest = 0;
let appliedRequest = 0;
let openProjectChanges = 0;
let releaseStartupSaves: (() => void) | null = null;

// -- Helpers ------------------------------------------------------------------

function logFailure(action: string): (error: unknown) => void {
  return (error) => console.error(LOG_PREFIX, action, error);
}

function claimRequest(): number {
  latestRequest++;
  appliedRequest = latestRequest;
  return latestRequest;
}

// Saves queued during the startup restore hold the stores it would replace, so they are dropped, never written.
function endStartupSaveHold(): void {
  if (!releaseStartupSaves) return;
  cancelPendingSave();
  releaseStartupSaves();
  releaseStartupSaves = null;
}

function markOpenProjectChanged(): void {
  endStartupSaveHold();
  openProjectChanges++;
}

// -- Boot ---------------------------------------------------------------------

async function restoreStoredProject(): Promise<void> {
  const baseline = openProjectChanges;
  const id = await findOpenProjectId();
  if (!id) return;
  let payload: RestorePayload;
  try {
    payload = await loadProjectForRestore(id);
  } catch (error) {
    if (error instanceof NewerProjectError && openProjectChanges === baseline) openEmptyProject();
    throw error;
  }
  if (openProjectChanges !== baseline || !hasRestorableContent(payload)) return;
  cancelPendingSave();
  applyProjectToStores(payload);
  markProjectOpened(id, Date.now()).catch(logFailure("could not record when the project was opened"));
}

// The restore replaces whatever the stores held before it, so no save of that state may write while it loads.
async function restoreOpenProject(): Promise<void> {
  cancelPendingSave();
  const releaseSaves = holdSaves();
  releaseStartupSaves = releaseSaves;
  try {
    await restoreStoredProject();
  } finally {
    releaseSaves();
    if (releaseStartupSaves === releaseSaves) releaseStartupSaves = null;
  }
}

// -- Switching ----------------------------------------------------------------

async function isOpenable(id: string, payload: RestorePayload): Promise<boolean> {
  return hasStoredProject(payload) && !(await isProjectDeleted(id));
}

async function openSharedProject(mainId: string): Promise<boolean> {
  const request = ++latestRequest;
  const snapshot = await storageRequest({ kind: "load", id: mainId });
  if (request !== latestRequest) return false;
  if (!snapshot) throw new Error("Project no longer available");
  await flushPendingSave();
  if (request !== latestRequest) return false;
  const id = await storeSelectedCopy(snapshot, mainId);
  if (request !== latestRequest) return false;
  await openProject(id);
  return id === openProjectIdSnapshot();
}

async function openProject(id: string): Promise<void> {
  if (id === openProjectIdSnapshot()) {
    claimRequest();
    return;
  }
  flushPendingSaveQuietly();
  const request = ++latestRequest;
  beginOpeningProject(id);
  try {
    const payload = await loadProjectForRestore(id);
    const openable = await isOpenable(id, payload);
    if (request <= appliedRequest) return;
    if (!openable) {
      if (request !== latestRequest) return;
      throw new Error(`Project ${id} is not stored in this browser`);
    }
    appliedRequest = request;
    if (id === openProjectIdSnapshot()) return;
    markOpenProjectChanged();
    flushBeforeLeaving();
    saveResumePositionNow();
    const currentTab = openProjectIdSnapshot() ? useProjectStore.getState().activeTab : undefined;
    adoptOpenProjectId(id);
    applyProjectToStores({ ...payload, lastTab: currentTab ?? payload.lastTab });
    await Promise.all([
      setOpenProjectId(id).catch((error: unknown) => {
        if (error instanceof ProjectDeletedError) closeIfOpen(id);
        else logFailure("could not record the open project")(error);
      }),
      markProjectOpened(id, Date.now()).catch(logFailure("could not record when the project was opened")),
    ]);
  } finally {
    endOpeningProject(id);
  }
}

function createProject(): string {
  endStartupSaveHold();
  flushBeforeLeaving();
  saveResumePositionNow();
  return openEmptyProject();
}

function openEmptyProject(): string {
  claimRequest();
  markOpenProjectChanged();
  const id = createProjectId();
  adoptOpenProjectId(id);
  applyProjectToStores(EMPTY_RESTORE);
  setOpenProjectId(id).catch(logFailure("could not record the new project"));
  return id;
}

async function startSongInNewProject<T>(title: string, begin: (song: NewSongProject) => T): Promise<Awaited<T> | null> {
  let previousId: string;
  try {
    previousId = openProjectIdSnapshot() ?? (await ensureOpenProjectId());
  } catch (error) {
    console.error(LOG_PREFIX, "could not resolve the previous project, loading in place instead", error);
    return null;
  }
  const previousTitle = useProjectStore.getState().metadata.title;
  const newId = createProject();
  useProjectStore.getState().setMetadata({ title });
  return await begin({ newId, previousId, previousTitle });
}

// -- Reloading ----------------------------------------------------------------

async function reloadOpenProject(): Promise<void> {
  const id = openProjectIdSnapshot();
  if (!id) return;
  const request = claimRequest();
  markOpenProjectChanged();
  cancelPendingSave();
  const payload = await loadProjectForRestore(id);
  if (request !== latestRequest || id !== openProjectIdSnapshot()) return;
  applyProjectToStores(payload);
}

// -- Removal ------------------------------------------------------------------

function closeIfOpen(id: string): void {
  if (id !== openProjectIdSnapshot()) return;
  claimRequest();
  markOpenProjectChanged();
  cancelPendingSave();
  forgetOpenProjectId();
  applyProjectToStores(EMPTY_RESTORE);
}

async function deleteProject(id: string): Promise<void> {
  closeIfOpen(id);
  await removeProjectData(id);
  closeIfOpen(id);
  useGuideStore.getState().forgetProject(id);
}

async function closeAndClearAllProjects(): Promise<void> {
  claimRequest();
  markOpenProjectChanged();
  cancelPendingSave();
  await awaitInFlightSaves();
  await clearAllProjects();
  cancelPendingSave();
  forgetOpenProjectId();
  applyProjectToStores(EMPTY_RESTORE);
  useGuideStore.setState({ projects: {} });
}

// -- Recovery -----------------------------------------------------------------

async function forkOpenProject(): Promise<string> {
  claimRequest();
  markOpenProjectChanged();
  cancelPendingSave();
  const id = createProjectId();
  adoptOpenProjectId(id);
  const args = buildSaveInput();
  if (args)
    await trackSave(
      "project",
      saveProjectRecord(id, buildSavedProject(args), { view: openProjectView(), lines: args.lines }),
    );
  const file = storedAudioFile(useAudioStore.getState().source);
  if (file) await trackSave("audio", saveProjectAudio(id, file));
  await trackSave("audio", saveOpenStemsTo(id));
  await setOpenProjectId(id);
  void useSeparationStore.getState().refreshForCurrentSource();
  return id;
}

// -- Exports ------------------------------------------------------------------

export type { NewSongProject };
export {
  closeAndClearAllProjects,
  createProject,
  deleteProject,
  forkOpenProject,
  openProject,
  openSharedProject,
  reloadOpenProject,
  restoreOpenProject,
  startSongInNewProject,
};
