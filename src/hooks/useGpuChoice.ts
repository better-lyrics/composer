import { probeGpu } from "@/audio/gpu-probe";
import type { BackendChoice } from "@/audio/separation/backend-selection";
import { type RoformerSupport, roformerSupport } from "@/audio/separation/roformer/availability";
import { useEffect, useState } from "react";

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

export { useGpuChoice, useRoformerSupport };
