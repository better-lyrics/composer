import { describeError } from "@/audio/separation/worker-log";

// -- Types --------------------------------------------------------------------

interface GpuErrorLike {
  message: string;
  constructor: { name: string };
}

interface GpuDeviceLike {
  addEventListener(type: "uncapturederror", listener: (event: { error: GpuErrorLike }) => void): void;
}

interface GpuAdapterClassLike {
  prototype: { requestDevice(this: unknown, descriptor?: unknown): Promise<GpuDeviceLike> };
}

// -- Constants ----------------------------------------------------------------

const ERROR_KINDS: Record<string, string> = {
  GPUOutOfMemoryError: "the GPU ran out of memory",
  GPUValidationError: "WebGPU rejected an operation on the GPU",
  GPUInternalError: "the GPU driver hit an internal error",
};

// -- State --------------------------------------------------------------------

let firstError: string | null = null;
let watching = false;

// -- Functions ----------------------------------------------------------------

// Dawn's message runs on with the call it failed in and a source location; the first line names the failure.
function describeDeviceError(error: GpuErrorLike): string {
  const kind = ERROR_KINDS[error.constructor.name] ?? "the GPU reported an error";
  const detail = error.message.split("\n")[0]?.trim();
  return detail ? `${kind} (${detail})` : kind;
}

// Dawn reports running out of GPU memory, among other device failures, only as an uncaptured device error, which ORT
// writes to the console; the call that fails after it throws without the cause. Every device this worker opens is
// watched, so a move to the CPU can say why.
function watchGpuDeviceErrors(): void {
  const adapterClass = (globalThis as { GPUAdapter?: GpuAdapterClassLike }).GPUAdapter;
  if (watching || !adapterClass) return;
  watching = true;
  const requestDevice = adapterClass.prototype.requestDevice;
  adapterClass.prototype.requestDevice = async function (descriptor) {
    const device = await requestDevice.call(this, descriptor);
    device.addEventListener("uncapturederror", ({ error }) => {
      firstError ??= describeDeviceError(error);
    });
    return device;
  };
}

/** Why a WebGPU step failed: the first device error since the last failure, else `step` and the error it threw. */
function gpuFailureReason(step: string, err: unknown): string {
  const reason = firstError ?? `${step} (${describeError(err)})`;
  firstError = null;
  return reason;
}

// -- Exports ------------------------------------------------------------------

export { gpuFailureReason, watchGpuDeviceErrors };
