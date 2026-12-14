import { MAIN_ORIGIN, onPreview } from "@/lib/preview-storage/origins";
import { BRIDGE, type StorageRequest, type StorageResults } from "@/lib/preview-storage/protocol";

let frame: Window | null | undefined;

const subscribers = new Set<() => void>();

function subscribeStorageFrame(listener: () => void) {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

function storageConnection() {
  if (frame) return "connected";
  return frame === undefined && onPreview() ? "connecting" : "unavailable";
}

function setStorageFrame(target: Window | null | undefined): void {
  frame = target;
  for (const notify of subscribers) notify();
}

function send(request: StorageRequest, port: MessagePort): void {
  const message = { bridge: BRIDGE, request };
  if (typeof document === "undefined") {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(message, [port]);
  } else if (frame) {
    frame.postMessage(message, MAIN_ORIGIN, [port]);
  } else {
    port.postMessage(request.kind === "model" ? { result: null } : { error: "Preview storage is disconnected" });
    port.close();
  }
}

// The worker owns the reply port, so large models go straight from the iframe to the worker.
function forwardModelRequests(worker: Worker): void {
  if (!onPreview()) return;
  worker.addEventListener("message", (event) => {
    if (event.data?.bridge !== BRIDGE || event.data.request?.kind !== "model" || !event.ports[0]) return;
    event.stopImmediatePropagation();
    send(event.data.request, event.ports[0]);
  });
}

function storageRequest<T extends StorageRequest>(
  request: T,
  signal?: AbortSignal,
  progress?: (loaded: number, total: number) => void,
): Promise<StorageResults[T["kind"]]> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const { port1, port2 } = new MessageChannel();
    const timeout = request.kind === "model" && request.action === "has" ? 10000 : 90000;
    let timer: ReturnType<typeof setTimeout>;
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      port1.close();
    };
    const abort = () => {
      port1.postMessage("cancel");
      finish();
      reject(signal?.reason ?? new Error("Composer storage timed out"));
    };
    signal?.addEventListener("abort", abort, { once: true });
    timer = setTimeout(abort, timeout);
    port1.onmessage = ({ data: reply }) => {
      if (reply.progress) {
        clearTimeout(timer);
        timer = setTimeout(abort, timeout);
        progress?.(reply.loaded, reply.total);
        return;
      }
      finish();
      if (reply.error) reject(new Error(reply.error));
      else resolve(reply.result);
    };
    try {
      send(request, port2);
    } catch (error) {
      finish();
      reject(error);
    }
  });
}

export { forwardModelRequests, setStorageFrame, storageConnection, storageRequest, subscribeStorageFrame };
