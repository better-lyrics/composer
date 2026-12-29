import { noticeCpuFallback, resetCpuFallback } from "@/audio/cpu-fallback-notice";
import { endWorkerCleanly } from "@/audio/end-worker";
import type { ProcessOptions, ProcessResult } from "@/audio/separation/vocal-separator";
import type { SeparationInbound, SeparationOutbound } from "@/audio/separation/worker-protocol";

interface InitOptions<Variant extends string> {
  variant: Variant;
  forceWasm?: boolean;
  onProgress?: (loaded: number, total: number) => void;
}

const LOG_PREFIX = "[separation-host]";

// No fixed init deadline: the download can take minutes, so fail only when the worker goes quiet.
const INIT_INACTIVITY_TIMEOUT_MS = 120_000;

// Opt-in via localStorage["composer.profileSeparation"] = "1": timestamp queries add GPU overhead.
function readProfileFlag(): boolean {
  try {
    return localStorage.getItem("composer.profileSeparation") === "1";
  } catch {
    return false;
  }
}

function workerError(message: string, code: string): Error {
  const err = new Error(message);
  (err as Error & { code?: string }).code = code;
  return err;
}

/** Runs one vocal model's worker (HTDemucs on ORT, Dichroic on LiteRT): they answer the same messages. */
class SeparationWorker<Variant extends string> {
  private worker: Worker | null = null;
  private ending = Promise.resolve();
  private generation = 0;
  private initTimer: ReturnType<typeof setTimeout> | null = null;
  private currentResolve: ((value: unknown) => void) | null = null;
  private currentReject: ((reason: Error) => void) | null = null;
  private currentProgress: ((loaded: number, total: number) => void) | null = null;

  private readonly createWorker: () => Worker;

  constructor(createWorker: () => Worker) {
    this.createWorker = createWorker;
  }

  private ensureWorker(): Worker {
    if (!this.worker) {
      const worker = this.createWorker();
      // A worker that was let go can still be shutting down; nothing it sends concerns the current one.
      const current = () => this.worker === worker;
      worker.addEventListener("error", (ev) => {
        console.error(LOG_PREFIX, "worker error event", ev.message, ev.filename, ev.lineno, ev);
        if (current()) {
          this.failCurrent(workerError(`Separation worker crashed: ${ev.message || "unknown error"}`, "worker-error"));
        }
      });
      worker.addEventListener("messageerror", (ev) => {
        console.error(LOG_PREFIX, "worker messageerror", ev);
        if (current()) {
          this.failCurrent(workerError("Separation worker sent an unreadable message.", "worker-messageerror"));
        }
      });
      worker.addEventListener(
        "message",
        (ev: MessageEvent<SeparationOutbound>) => current() && this.onMessage(ev.data),
      );
      this.worker = worker;
    }
    return this.worker;
  }

  private onMessage(msg: SeparationOutbound) {
    if (msg.type === "shut-down") return;
    if (msg.type === "cpu-fallback") {
      noticeCpuFallback("separation", msg.reason);
      return;
    }
    if (msg.type === "init-progress" || msg.type === "process-progress") {
      const loaded = msg.type === "init-progress" ? msg.loaded : msg.processed;
      if (msg.type === "init-progress" && this.initTimer) this.armInitTimeout();
      this.currentProgress?.(loaded, msg.total);
      return;
    }
    if (msg.type === "init-done") {
      this.currentResolve?.(undefined);
      this.clearCurrent();
      return;
    }
    if (msg.type === "process-done") {
      this.currentResolve?.({ vocals: msg.vocals, numChannels: msg.numChannels, totalFrames: msg.totalFrames });
      this.clearCurrent();
      return;
    }
    if (msg.type === "cancelled") {
      this.failCurrent(new DOMException("Cancelled", "AbortError"));
      return;
    }
    if (msg.type === "error") {
      this.failCurrent(workerError(msg.message, msg.code));
    }
  }

  private armInitTimeout() {
    if (this.initTimer) clearTimeout(this.initTimer);
    this.initTimer = setTimeout(() => {
      this.failCurrent(
        workerError(
          `Vocal model initialisation timed out after ${INIT_INACTIVITY_TIMEOUT_MS / 1000}s with no response from the worker.`,
          "init-timeout",
        ),
      );
    }, INIT_INACTIVITY_TIMEOUT_MS);
  }

  // After a crash or hang the worker state is unknown, so the next call starts from a fresh worker.
  private failCurrent(err: Error) {
    const reject = this.currentReject;
    this.end();
    reject?.(err);
  }

  private clearCurrent() {
    if (this.initTimer) {
      clearTimeout(this.initTimer);
      this.initTimer = null;
    }
    this.currentResolve = null;
    this.currentReject = null;
    this.currentProgress = null;
  }

  private post(message: SeparationInbound<Variant>, transfer?: Transferable[]) {
    this.ensureWorker().postMessage(message, transfer ?? []);
  }

  async init(opts: InitOptions<Variant>): Promise<void> {
    if (this.worker) this.dispose();
    const generation = ++this.generation;
    await this.ending;
    if (generation !== this.generation) throw new DOMException("Cancelled", "AbortError");
    resetCpuFallback("separation");
    await new Promise<unknown>((resolve, reject) => {
      this.currentResolve = resolve;
      this.currentReject = reject;
      this.currentProgress = opts.onProgress ?? null;
      this.armInitTimeout();
      this.post({
        type: "init",
        variant: opts.variant,
        forceWasm: opts.forceWasm,
        profile: readProfileFlag(),
      });
    });
  }

  async process(opts: ProcessOptions): Promise<ProcessResult> {
    const worker = this.ensureWorker();
    try {
      const result = await new Promise<unknown>((resolve, reject) => {
        this.currentResolve = resolve;
        this.currentReject = reject;
        this.currentProgress = opts.onProgress ?? null;
        // Copy each channel into a fresh buffer before transferring. Transferring
        // the original buffers would detach the caller's Float32Arrays (length
        // -> 0), which then breaks any post-processing in the main thread
        // (e.g. computeInstrumental over decoded.channels).
        const copies = opts.channels.map((c) => new Float32Array(c));
        const transfer = copies.map((c) => c.buffer);
        this.post({ type: "process", channels: copies, totalFrames: opts.totalFrames }, transfer);
      });
      return result as ProcessResult;
    } finally {
      // Tear the worker down after every process(), regardless of outcome.
      // ORT's WebGPU backend keeps a GPU buffer pool tied to the worker's
      // WebGPU device; `session.release()` alone doesn't free it. Destroying
      // the device and ending the worker reclaims VRAM. The next separate()
      // call pays a small re-init cost (model bytes come from Cache API, only
      // the decode + GPU upload re-runs).
      if (this.worker === worker) this.end();
      // On failure or cancellation the worker is already detached, but shutdown is still in flight.
      await this.ending;
    }
  }

  cancel(): void {
    this.dispose();
  }

  dispose(): void {
    this.generation++;
    this.currentReject?.(new DOMException("Cancelled", "AbortError"));
    this.end();
  }

  // The worker frees its GPU before it's terminated (see `endWorkerCleanly`); the next call starts a fresh one.
  private end(): void {
    const worker = this.worker;
    this.worker = null;
    this.clearCurrent();
    if (worker) this.ending = endWorkerCleanly(worker);
  }
}

export { SeparationWorker };
