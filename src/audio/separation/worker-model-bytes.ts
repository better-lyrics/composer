import { type CachedModel, fetchAndCacheModel, readCachedModel } from "@/audio/separation/model-cache";
import type { SeparationOutbound } from "@/audio/separation/worker-protocol";

// -- Types --------------------------------------------------------------------

interface ModelBytesLoader {
  /** The model's bytes, from the cache or downloaded with progress; null once it has posted the error or the cancellation. */
  load(model: CachedModel): Promise<ArrayBuffer | null>;
  /** Stops a download in flight. */
  cancel(): void;
}

// -- Functions ----------------------------------------------------------------

function createModelBytesLoader(
  post: (message: SeparationOutbound) => void,
  isCancelled: () => boolean,
): ModelBytesLoader {
  let download: AbortController | null = null;
  return {
    async load(model) {
      const controller = new AbortController();
      download = controller;
      try {
        const cached = await readCachedModel(model);
        if (isCancelled() || controller.signal.aborted) throw new DOMException("Cancelled", "AbortError");
        if (cached) {
          post({ type: "init-progress", loaded: cached.byteLength, total: cached.byteLength });
          return cached;
        }
        return await fetchAndCacheModel(model, controller.signal, (loaded, total) => {
          post({ type: "init-progress", loaded, total });
        });
      } catch (err) {
        if (isCancelled() || (err as Error)?.name === "AbortError") {
          post({ type: "cancelled" });
        } else {
          const code =
            (err as { code?: unknown }).code === "integrity-mismatch" ? "integrity-mismatch" : "fetch-failed";
          post({ type: "error", code, message: (err as Error).message });
        }
        return null;
      } finally {
        if (download === controller) download = null;
      }
    },
    cancel() {
      download?.abort();
    },
  };
}

// -- Exports ------------------------------------------------------------------

export { createModelBytesLoader };
