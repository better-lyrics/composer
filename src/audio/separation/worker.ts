/// <reference lib="webworker" />
import { answerShutdown } from "@/audio/end-worker";
import { gpuFailureReason } from "@/audio/gpu-device-errors";
import { openModelSession } from "@/audio/open-model-session";
import { type Backend, type Ort, type OrtSession, createSession } from "@/audio/ort-runtime";
import { chooseBackend, runnableVariant } from "@/audio/separation/backend-selection";
import { runChunkPipeline } from "@/audio/separation/chunk-pipeline";
import { type Chunk, chunkCount, stitchChunks } from "@/audio/separation/chunker";
import { denormalizeDemucsOutput, normalizeForDemucs } from "@/audio/separation/demucs-postprocess";
import { readCachedModel } from "@/audio/separation/model-cache";
import { type HtdemucsVariant, type ModelDescriptor, getModelDescriptor } from "@/audio/separation/model-registry";
import { describeError, log } from "@/audio/separation/worker-log";
import { createModelBytesLoader } from "@/audio/separation/worker-model-bytes";
import type { SeparationInbound, SeparationOutbound } from "@/audio/separation/worker-protocol";

declare const self: DedicatedWorkerGlobalScope;

type InboundMessage = SeparationInbound<HtdemucsVariant>;
type OutboundMessage = SeparationOutbound;

let ort: Ort | null = null;
let session: OrtSession | null = null;
let activeBackend: Backend = "wasm";
let adapterHasTimestampQuery: boolean | null = null;
let cancelled = false;
let profileGpu = false;
let loadedModel: ModelDescriptor | null = null;

function post(message: OutboundMessage, transfer?: Transferable[]) {
  self.postMessage(message, transfer ?? []);
}

function onCpuFallback(reason: string) {
  log(`moving to WASM (CPU): ${reason}`);
  post({ type: "cpu-fallback", reason });
}

const modelLoader = createModelBytesLoader(post, () => cancelled);

async function handleInit(variant: HtdemucsVariant, forceWasm?: boolean, profile?: boolean) {
  cancelled = false;
  profileGpu = profile ?? false;

  // Pick the backend before the download so a variant it can't run is swapped for fp32 first.
  const choice = await chooseBackend(forceWasm);
  if (choice.backend === "webgpu") log(`using WebGPU (${choice.adapterLabel})`);
  const runnable = runnableVariant(variant, choice);
  if (runnable.fallbackReason) log(runnable.fallbackReason);
  const chosen = getModelDescriptor(runnable.variant);
  if (!chosen) {
    post({ type: "error", code: "no-base-url", message: "VITE_VOCAL_MODEL_BASE_URL is not configured." });
    return;
  }
  let descriptor = chosen;
  const modelBytes = await modelLoader.load(descriptor);
  if (!modelBytes) return;

  // The fp16 build loaded for the GPU is slow on the CPU, so a move there swaps it for fp32.
  const cpuModel = async () => {
    const onWasm = runnableVariant(descriptor.variant, { backend: "wasm", reason: "WebGPU fallback" });
    if (onWasm.variant === descriptor.variant) return modelBytes;
    log(onWasm.fallbackReason);
    descriptor = getModelDescriptor(onWasm.variant) ?? descriptor;
    return modelLoader.load(descriptor);
  };
  try {
    adapterHasTimestampQuery = choice.backend === "webgpu" ? choice.hasTimestampQuery : null;
    const opened = await openModelSession(choice, modelBytes, { profile: profileGpu, onCpuFallback, cpuModel });
    if (!opened) return;
    ({ runtime: ort, session, backend: activeBackend } = opened);
    loadedModel = descriptor;
    post({ type: "init-done" });
  } catch (err) {
    log("init failed:", err);
    post({ type: "error", code: "ort-failed", message: describeError(err) });
  }
}

