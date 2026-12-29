import { describeError } from "@/audio/separation/worker-log";
import type { CpuFallbackMessage } from "@/audio/cpu-fallback-notice";
import type { ShutdownReply, ShutdownRequest } from "@/audio/end-worker";

// -- Types --------------------------------------------------------------------

/** What the host sends a vocal model worker; every model's worker answers the same messages. */
type SeparationInbound<Variant extends string> =
  | { type: "init"; variant: Variant; forceWasm?: boolean; profile?: boolean }
  | { type: "process"; channels: Float32Array[]; totalFrames: number }
  | { type: "cancel" }
  | ShutdownRequest;

type SeparationOutbound =
  | { type: "init-progress"; loaded: number; total: number }
  | { type: "init-done" }
  | { type: "process-progress"; processed: number; total: number }
  | { type: "process-done"; vocals: Float32Array[]; numChannels: number; totalFrames: number }
  | { type: "cancelled" }
  | { type: "error"; code: string; message: string }
  | CpuFallbackMessage
  | ShutdownReply;

// Cancel interrupts a download or a chunk. Shutdown must wait for the GPU call it interrupted.
function separationHandler<Variant extends string>(handlers: {
  init: (variant: Variant, forceWasm?: boolean, profile?: boolean) => Promise<void>;
  process: (channels: Float32Array[], totalFrames: number) => Promise<void>;
  cancel: () => void;
  shutdown: () => Promise<void>;
  post: (message: SeparationOutbound) => void;
}) {
  let pending = Promise.resolve();
  return (msg: SeparationInbound<Variant>) => {
    if (msg.type === "cancel") {
      handlers.cancel();
      return;
    }
    pending = pending
      .then(() => {
        if (msg.type === "shutdown") return handlers.shutdown();
        if (msg.type === "init") return handlers.init(msg.variant, msg.forceWasm, msg.profile);
        return handlers.process(msg.channels, msg.totalFrames);
      })
      .catch((error: unknown) => handlers.post({ type: "error", code: "ort-failed", message: describeError(error) }));
  };
}

export { separationHandler };
export type { SeparationInbound, SeparationOutbound };
