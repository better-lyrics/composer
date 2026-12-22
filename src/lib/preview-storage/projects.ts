import { type ProjectIndexEntry, storedLyricLines } from "@/domain/project/index-entry";
import { type SavedProjectStems, storedStemBytes } from "@/domain/stems/saved-stems";
import { STEM_SLOTS } from "@/domain/stems/stem-slot";
import { isInlineData } from "@/domain/storage/stored-data";
import {
  APP_STATE_STORE_NAME,
  PROJECT_AUDIO_STORE_NAME,
  PROJECT_INDEX_STORE_NAME,
  PROJECT_RECORD_STORE_NAME,
  PROJECT_STEMS_STORE_NAME,
  runTransaction,
} from "@/lib/persistence-idb";
import { announcePreviewBackup } from "@/lib/project-channel";
import { notifyProjectIndexChanged } from "@/lib/project-index-changes";
import { indexEntryForProject } from "@/lib/project-index-write";
import { createProjectId } from "@/lib/project-repository";
import { PROJECT_DATA_STORES } from "@/lib/project-storage";
import { SAVED_PROJECT_VERSION, type SavedAudioFile, type StoredProject } from "@/lib/saved-project";

interface ProjectSnapshot {
  project: StoredProject;
  audio?: File;
  stems?: SavedProjectStems;
  recordOnly?: boolean;
  mediaRevision?: number;
  restoreId?: string;
}

async function readSnapshot(id: string, recordOnly = false): Promise<ProjectSnapshot | null> {
  let snapshot: ProjectSnapshot | null = null;
  await runTransaction(PROJECT_DATA_STORES, "readonly", (tx) => {
    const audio = recordOnly ? null : tx.objectStore(PROJECT_AUDIO_STORE_NAME).get(id);
    const stems = recordOnly ? null : tx.objectStore(PROJECT_STEMS_STORE_NAME).get(id);
    const index = tx.objectStore(PROJECT_INDEX_STORE_NAME).get(id);
    const record = tx.objectStore(PROJECT_RECORD_STORE_NAME).get(id);
    record.onsuccess = () => {
      if (!record.result) return;
      const entry = index.result as ProjectIndexEntry | undefined;
      const saved = audio?.result as SavedAudioFile | undefined;
      const tracks = stems?.result as SavedProjectStems | undefined;
      for (const slot of STEM_SLOTS) {
        const stem = tracks?.slots[slot];
        if (stem && isInlineData(stem.data)) stem.data = new Blob([stem.data], { type: stem.type });
      }
      snapshot = {
        project: record.result,
        mediaRevision: entry?.mediaRevision,
        restoreId: entry?.restoreId,
        recordOnly,
        audio: saved && new File([saved.data], saved.name, { type: saved.type }),
        stems: tracks,
      };
    };
  });
  return snapshot;
}

async function markSnapshotBackedUp(id: string, snapshot: ProjectSnapshot): Promise<boolean> {
  let current = true;
  await runTransaction([PROJECT_INDEX_STORE_NAME], "readwrite", (tx) => {
    const index = tx.objectStore(PROJECT_INDEX_STORE_NAME);
    const request = index.get(id);
    request.onsuccess = () => {
      const entry = request.result as ProjectIndexEntry | undefined;
      if (!entry || entry.previewBackedUp) return;
      current =
        entry.updatedAt === snapshot.project.savedAt &&
        entry.mediaRevision === snapshot.mediaRevision &&
        entry.restoreId === snapshot.restoreId;
      if (current) index.put({ ...entry, previewBackedUp: true }, id);
    };
  });
  return current;
}

function validateSnapshot({ project, audio, stems }: ProjectSnapshot): void {
  if (
    !Number.isInteger(project.version) ||
    project.version < 1 ||
    project.version > SAVED_PROJECT_VERSION ||
    !Array.isArray(project.lines) ||
    !Array.isArray(project.agents) ||
    !project.metadata ||
    typeof project.metadata.title !== "string" ||
    !Number.isFinite(project.savedAt)
  )
    throw new Error("Unsupported project");
  if (audio !== undefined && !(audio instanceof File)) throw new Error("Invalid audio");
  if (stems) {
    for (const slot of STEM_SLOTS) {
      const stem = stems.slots[slot];
      if (stem && !(stem.data instanceof Blob)) throw new Error("Invalid stem");
    }
  }
}

