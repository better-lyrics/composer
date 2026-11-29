import { gpuFailureReason } from "@/audio/gpu-device-errors";
import { type Backend, type Ort, type OrtSession, createSession, loadOrt } from "@/audio/ort-runtime";
import type { BackendChoice } from "@/audio/separation/backend-selection";
import { describeError } from "@/audio/separation/worker-log";

// -- Types --------------------------------------------------------------------

interface OpenedModel {
  runtime: Ort;
  session: OrtSession;
  backend: Backend;
}

interface OpenOptions {
  profile?: boolean;
  /** Hears why a model that would run on the GPU is opening on the CPU instead. */
  onCpuFallback: (reason: string) => void;
  /** The model to open on the CPU when it isn't the GPU's build; null ends the open, after saying why. */
  cpuModel?: () => Promise<ArrayBuffer | null>;
}

// -- Functions ----------------------------------------------------------------

/** Opens the model on the backend `choice` picked, moving to the CPU when WebGPU can't load it. */
async function openModelSession(
  choice: BackendChoice,
  modelBytes: ArrayBuffer,
  options: OpenOptions,
): Promise<OpenedModel | null> {
  const profile = options.profile ?? false;
  let runtime: Ort | null = null;
  if (choice.backend === "webgpu") {
    try {
      runtime = await loadOrt("webgpu", profile);
      return { runtime, session: await createSession(runtime, modelBytes, "webgpu"), backend: "webgpu" };
    } catch (err) {
      const reason = runtime
        ? gpuFailureReason("WebGPU couldn't load the model", err)
        : `the WebGPU runtime failed to load (${describeError(err)})`;
      options.onCpuFallback(reason);
    }
  } else if (!choice.requested) {
    options.onCpuFallback(choice.reason);
  }
  const cpuBytes = options.cpuModel ? await options.cpuModel() : modelBytes;
  if (!cpuBytes) return null;
  // The WebGPU build of ORT also runs on the CPU, so a runtime that loaded is reused rather than loading a second.
  runtime ??= await loadOrt("wasm", profile);
  return { runtime, session: await createSession(runtime, cpuBytes, "wasm"), backend: "wasm" };
}

// -- Exports ------------------------------------------------------------------

export { openModelSession };
