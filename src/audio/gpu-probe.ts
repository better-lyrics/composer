import { type BackendChoice, chooseBackend } from "@/audio/separation/backend-selection";

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[gpu-probe]";

// -- State --------------------------------------------------------------------

let choicePromise: Promise<BackendChoice> | null = null;

// -- Functions ----------------------------------------------------------------

// The model workers ask for an adapter with the same options, so the browser hands them this GPU too.
/** Where the models run in this browser: the WebGPU adapter, or the CPU and why. Probed once per page load. */
function probeGpu(): Promise<BackendChoice> {
  choicePromise ??= chooseBackend(false).catch((err: unknown) => {
    console.warn(LOG_PREFIX, "could not probe WebGPU", err);
    return { backend: "wasm", reason: "Composer couldn't check this GPU for WebGPU support" } as const;
  });
  return choicePromise;
}

// -- Exports ------------------------------------------------------------------

export { probeGpu };
