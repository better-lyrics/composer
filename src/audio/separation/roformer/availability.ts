import { probeGpu } from "@/audio/gpu-probe";
import type { BackendChoice } from "@/audio/separation/backend-selection";

// -- Types --------------------------------------------------------------------

type RoformerSupport = { supported: true } | { supported: false; reason: string };

// -- Functions ----------------------------------------------------------------

// Only an fp16 build fits in browser GPU memory, and WASM would take hours, so the model needs WebGPU with shader-f16.
function roformerSupport(choice: BackendChoice): RoformerSupport {
  if (choice.backend !== "webgpu")
    return { supported: false, reason: "Needs WebGPU, which this browser can't use here." };
  if (!choice.hasShaderF16) return { supported: false, reason: "Needs a GPU with WebGPU shader-f16." };
  return { supported: true };
}

/** Whether this browser and GPU can run the model, probed once per page load. */
function probeRoformerSupport(): Promise<RoformerSupport> {
  return probeGpu().then(roformerSupport);
}

// -- Exports ------------------------------------------------------------------

export { probeRoformerSupport, roformerSupport };
export type { RoformerSupport };
