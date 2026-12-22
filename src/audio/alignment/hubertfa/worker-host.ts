import type { AlignmentAssets } from "@/audio/alignment/hubertfa/model-registry";
import type {
  AlignOutcome,
  InboundMessage,
  LineRequest,
  OutboundMessage,
} from "@/audio/alignment/hubertfa/worker-protocol";
import { noticeCpuFallback, resetCpuFallback } from "@/audio/cpu-fallback-notice";
import { endWorkerCleanly } from "@/audio/end-worker";
import type { Backend } from "@/audio/ort-runtime";
import type { WordInterval } from "@/domain/alignment/words";
import { forwardModelRequests } from "@/lib/preview-storage/client";

// -- Types --------------------------------------------------------------------

interface Pending {
  resolve: (msg: OutboundMessage) => void;
  reject: (err: Error) => void;
  onProgress?: (loaded: number, total: number) => void;
}

// -- Constants ----------------------------------------------------------------

// The download can take minutes, so init fails only when the worker goes quiet
// this long, which is what a hung session create looks like.
const INIT_INACTIVITY_TIMEOUT_MS = 120_000;

// -- Functions ----------------------------------------------------------------

function workerError(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

// -- Host ---------------------------------------------------------------------

// One request at a time: the store aligns lines in order and awaits each.
class AlignmentWorker {
  private worker: Worker | null = null;
  private pending: Pending | null = null;
  private initTimer: ReturnType<typeof setTimeout> | null = null;

  private ensureWorker(): Worker {
    if (!this.worker) {
      const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      forwardModelRequests(worker);
      // A worker that was let go can still be shutting down; nothing it sends concerns the current one.
      const current = () => this.worker === worker;
      worker.addEventListener("error", (ev) => {
        if (current())
          this.fail(workerError(`Alignment worker crashed: ${ev.message || "unknown error"}`, "worker-error"));
      });
      worker.addEventListener("messageerror", () => {
        if (current()) this.fail(workerError("Alignment worker sent an unreadable message.", "worker-messageerror"));
      });
      worker.addEventListener("message", (ev: MessageEvent<OutboundMessage>) => current() && this.onMessage(ev.data));
      this.worker = worker;
    }
    return this.worker;
  }

  private onMessage(msg: OutboundMessage) {
    if (msg.type === "cpu-fallback") {
      noticeCpuFallback("alignment", msg.reason);
      return;
    }
    const pending = this.pending;
    if (!pending || msg.type === "shut-down") return;
    if (msg.type === "init-progress") {
      this.armInitTimeout();
      pending.onProgress?.(msg.loaded, msg.total);
      return;
    }
    this.settle();
    if (msg.type === "cancelled") pending.reject(new DOMException("Cancelled", "AbortError"));
    else if (msg.type === "error") pending.reject(workerError(msg.message, msg.code));
    else pending.resolve(msg);
  }

  private armInitTimeout() {
    if (this.initTimer) clearTimeout(this.initTimer);
    this.initTimer = setTimeout(
      () => this.fail(workerError("Alignment model initialisation stopped responding.", "init-timeout")),
      INIT_INACTIVITY_TIMEOUT_MS,
    );
  }

  private settle() {
    if (this.initTimer) clearTimeout(this.initTimer);
    this.initTimer = null;
    this.pending = null;
  }

  // After a crash or hang the worker's state is unknown, so start over.
  private fail(err: Error) {
    const pending = this.pending;
    this.dispose();
    pending?.reject(err);
  }

  private request(message: InboundMessage, transfer: Transferable[] = [], onProgress?: Pending["onProgress"]) {
    if (this.pending) return Promise.reject(workerError("Alignment worker is busy.", "busy"));
    return new Promise<OutboundMessage>((resolve, reject) => {
      this.pending = { resolve, reject, onProgress };
      this.ensureWorker().postMessage(message, transfer);
    });
  }

  async init(
    assets: AlignmentAssets,
    onProgress?: (loaded: number, total: number) => void,
    japanese = false,
  ): Promise<{ backend: Backend; findsLines: boolean }> {
    resetCpuFallback("alignment");
    const promise = this.request({ type: "init", assets, japanese }, [], onProgress);
    this.armInitTimeout();
    const msg = await promise;
    if (msg.type !== "init-done") throw workerError("Unexpected reply to init.", "protocol");
    return { backend: msg.backend, findsLines: msg.findsLines };
  }

  async align(request: LineRequest, anchor: string[] | null): Promise<AlignOutcome> {
    const msg = await this.send({ type: "align", ...request, anchor });
    if (msg.type !== "align-done") throw workerError("Unexpected reply to align.", "protocol");
    return msg.outcome;
  }

  /** Where the line's phones are in the samples, in seconds from the first; null when the model can't tell. */
  async locate(request: LineRequest): Promise<WordInterval | null> {
    const msg = await this.send({ type: "locate", ...request });
    if (msg.type !== "locate-done") throw workerError("Unexpected reply to locate.", "protocol");
    return msg.bounds;
  }

  // Copies the samples so the transfer doesn't detach the caller's view of the song.
  private send(message: Extract<InboundMessage, { samples: Float32Array }>) {
    const samples = new Float32Array(message.samples);
    return this.request({ ...message, samples }, [samples.buffer]);
  }

  cancel(): void {
    this.worker?.postMessage({ type: "cancel" } satisfies InboundMessage);
  }

  dispose(): void {
    void this.shutDown();
  }

  /** Ends the worker once it has freed its GPU (see `endWorkerCleanly`). A request in flight gets no answer. */
  shutDown(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    this.settle();
    return worker ? endWorkerCleanly(worker) : Promise.resolve();
  }
}

// -- Exports ------------------------------------------------------------------

export { AlignmentWorker };
