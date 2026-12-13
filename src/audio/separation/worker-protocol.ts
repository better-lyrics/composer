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

// -- Exports ------------------------------------------------------------------

export type { SeparationInbound, SeparationOutbound };