// Resolves null when cancelled; each await is a point where a cancel can arrive. This keeps the loaded
// model even if it is fp16: switching to fp32 here would mean a download in the middle of the run.
async function recreateSessionOnWasm(
  gpuSession: OrtSession,
  runtime: Ort,
  gpuError: unknown,
): Promise<OrtSession | null> {
  const modelBytes = loadedModel && (await readCachedModel(loadedModel));
  if (!modelBytes) throw gpuError;
  await gpuSession.release?.().catch((err: unknown) => log("releasing the WebGPU session failed:", err));
  session = null;
  if (cancelled) return null;
  activeBackend = "wasm";
  const wasmSession = await createSession(runtime, modelBytes, "wasm");
  if (!cancelled) return wasmSession;
  await wasmSession.release?.().catch((err: unknown) => log("releasing the WASM session failed:", err));
  return null;
}

async function handleProcess(channels: Float32Array[], totalFrames: number) {
  if (!session || !ort) {
    post({ type: "error", code: "ort-failed", message: "Session not initialized." });
    return;
  }
  if (channels.length !== 2) {
    post({
      type: "error",
      code: "ort-failed",
      message: `HTDemucs requires stereo input (got ${channels.length} channels).`,
    });
    return;
  }
  cancelled = false;
  const totalChunks = chunkCount(totalFrames);
  log(`processing ${totalChunks} chunks on ${activeBackend}`);
  const normalized = normalizeForDemucs(channels, totalFrames);

  const separate = (activeSession: OrtSession, runtime: Ort) =>
    runChunkPipeline({
      session: activeSession,
      runtime,
      channels: normalized.channels,
      totalChunks,
      backend: activeBackend,
      profileGpu,
      adapterHasTimestampQuery,
      isCancelled: () => cancelled,
      onProgress: (processed, total) => post({ type: "process-progress", processed, total }),
    });

  let vocalChunks: Chunk[];
  try {
    let result: Awaited<ReturnType<typeof runChunkPipeline>>;
    try {
      result = await separate(session, ort);
    } catch (err) {
      if (activeBackend === "wasm") throw err;
      if (cancelled) {
        result = { status: "cancelled" };
      } else {
        // A GPU without enough memory for the model fails inside run(), after the session was created.
        onCpuFallback(gpuFailureReason("WebGPU failed while separating", err));
        session = await recreateSessionOnWasm(session, ort, err);
        result = session ? await separate(session, ort) : { status: "cancelled" };
      }
    }
    if (result.status === "cancelled") {
      post({ type: "cancelled" });
      return;
    }
    vocalChunks = result.chunks;
  } catch (err) {
    if (cancelled) {
      post({ type: "cancelled" });
      return;
    }
    log("processing failed:", err);
    post({ type: "error", code: "ort-failed", message: describeError(err) });
    return;
  }

  const stitched = denormalizeDemucsOutput(stitchChunks(vocalChunks, totalFrames, channels.length), normalized);

  // Drop GPU/CPU resources tied to the model session before we hand the result
  // back. The host ends the worker right after process-done, but releasing the
  // session explicitly also covers the keep-worker-alive case and helps the
  // WebGPU EP flush its buffer pool.
  try {
    await session?.release?.();
  } catch {}
  session = null;

  const transfers: Transferable[] = stitched.map((c) => c.buffer);
  post(
    {
      type: "process-done",
      vocals: stitched,
      numChannels: channels.length,
      totalFrames,
    },
    transfers,
  );
}

self.addEventListener("message", (ev: MessageEvent<InboundMessage>) => {
  const msg = ev.data;
  if (msg.type === "init") {
    handleInit(msg.variant, msg.forceWasm, msg.profile);
  } else if (msg.type === "process") {
    handleProcess(msg.channels, msg.totalFrames);
  } else if (msg.type === "cancel") {
    cancelled = true;
    modelLoader.cancel();
  } else if (msg.type === "shutdown") {
    void answerShutdown(ort, [session], post);
  }
});
