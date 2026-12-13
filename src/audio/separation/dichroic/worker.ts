/// <reference lib="webworker" />
import { gpuFailureReason } from "@/audio/gpu-device-errors";
import { type BackendChoice, chooseBackend } from "@/audio/separation/backend-selection";
import { demixVocals } from "@/audio/separation/dichroic/demix";
import { type LiteRtModel, compileLiteRtModel, releaseLiteRt } from "@/audio/separation/dichroic/litert-runtime";
import { DICHROIC_MODELS, type DichroicVariant, dichroicFile } from "@/audio/separation/dichroic/models";
import { describeError, log } from "@/audio/separation/worker-log";
import { createModelBytesLoader } from "@/audio/separation/worker-model-bytes";
import type { SeparationInbound, SeparationOutbound } from "@/audio/separation/worker-protocol";

declare const self: DedicatedWorkerGlobalScope;

// -- State --------------------------------------------------------------------

let model: LiteRtModel | null = null;
let modelBytes: Uint8Array | null = null;
let dimF = 0;
let cancelled = false;

// -- Functions ----------------------------------------------------------------

function post(message: SeparationOutbound, transfer?: Transferable[]) {
  self.postMessage(message, transfer ?? []);
}

function onCpuFallback(reason: string) {
  log(`moving to the CPU: ${reason}`);
  post({ type: "cpu-fallback", reason });
}

const modelLoader = createModelBytesLoader(post, () => cancelled);

async function compileOnCpu(bytes: Uint8Array): Promise<LiteRtModel> {
  model?.delete();
  model = null;
  return compileLiteRtModel(bytes, "wasm", false);
}

async function compileFor(choice: BackendChoice, bytes: Uint8Array): Promise<LiteRtModel> {
  if (choice.backend === "wasm") {
    if (!choice.requested) onCpuFallback(choice.reason);
    return compileOnCpu(bytes);
  }
  try {
    return await compileLiteRtModel(bytes, "webgpu", choice.hasShaderF16);
  } catch (err) {
    onCpuFallback(gpuFailureReason("WebGPU couldn't load the model", err));
    return compileOnCpu(bytes);
  }
}

async function handleInit(variant: DichroicVariant, forceWasm?: boolean) {
  cancelled = false;
  const choice = await chooseBackend(forceWasm);
  if (choice.backend === "webgpu") log(`using WebGPU (${choice.adapterLabel})`);
  const bytes = await modelLoader.load(dichroicFile(variant));
  if (!bytes) return;
  try {
    modelBytes = new Uint8Array(bytes);
    model = await compileFor(choice, modelBytes);
    dimF = DICHROIC_MODELS[variant].dimF;
    post({ type: "init-done" });
  } catch (err) {
    log("init failed:", err);
    post({ type: "error", code: "ort-failed", message: describeError(err) });
  }
}

function separate(active: LiteRtModel, channels: Float32Array[], totalFrames: number) {
  log(`separating on ${active.backend === "webgpu" ? "WebGPU" : "the CPU"}`);
  return demixVocals({
    channels,
    totalFrames,
    dimF,
    run: (spectrum) => active.run(spectrum, [1, dimF, 512, 4]),
    isCancelled: () => cancelled,
    onProgress: (processed, total) => post({ type: "process-progress", processed, total }),
  });
}

async function handleProcess(channels: Float32Array[], totalFrames: number) {
  if (!model || !modelBytes) {
    post({ type: "error", code: "ort-failed", message: "The vocal model isn't loaded." });
    return;
  }
  if (channels.length !== 2) {
    post({
      type: "error",
      code: "ort-failed",
      message: `Dichroic needs stereo input (got ${channels.length} channels).`,
    });
    return;
  }
  cancelled = false;
  let vocals: Float32Array[] | null;
  try {
    try {
      vocals = await separate(model, channels, totalFrames);
    } catch (err) {
      if (model.backend === "wasm" || cancelled) throw err;
      // A GPU without enough memory for the model can fail inside a run, after it compiled.
      onCpuFallback(gpuFailureReason("WebGPU failed while separating", err));
      model = await compileOnCpu(modelBytes);
      vocals = await separate(model, channels, totalFrames);
    }
  } catch (err) {
    if (cancelled) {
      post({ type: "cancelled" });
      return;
    }
    log("separation failed:", err);
    post({ type: "error", code: "ort-failed", message: describeError(err) });
    return;
  }
  if (!vocals) {
    post({ type: "cancelled" });
    return;
  }
  post(
    { type: "process-done", vocals, numChannels: 2, totalFrames },
    vocals.map((c) => c.buffer),
  );
}

self.addEventListener("message", (ev: MessageEvent<SeparationInbound<DichroicVariant>>) => {
  const msg = ev.data;
  if (msg.type === "init") {
    void handleInit(msg.variant, msg.forceWasm);
  } else if (msg.type === "process") {
    void handleProcess(msg.channels, msg.totalFrames);
  } else if (msg.type === "cancel") {
    cancelled = true;
    modelLoader.cancel();
  } else if (msg.type === "shutdown") {
    void releaseLiteRt(model).then(() => {
      model = null;
      post({ type: "shut-down" });
    });
  }
});
