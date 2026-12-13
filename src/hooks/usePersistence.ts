import { useEffect } from "react";
import type { ProjectTab } from "@/domain/project/tab";
import { restoreOpenProject } from "@/lib/open-project";
import { openProjectIdSnapshot } from "@/lib/open-project-session";
import { clearAudioFile, saveAudioFile, saveCurrentProject } from "@/lib/persistence";
import {
  cancelPendingSave,
  debouncedSave,
  flushPendingSaveQuietly,
  saveOpenProjectNow,
} from "@/lib/persistence-debounce";
import { markPersistenceSettled } from "@/lib/persistence-settled";
import { setProjectLastTab } from "@/lib/project-repository";
import { isRestoringProject } from "@/lib/project-restore";
import { buildSaveInput, hadStoredAudio, openProjectView, storedAudioFile } from "@/lib/project-snapshot";
import { watchProjectTextVariant } from "@/lib/project-text-variant";
import { watchRememberedVolume } from "@/lib/remembered-volume";
import { watchResumePosition } from "@/lib/resume-position";
import { getSaveStatus, onSaveRefusedAsNewer, trackSave } from "@/lib/save-status";
import { NewerProjectError } from "@/lib/saved-project";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { showNewerProjectToast, showNewerSaveRefusedToast } from "@/utils/project-toast";

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[Persistence]";

// -- Helpers ------------------------------------------------------------------

function commitProjectSave(): void {
  const input = buildSaveInput();
  if (!input) return;
  debouncedSave(input);
}

function commitProjectSaveNow(): void {
  const input = buildSaveInput();
  if (!input) return;
  cancelPendingSave();
  trackSave("stem", saveCurrentProject(input, openProjectView())).catch((err) =>
    console.error(LOG_PREFIX, "Immediate save failed:", err),
  );
}

function saveAudioKindNow(): void {
  saveOpenProjectNow().catch((err) => console.error(LOG_PREFIX, "could not save the new audio kind:", err));
}

function rememberLastTab(tab: ProjectTab): void {
  const id = openProjectIdSnapshot();
  if (!id) return;
  setProjectLastTab(id, tab).catch((err) => console.error(`${LOG_PREFIX} could not remember the tab:`, err));
}

// -- Hook ---------------------------------------------------------------------

function usePersistence(): void {
  useEffect(() => {
    restoreOpenProject()
      .catch((err) => {
        console.error(`${LOG_PREFIX} initial load failed:`, err);
        if (err instanceof NewerProjectError) showNewerProjectToast();
      })
      .finally(() => {
        if (import.meta.env.DEV) {
          console.log(`${LOG_PREFIX} settled`, {
            title: useProjectStore.getState().metadata.title,
            source: useAudioStore.getState().source,
          });
        }
        markPersistenceSettled();
      });
  }, []);

  useEffect(() => watchResumePosition(), []);
  useEffect(() => watchProjectTextVariant(), []);

  useEffect(
    () =>
      useProjectStore.subscribe((state, previous) => {
        if (isRestoringProject()) return;
        if (state.activeTab !== previous.activeTab) rememberLastTab(state.activeTab);
        if (state.isDirty) commitProjectSave();
      }),
    [],
  );

  // Picking a stem is a discrete action: save it at once instead of waiting for the typing debounce.
  useEffect(
    () =>
      useSeparationStore.subscribe((state, previous) => {
        if (state.currentStem === previous.currentStem || isRestoringProject()) return;
        commitProjectSaveNow();
      }),
    [],
  );

  useEffect(() => {
    let prevSource = useAudioStore.getState().source;
    return useAudioStore.subscribe((state) => {
      if (state.source === prevSource) return;
      const previous = prevSource;
      prevSource = state.source;
      if (isRestoringProject()) return;

      const nextFile = storedAudioFile(state.source);
      if (nextFile && nextFile !== storedAudioFile(previous)) {
        trackSave("audio", saveAudioFile(nextFile)).catch((err) =>
          console.error(`${LOG_PREFIX} audio save failed:`, err),
        );
        if (previous && state.source && previous.type !== state.source.type) saveAudioKindNow();
        return;
      }
      if (!nextFile && hadStoredAudio(previous)) {
        trackSave("audio", clearAudioFile()).catch((err) => console.error(`${LOG_PREFIX} audio clear failed:`, err));
      }
    });
  }, []);

  // Save after the media element records its final played span, even when no lyrics changed.
  const audio = useAudioStore((state) => state.audioElement);
  useEffect(() => {
    if (!audio) return;
    const saveListening = () => {
      if (audio !== useAudioStore.getState().audioElement || isRestoringProject()) return;
      const { alignedTimings, agentTimings } = useProjectStore.getState();
      if (Object.keys(alignedTimings).length || Object.keys(agentTimings).length) commitProjectSave();
    };
    audio.addEventListener("pause", saveListening);
    return () => audio.removeEventListener("pause", saveListening);
  }, [audio]);

  useEffect(() => watchRememberedVolume(), []);

  useEffect(() => {
    const warned = new Set<string>();
    return onSaveRefusedAsNewer((projectId) => {
      if (warned.has(projectId)) return;
      warned.add(projectId);
      showNewerSaveRefusedToast(projectId);
    });
  }, []);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      flushPendingSaveQuietly();
      if (getSaveStatus() === "saved") return;
      e.preventDefault();
      return "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);
}

// -- Exports ------------------------------------------------------------------

export { usePersistence };