function writeCopy(
  tx: IDBTransaction,
  source: { origin?: string; id: string },
  id: string,
  snapshot: ProjectSnapshot,
  previous?: ProjectIndexEntry,
): void {
  const { project, audio, stems, recordOnly } = snapshot;
  // A preview backup must never claim the original's published lyric.
  const { unisonLyricId: _link, ...copy } = project;
  const index = indexEntryForProject(id, copy, storedLyricLines(copy.lines), {
    openedAt: previous?.openedAt ?? Date.now(),
    storedAudioBytes: recordOnly ? (previous?.storedAudioBytes ?? 0) : (audio?.size ?? 0),
    storedStemBytes: recordOnly ? previous?.storedStemBytes : storedStemBytes(stems),
  });
  tx.objectStore(PROJECT_RECORD_STORE_NAME).put(copy, id);
  if (source.origin) {
    index.previewOrigin = source.origin;
    index.previewSourceId = source.id;
    index.mediaRevision = snapshot.mediaRevision;
  } else {
    index.previewBackedUp = true;
    index.copiedFrom = { id: source.id, mediaRevision: snapshot.mediaRevision };
  }
  tx.objectStore(PROJECT_INDEX_STORE_NAME).put(index, id);
  if (recordOnly) return;
  const files = tx.objectStore(PROJECT_AUDIO_STORE_NAME);
  if (audio) files.put({ name: audio.name, type: audio.type, data: audio }, id);
  else files.delete(id);
  const tracks = tx.objectStore(PROJECT_STEMS_STORE_NAME);
  if (stems) tracks.put(stems, id);
  else tracks.delete(id);
}

// Only the main site chooses destination ids. Opening or editing a backup on main clears
// previewOrigin, so even a stale preview in another tab can no longer write to it.
async function savePreviewCopy(origin: string, localId: string, snapshot: ProjectSnapshot): Promise<string | null> {
  validateSnapshot(snapshot);
  // A bundle reuses the local id but starts a new history without the original media.
  const key = snapshot.restoreId
    ? `preview-restore:${origin}:${snapshot.restoreId}`
    : `preview-copy:${origin}:${localId}`;
  let savedId: string | null = null;
  await runTransaction([...PROJECT_DATA_STORES, APP_STATE_STORE_NAME], "readwrite", (tx, abort) => {
    const state = tx.objectStore(APP_STATE_STORE_NAME);
    const mapping = state.get(key);
    const write = (entry?: ProjectIndexEntry) => {
      try {
        const previous = entry?.previewOrigin === origin ? entry : undefined;
        if (snapshot.recordOnly && (!previous || previous.mediaRevision !== snapshot.mediaRevision)) return;
        if (
          previous &&
          (previous.updatedAt > snapshot.project.savedAt ||
            (previous.mediaRevision ?? 0) > (snapshot.mediaRevision ?? 0))
        )
          throw new Error("A newer copy is already stored");
        const id = previous?.id ?? createProjectId();
        writeCopy(tx, { origin, id: snapshot.restoreId ?? localId }, id, snapshot, previous);
        if (!previous) state.put(id, key);
        savedId = id;
      } catch (error) {
        abort(error);
      }
    };
    mapping.onsuccess = () => {
      if (!mapping.result) return write();
      const existing = tx.objectStore(PROJECT_INDEX_STORE_NAME).get(mapping.result);
      existing.onsuccess = () => write(existing.result);
    };
  });
  if (savedId) announcePreviewBackup();
  return savedId;
}

async function storeSelectedCopy(snapshot: ProjectSnapshot, mainId: string): Promise<string> {
  validateSnapshot(snapshot);
  const id = createProjectId();
  await runTransaction(PROJECT_DATA_STORES, "readwrite", (tx) => writeCopy(tx, { id: mainId }, id, snapshot));
  notifyProjectIndexChanged();
  return id;
}

export type { ProjectSnapshot };
export { markSnapshotBackedUp, readSnapshot, savePreviewCopy, storeSelectedCopy };
