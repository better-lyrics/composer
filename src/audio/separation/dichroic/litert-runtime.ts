/// <reference lib="webworker" />
import { watchGpuDeviceErrors } from "@/audio/gpu-device-errors";
import { describeError, log } from "@/audio/separation/worker-log";
import {
  type CompiledModel,
  Tensor,
  getWebGpuDevice,
  loadAndCompile,
  loadLiteRt,
  supportsFeature,
} from "@litertjs/core";

declare const self: DedicatedWorkerGlobalScope & {
  ModuleFactory?: unknown;
  Module?: { locateFile(path: string): string };
};

// -- Types --------------------------------------------------------------------

type LiteRtBackend = "webgpu" | "wasm";

interface LiteRtModel {
  backend: LiteRtBackend;
  /** Runs one input on the model and returns its first output, read back to the CPU. */
  run(input: Float32Array, shape: number[]): Promise<Float32Array>;
  delete(): void;
}

// -- Constants ----------------------------------------------------------------

// Like ORT's (ort-runtime.ts), the WASM must match the bundled JS version exactly.
const WASM_DIR = `https://cdn.jsdelivr.net/npm/@litertjs/core@${__LITERT_VERSION__}/wasm/`;

// -- State --------------------------------------------------------------------

let loading: Promise<void> | null = null;

// -- Functions ----------------------------------------------------------------

// LiteRT.js runs its Emscripten glue with importScripts, which a module worker doesn't have. The glue is a classic
// script that declares ModuleFactory, so it runs here as one and its factory is left where importScripts would have
// put it; LiteRT's own loader then only has to call it.
async function loadRuntime(): Promise<void> {
  watchGpuDeviceErrors();
  const file = (await supportsFeature("relaxedSimd")) ? "litert_wasm_internal.js" : "litert_wasm_compat_internal.js";
  const response = await fetch(WASM_DIR + file);
  if (!response.ok) throw new Error(`LiteRT runtime fetch failed (${response.status} ${response.statusText})`);
  const glue = await response.text();
  self.ModuleFactory = new Function(`${glue}\nreturn ModuleFactory;`)();
  self.Module = { locateFile: (path) => WASM_DIR + path };
  const importScripts = self.importScripts;
  self.importScripts = () => {};
  try {
    await loadLiteRt(WASM_DIR + file);
  } finally {
    self.importScripts = importScripts;
  }
}

function ensureRuntime(): Promise<void> {
  loading ??= loadRuntime().catch((err: unknown) => {
    loading = null;
    throw err;
  });
  return loading;
}

function wrap(compiled: CompiledModel, backend: LiteRtBackend): LiteRtModel {
  return {
    backend,
    async run(input, shape) {
      const tensor = new Tensor(input, shape);
      let outputs: Tensor[] = [];
      try {
        outputs = await compiled.run(tensor);
        const first = outputs[0];
        if (!first) throw new Error("The vocal model returned no output.");
        const onCpu = backend === "wasm" ? first : await first.moveTo("wasm");
        try {
          return (onCpu.toTypedArray() as Float32Array).slice();
        } finally {
          if (onCpu !== first) onCpu.delete();
        }
      } finally {
        tensor.delete();
        for (const output of outputs) if (!output.deleted) output.delete();
      }
    },
    delete: () => compiled.delete(),
  };
}

/** Compiles a .tflite for WebGPU (fp16 where the GPU has shader-f16) or for the CPU through XNNPACK. */
async function compileLiteRtModel(bytes: Uint8Array, backend: LiteRtBackend, fp16: boolean): Promise<LiteRtModel> {
  await ensureRuntime();
  const compiled = await loadAndCompile(
    bytes,
    backend === "webgpu"
      ? { accelerator: "webgpu", gpuOptions: { precision: fp16 ? "fp16" : "fp32" } }
      : { accelerator: "wasm", cpuOptions: { numThreads: 1 } },
  );
  return wrap(compiled, backend);
}

// See releaseWebGpu in ort-runtime.ts: the GPU finishes, the model is freed, then the device is destroyed.
async function releaseLiteRt(model: LiteRtModel | null): Promise<void> {
  try {
    const device = loading ? getWebGpuDevice() : null;
    await device?.queue.onSubmittedWorkDone();
    model?.delete();
    if (!device) return;
    await device.queue.onSubmittedWorkDone();
    device.destroy();
    await device.lost;
  } catch (err) {
    log(`couldn't release LiteRT cleanly before the worker ends (${describeError(err)})`);
  }
}

// -- Exports ------------------------------------------------------------------

export { compileLiteRtModel, releaseLiteRt };
export type { LiteRtModel };
