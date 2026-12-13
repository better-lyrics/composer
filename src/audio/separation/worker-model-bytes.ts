import { type CachedModel, fetchAndCacheModel, hasCachedModel, readCachedModel } from "@/audio/separation/model-cache";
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
  const cancelHandlers = new Set<() => void>();
  return {
    async load(model) {
      if (await hasCachedModel(model)) {
        const cached = await readCachedModel(model);
        if (!cached) {
          post({ type: "error", code: "fetch-failed", message: "Model cache hit but read failed." });
          return null;
        }
        post({ type: "init-progress", loaded: cached.byteLength, total: cached.byteLength });
        return cached;
      }
      const ac = new AbortController();
      const onCancel = () => ac.abort();
      cancelHandlers.add(onCancel);
      try {
        return await fetchAndCacheModel(model, ac.signal, (loaded, total) => {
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
        cancelHandlers.delete(onCancel);
      }
    },
    cancel() {
      for (const handler of cancelHandlers) handler();
    },
  };
}

// -- Exports ------------------------------------------------------------------

export { createModelBytesLoader };
