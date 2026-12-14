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
  // The loaded lines the record was saved from, so the entry never reads the saved lines back.
  lines?: readonly LyricLine[];
  view?: IndexViewFields;
}

interface IndexEntryWrite extends IndexEntryContext {
  id: string;
  project: StoredProject;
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

function writeIndexEntry(tx: IDBTransaction, { id, project, lines, view = {}, onFirstEntry }: IndexEntryWrite): void {
  const lyricLines = lines ?? storedLyricLines(project.lines);
  const index = tx.objectStore(PROJECT_INDEX_STORE_NAME);
  const previous = index.get(id);
  previous.onsuccess = () => {
    const entry = previous.result as ProjectIndexEntry | undefined;
    if (entry) {
      const carried = carriedIndexFields(entry);
      const lastTab = view.lastTab ?? carried.lastTab;
      const textVariant = view.textVariant ?? carried.textVariant;
      index.put(indexEntryForProject(id, project, lyricLines, { ...carried, lastTab, textVariant }), id);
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
        index.put(indexEntryForProject(id, project, lyricLines, carried), id);
        if (count.result === 0) onFirstEntry?.();
      };
    };
  };
}

function patchIndexEntry(tx: IDBTransaction, id: string, patch: IndexPatch, onWritten?: () => void): void {
  const index = tx.objectStore(PROJECT_INDEX_STORE_NAME);
  const request = index.get(id);
  request.onsuccess = () => {
    const entry = request.result as ProjectIndexEntry | undefined;
    if (entry) {
      const { previewOrigin: _preview, ...local } = entry;
      if ("storedAudioBytes" in patch || "storedStemBytes" in patch) delete local.previewBackedUp;
      index.put({ ...local, ...patch }, id);
      onWritten?.();
    }
  };
}

// -- Exports ------------------------------------------------------------------

export type { IndexEntryContext, IndexPatch, IndexViewFields };
export { indexEntryForProject, patchIndexEntry, writeIndexEntry };
