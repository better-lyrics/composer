import { useEffect } from "react";
import { useAudioStore } from "@/stores/audio";
import { useSeparationStore } from "@/stores/separation";
import { useSettingsStore } from "@/stores/settings";
import { fileIdentityKey } from "@/utils/file-identity";

function useAutoSeparate(): void {
  useEffect(() => {
    let prevKey: string | null = null;
    const unsub = useAudioStore.subscribe(async (state) => {
      const source = state.source;
      const file = source?.type === "file" ? source.file : source?.type === "youtube" ? source.file : null;
      const key = file ? fileIdentityKey(file) : null;
      if (key === prevKey) return;
      prevKey = key;

      await useSeparationStore.getState().refreshForCurrentSource();
      if (key !== prevKey) return;
      const sep = useSeparationStore.getState();

      if (!key) return;
      if (!useSettingsStore.getState().autoSeparateOnImport) return;
      if (!sep.hostingConfigured) return;
      if (sep.status === "downloading" || sep.status === "processing") return;
      // Separating again over another model's stems is the user's call.
      if (sep.stemsModel) return;
      sep.separate();
    });
    return () => unsub();
  }, []);
}

export { useAutoSeparate };
