import type { LanguageTextVariant } from "@braccato/insync/language-display";
import { nanoid } from "nanoid";
import type { ProjectIndexEntry } from "@/domain/project/index-entry";
import type { ResumePosition } from "@/domain/project/resume-position";
import type { ProjectTab } from "@/domain/project/tab";
import { protectStorageForFirstProject } from "@/lib/browser-storage";
import {
  type AbortTransaction,
  APP_STATE_STORE_NAME,
  deleteFromStore,
  getAllFromStore,
  getFromStore,
  PROJECT_AUDIO_STORE_NAME,
  PROJECT_INDEX_STORE_NAME,
  PROJECT_RECORD_STORE_NAME,
  PROJECT_STEMS_STORE_NAME,
  runTransaction,
} from "@/lib/persistence-idb";
import { keepPreV4Record, putPreV4RecordIfAbsent, removePreV4Record } from "@/lib/pre-v4-records";
import { announceProjectsDeleted } from "@/lib/project-channel";
import { notifyProjectIndexChanged } from "@/lib/project-index-changes";
import { type IndexEntryContext, type IndexPatch, patchIndexEntry, writeIndexEntry } from "@/lib/project-index-write";
import { OPEN_PROJECT_KEY, PROJECT_DATA_STORES } from "@/lib/project-storage";
import { clearTombstone, whenProjectWritable, writeTombstone } from "@/lib/project-tombstones";
import { isFromNewerComposer, NewerProjectError, type SavedAudioFile, type StoredProject } from "@/lib/saved-project";
import { notifyStorageSignal } from "@/lib/storage-signals";

// -- Types --------------------------------------------------------------------

type ProjectUpdate = (project: StoredProject) => StoredProject;

// -- Constants ----------------------------------------------------------------

const RECORD_WRITE_STORES = [
  PROJECT_RECORD_STORE_NAME,
  PROJECT_INDEX_STORE_NAME,
  PROJECT_AUDIO_STORE_NAME,
  PROJECT_STEMS_STORE_NAME,
  APP_STATE_STORE_NAME,
];

// -- Identity -----------------------------------------------------------------

function createProjectId(): string {
  return nanoid();
}

// -- Open project pointer -----------------------------------------------------

function setOpenProjectId(id: string): Promise<void> {
  return runTransaction([APP_STATE_STORE_NAME], "readwrite", (tx, abort) => {
    whenProjectWritable(tx, abort, id, () => tx.objectStore(APP_STATE_STORE_NAME).put(id, OPEN_PROJECT_KEY));
  });
}

function clearOpenProjectId(): Promise<void> {
  return deleteFromStore(APP_STATE_STORE_NAME, OPEN_PROJECT_KEY);
}

// -- Records ------------------------------------------------------------------

function whenRecordWritable(
  tx: IDBTransaction,
  abort: AbortTransaction,
  id: string,
  next: StoredProject,
  write: () => void,
): void {
  whenProjectWritable(tx, abort, id, () => {
    const current = tx.objectStore(PROJECT_RECORD_STORE_NAME).get(id);
    current.onsuccess = () => {
      const stored = current.result as StoredProject | undefined;
      if (isFromNewerComposer(stored)) {
        abort(new NewerProjectError(id));
        return;
      }
      try {
        keepPreV4Record(tx, id, stored, next);
        write();
      } catch (error) {
        abort(error);
      }
    };
  });
}

function writeProjectRecord(
  prepare: (tx: IDBTransaction, abort: AbortTransaction, write: () => void) => void,
  id: string,
  project: StoredProject,
  context: IndexEntryContext = {},
  previousVersion?: StoredProject,
): Promise<void> {
  let createdFirstEntry = false;
  return runTransaction(RECORD_WRITE_STORES, "readwrite", (tx, abort) => {
    prepare(tx, abort, () => {
      tx.objectStore(PROJECT_RECORD_STORE_NAME).put(project, id);
      if (previousVersion) putPreV4RecordIfAbsent(tx, id, previousVersion);
      writeIndexEntry(tx, {
        id,
        project,
        ...context,
        onFirstEntry: () => {
          createdFirstEntry = true;
        },
      });
    });
  }).then(() => {
    notifyProjectIndexChanged(id);
    if (createdFirstEntry) protectStorageForFirstProject();
  });
}

function saveProjectRecord(id: string, project: StoredProject, context?: IndexEntryContext): Promise<void> {
  return writeProjectRecord(
    (tx, abort, write) => whenRecordWritable(tx, abort, id, project, write),
    id,
    project,
    context,
  );
}

function restoreProjectRecord(id: string, project: StoredProject, previousVersion?: StoredProject): Promise<void> {
  return writeProjectRecord(
    (tx, abort, write) => whenRecordWritable(tx, abort, id, project, write),
    id,
    project,
    { restoreId: createProjectId() },
    previousVersion,
  );
}

function restoreDeletedProjectRecord(
  id: string,
  project: StoredProject,
  previousVersion?: StoredProject,
): Promise<void> {
  return writeProjectRecord(
    (tx, _abort, write) => {
      clearTombstone(tx, id);
      write();
    },
    id,
    project,
    { restoreId: createProjectId() },
    previousVersion,
  );
}

