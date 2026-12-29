/// <reference lib="webworker" />
import type { DichroicVariant } from "@/audio/separation/dichroic/models";
import type { SeparationInbound } from "@/audio/separation/worker-protocol";

declare const self: DedicatedWorkerGlobalScope;

// LiteRT loads classic scripts with importScripts. Emscripten starts its pthreads at this same URL.
if (self.name === "em-pthread") {
  self.importScripts(`${__LITERT_PATH__}litert_wasm_threaded_internal.js`);
} else {
  const worker = import("./worker");
  self.onmessage = async (event: MessageEvent<SeparationInbound<DichroicVariant>>) => {
    try {
      (await worker).handleMessage(event.data);
    } catch (error) {
      if (event.data.type === "shutdown") self.postMessage({ type: "shut-down" });
      else self.postMessage({ type: "error", code: "worker-error", message: String(error) });
    }
  };
}
