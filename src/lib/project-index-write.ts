import type { LanguageTextVariant } from "@braccato/insync/language-display";
import type { LyricLine } from "@braccato/insync/line";
import { buildIndexEntry, type ProjectIndexEntry, storedLyricLines } from "@/domain/project/index-entry";
import { estimateRecordBytes } from "@/domain/project/record-bytes";
import type { ResumePosition } from "@/domain/project/resume-position";
import type { ProjectTab } from "@/domain/project/tab";
import { type SavedProjectStems, storedStemBytes } from "@/domain/stems/saved-stems";
import { storedDataBytes } from "@/domain/storage/stored-data";
import { PROJECT_AUDIO_STORE_NAME, PROJECT_INDEX_STORE_NAME, PROJECT_STEMS_STORE_NAME } from "@/lib/persistence-idb";
import type { SavedAudioFile, StoredProject } from "@/lib/saved-project";

// -- Types --------------------------------------------------------------------

interface IndexCarriedFields {
  storedAudioBytes: number;
  storedStemBytes?: number;
  openedAt?: number;
  lastTab?: ProjectTab;
  resumePosition?: ResumePosition;
  textVariant?: LanguageTextVariant;
}

interface IndexViewFields {
  lastTab?: ProjectTab;
  textVariant?: LanguageTextVariant;
}

interface IndexEntryContext {
  restoreId?: string;
  // The loaded lines the record was saved from, so the entry never reads the saved lines back.
  lines?: readonly LyricLine[];
  view?: IndexViewFields;
}

interface IndexEntryWrite extends IndexEntryContext {
  id: string;
  project: StoredProject;
  audioBytes?: number;
  onFirstEntry?: () => void;
}

type IndexPatch = Partial<IndexCarriedFields>;
// -- Building -----------------------------------------------------------------

function indexEntryForProject(
  id: string,
  project: StoredProject,
  lines: readonly LyricLine[],
  carried: IndexCarriedFields,
): ProjectIndexEntry {
  return buildIndexEntry({
    id,
    metadata: project.metadata,
    lines,
    audioSource: project.audioSource,
    updatedAt: project.savedAt,
    recordBytes: estimateRecordBytes(project),
    unisonLyricId: project.unisonLyricId,
    ...carried,
  });
}

function carriedIndexFields(entry: ProjectIndexEntry): IndexCarriedFields {
  return {
    storedAudioBytes: entry.storedAudioBytes,
    storedStemBytes: entry.storedStemBytes,
    openedAt: entry.openedAt,
    lastTab: entry.lastTab,
    resumePosition: entry.resumePosition,
    textVariant: entry.textVariant,
  };
}

// -- Writing ------------------------------------------------------------------

function writeIndexEntry(
  tx: IDBTransaction,
  { id, project, lines, view = {}, restoreId, audioBytes, onFirstEntry }: IndexEntryWrite,
): void {
  const lyricLines = lines ?? storedLyricLines(project.lines);
  const index = tx.objectStore(PROJECT_INDEX_STORE_NAME);
  const previous = index.get(id);
  previous.onsuccess = () => {
    const entry = previous.result as ProjectIndexEntry | undefined;
    if (entry) {
      const carried = carriedIndexFields(entry);
      const lastTab = view.lastTab ?? carried.lastTab;
      const textVariant = view.textVariant ?? carried.textVariant;
      const next = indexEntryForProject(id, project, lyricLines, { ...carried, lastTab, textVariant });
      if (entry.restoreId) next.restoreId = entry.restoreId;
      if (entry.mediaRevision !== undefined) next.mediaRevision = entry.mediaRevision;
      index.put(audioBytes === undefined ? next : patchMedia(next, { storedAudioBytes: audioBytes }), id);
      return;
    }
    const count = index.count();
    count.onsuccess = () => {
      const audio = tx.objectStore(PROJECT_AUDIO_STORE_NAME).get(id);
      const stems = tx.objectStore(PROJECT_STEMS_STORE_NAME).get(id);
      stems.onsuccess = () => {
        const saved = audio.result as SavedAudioFile | undefined;
        const carried = {
          storedAudioBytes: saved ? storedDataBytes(saved.data) : 0,
          storedStemBytes: storedStemBytes(stems.result as SavedProjectStems | undefined),
          openedAt: project.savedAt,
          ...view,
        };
        const next = indexEntryForProject(id, project, lyricLines, carried);
        if (restoreId) next.restoreId = restoreId;
        index.put(next, id);
        if (count.result === 0) onFirstEntry?.();
      };
    };
  };
}

// Media writes can replace a file without changing its size or the project timestamp.
function patchMedia(entry: ProjectIndexEntry, patch: IndexPatch): ProjectIndexEntry {
  const {
    previewOrigin: _preview,
    previewSourceId: _id,
    copiedFrom: _source,
    previewBackedUp: _saved,
    ...local
  } = entry;
  return { ...local, ...patch, mediaRevision: (entry.mediaRevision ?? 0) + 1 };
}

function patchIndexEntry(tx: IDBTransaction, id: string, patch: IndexPatch, onWritten?: () => void): void {
  const index = tx.objectStore(PROJECT_INDEX_STORE_NAME);
  const request = index.get(id);
  request.onsuccess = () => {
    const entry = request.result as ProjectIndexEntry | undefined;
    if (entry) {
      const { previewOrigin: _preview, previewSourceId: _id, ...local } = entry;
      const mediaChanged = "storedAudioBytes" in patch || "storedStemBytes" in patch;
      index.put(mediaChanged ? patchMedia(entry, patch) : { ...local, ...patch }, id);
      onWritten?.();
    }
  };
}

// -- Exports ------------------------------------------------------------------

export type { IndexEntryContext, IndexPatch, IndexViewFields };
export { indexEntryForProject, patchIndexEntry, patchMedia, writeIndexEntry };