async function saveProjectRecordWithAudio(id: string, project: StoredProject, audio: File | undefined): Promise<void> {
  const saved: SavedAudioFile | undefined = audio ? { name: audio.name, type: audio.type, data: audio } : undefined;
  let createdFirstEntry = false;
  await runTransaction(RECORD_WRITE_STORES, "readwrite", (tx, abort) => {
    whenRecordWritable(tx, abort, id, project, () => {
      if (saved) tx.objectStore(PROJECT_AUDIO_STORE_NAME).put(saved, id);
      tx.objectStore(PROJECT_RECORD_STORE_NAME).put(project, id);
      writeIndexEntry(tx, {
        id,
        project,
        audioBytes: audio?.size,
        onFirstEntry: () => {
          createdFirstEntry = true;
        },
      });
    });
  });
  notifyProjectIndexChanged(id, true);
  if (createdFirstEntry) protectStorageForFirstProject();
  if (saved) notifyStorageSignal("media-stored");
}

function updateProjectRecord(id: string, update: ProjectUpdate): Promise<void> {
  return runTransaction(RECORD_WRITE_STORES, "readwrite", (tx, abort) => {
    whenProjectWritable(tx, abort, id, () => {
      const records = tx.objectStore(PROJECT_RECORD_STORE_NAME);
      const current = records.get(id);
      current.onsuccess = () => {
        const project = current.result as StoredProject | undefined;
        if (!project) {
          abort(new Error(`Project ${id} is not stored in this browser`));
          return;
        }
        if (isFromNewerComposer(project)) {
          abort(new NewerProjectError(id));
          return;
        }
        let next: StoredProject;
        try {
          next = update(project);
        } catch (error) {
          abort(error);
          return;
        }
        keepPreV4Record(tx, id, project, next);
        records.put(next, id);
        writeIndexEntry(tx, { id, project: next });
      };
    });
  }).then(() => notifyProjectIndexChanged(id));
}

// -- Index --------------------------------------------------------------------

function listProjectIndex(): Promise<ProjectIndexEntry[]> {
  return getAllFromStore<ProjectIndexEntry>(PROJECT_INDEX_STORE_NAME);
}

function loadProjectIndexEntry(id: string): Promise<ProjectIndexEntry | undefined> {
  return getFromStore<ProjectIndexEntry>(PROJECT_INDEX_STORE_NAME, id);
}

async function findProjectByVideoId(videoId: string): Promise<ProjectIndexEntry | undefined> {
  const matches = (await listProjectIndex()).filter((entry) => entry.videoId === videoId);
  return matches.toSorted((a, b) => b.updatedAt - a.updatedAt)[0];
}

function patchProjectIndex(id: string, patch: IndexPatch): Promise<void> {
  let wrote = false;
  return runTransaction([PROJECT_INDEX_STORE_NAME], "readwrite", (tx) =>
    patchIndexEntry(tx, id, patch, () => {
      wrote = true;
    }),
  ).then(() => {
    if (wrote) notifyProjectIndexChanged();
  });
}

function markProjectOpened(id: string, openedAt: number): Promise<void> {
  return patchProjectIndex(id, { openedAt });
}

function setProjectLastTab(id: string, lastTab: ProjectTab): Promise<void> {
  return patchProjectIndex(id, { lastTab });
}

function setProjectResumePosition(id: string, resumePosition: ResumePosition): Promise<void> {
  return patchProjectIndex(id, { resumePosition });
}

function setProjectTextVariant(id: string, textVariant: LanguageTextVariant): Promise<void> {
  return patchProjectIndex(id, { textVariant });
}

// -- Removal ------------------------------------------------------------------

function removeProjectData(id: string): Promise<void> {
  return runTransaction([...PROJECT_DATA_STORES, APP_STATE_STORE_NAME], "readwrite", (tx) => {
    writeTombstone(tx, id);
    for (const name of PROJECT_DATA_STORES) tx.objectStore(name).delete(id);
    removePreV4Record(tx, id);
    const appState = tx.objectStore(APP_STATE_STORE_NAME);
    const pointer = appState.get(OPEN_PROJECT_KEY);
    pointer.onsuccess = () => {
      if (pointer.result === id) appState.delete(OPEN_PROJECT_KEY);
    };
  }).then(() => {
    announceProjectsDeleted([id]);
    notifyProjectIndexChanged();
  });
}

// -- Exports ------------------------------------------------------------------

export {
  clearOpenProjectId,
  createProjectId,
  findProjectByVideoId,
  listProjectIndex,
  loadProjectIndexEntry,
  markProjectOpened,
  removeProjectData,
  restoreDeletedProjectRecord,
  restoreProjectRecord,
  saveProjectRecord,
  saveProjectRecordWithAudio,
  setOpenProjectId,
  setProjectLastTab,
  setProjectResumePosition,
  setProjectTextVariant,
  updateProjectRecord,
};
