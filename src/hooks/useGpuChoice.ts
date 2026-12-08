import { type CpuFallbackTask, isOnCpu, subscribeCpuFallback } from "@/audio/cpu-fallback-notice";
import { probeGpu } from "@/audio/gpu-probe";
import type { BackendChoice } from "@/audio/separation/backend-selection";
import { type RoformerSupport, roformerSupport } from "@/audio/separation/roformer/availability";
import { useEffect, useState, useSyncExternalStore } from "react";

/** Where the models run in this browser; null until probed. */
function useGpuChoice(): BackendChoice | null {
  const [choice, setChoice] = useState<BackendChoice | null>(null);
  useEffect(() => {
    let live = true;
    void probeGpu().then((result) => live && setChoice(result));
    return () => {
      live = false;
    };
  }, []);
  return choice;
}

/** Whether this GPU can run the high quality vocal model; null until probed. */
function useRoformerSupport(): RoformerSupport | null {
  const choice = useGpuChoice();
  return choice && roformerSupport(choice);
}

/** The GPU `task` runs on, or null when it runs on the CPU or the probe hasn't answered. */
function useTaskGpu(task: CpuFallbackTask): { name: string | null; probed: boolean } {
  const choice = useGpuChoice();
  const fellBack = useSyncExternalStore(subscribeCpuFallback, () => isOnCpu(task));
  const name = choice?.backend === "webgpu" && !fellBack ? choice.adapterLabel : null;
  return { name, probed: choice !== null || fellBack };
}

export { useGpuChoice, useRoformerSupport, useTaskGpu };
