/// <reference lib="webworker" />
import { INPUT_SHAPE } from "@/audio/separation/dichroic/spectral";
import { wasmThreads } from "@/audio/wasm-threads";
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
  Module?: { pthreadPoolSize: number; locateFile(path: string): string };
};

// -- Types --------------------------------------------------------------------

type LiteRtBackend = "webgpu" | "wasm";

interface LiteRtModel {
  backend: LiteRtBackend;
  /** Runs one input on the model and returns its first output, read back to the CPU. */
  run(input: Float32Array): Promise<Float32Array>;
  delete(): void;
}

let loading: Promise<number> | null = null;

async function loadRuntime(): Promise<number> {
  watchGpuDeviceErrors();
  const count = wasmThreads();
  const threaded = count > 1 && (await supportsFeature("relaxedSimd")) && (await supportsFeature("threads"));
  const directory = new URL(__LITERT_PATH__, self.location.origin);
  self.Module = { pthreadPoolSize: count, locateFile: (name) => new URL(name, directory).href };
  await loadLiteRt(directory.href, { threads: threaded });
  return threaded ? count : 1;
}

function wrap(compiled: CompiledModel, backend: LiteRtBackend): LiteRtModel {
  return {
    backend,
    async run(input) {
      const tensor = new Tensor(input, INPUT_SHAPE);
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
  loading ??= loadRuntime();
  const numThreads = await loading;
  const compiled = await loadAndCompile(
    bytes,
    backend === "webgpu"
      ? { accelerator: "webgpu", cpuOptions: { numThreads }, gpuOptions: { precision: fp16 ? "fp16" : "fp32" } }
      : { accelerator: "wasm", cpuOptions: { numThreads } },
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
