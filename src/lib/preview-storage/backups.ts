import { hiddenProjectIdsSnapshot } from "@/lib/pending-deletions";
import { getPersistenceSettled } from "@/lib/persistence-settled";
import { storageRequest } from "@/lib/preview-storage/client";
import { markSnapshotBackedUp, readSnapshot } from "@/lib/preview-storage/projects";
import { LOG_PREFIX } from "@/lib/preview-storage/protocol";
import { subscribeProjectIndexChanges } from "@/lib/project-index-changes";
import { listProjectIndex } from "@/lib/project-repository";

type BackupStatus = "saving" | "saved" | "failed";

async function backUp(id: string, recordOnly: boolean, pending: Map<string, boolean>): Promise<void> {
  const snapshot = await readSnapshot(id, recordOnly);
  if (!snapshot || hiddenProjectIdsSnapshot().has(id)) return;
  const result = await storageRequest({ kind: "save", id, snapshot });
  // Main needs a full snapshot after taking over a copy or when another tab changed its media.
  if (result === null && recordOnly) return backUp(id, false, pending);
  if (typeof result !== "string") throw new Error("Could not back up the project");
  if (!pending.has(id) && !(await markSnapshotBackedUp(id, snapshot))) pending.set(id, true);
}

function startPreviewBackups(report: (status: BackupStatus) => void) {
  const pending = new Map<string, boolean>();
  const sent = new Set<string>();
  const failed = new Set<string>();
  let saving = false;
  let stopped = false;

  async function drain() {
    if (saving || stopped) return;
    saving = true;
    if (pending.size) report("saving");
    for (const [id, media] of pending) {
      if (stopped) return;
      pending.delete(id);
      try {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- edits can requeue this id while its previous snapshot is saving
        await backUp(id, !media && sent.has(id), pending);
        sent.add(id);
        failed.delete(id);
      } catch (error) {
        console.error(LOG_PREFIX, "backup failed", error);
        sent.delete(id);
        failed.add(id);
      }
    }
    saving = false;
    if (!stopped) report(failed.size ? "failed" : "saved");
  }

  function queue(id?: string, media = false) {
    if (!id || stopped) return;
    pending.set(id, media || !!pending.get(id));
    void drain();
  }

  async function resume() {
    await getPersistenceSettled();
    const entries = await listProjectIndex();
    for (const entry of entries) {
      if (!entry.previewBackedUp) pending.set(entry.id, true);
    }
    await drain();
  }

  function beforeUnload(event: BeforeUnloadEvent) {
    if (saving) event.preventDefault();
  }
  const stop = subscribeProjectIndexChanges(queue);
  window.addEventListener("beforeunload", beforeUnload);
  resume().catch((error) => {
    console.error(LOG_PREFIX, "cannot resume backups", error);
    if (!stopped) report("failed");
  });
  return () => {
    stopped = true;
    stop();
    window.removeEventListener("beforeunload", beforeUnload);
  };
}

export type { BackupStatus };
export { startPreviewBackups };
