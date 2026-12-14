import { BEAT_MODEL } from "@/audio/beat/beat-model";
import { MODEL_CACHE_NAME } from "@/audio/separation/model-cache";
import {
  type HtdemucsVariant,
  RETIRED_VOCAL_MODEL_FILENAMES,
  VOCAL_MODEL_FILENAMES,
} from "@/audio/separation/model-registry";
import { ROFORMER_FILE_NAMES } from "@/audio/separation/roformer/model-parts";
import {
  groupModelFiles,
  type KnownModelUrls,
  type ModelFile,
  type ModelKind,
  modelFileName,
} from "@/domain/models/model-files";
import { storageRequest } from "@/lib/preview-storage/client";
import { LOG_PREFIX } from "@/lib/preview-storage/protocol";
import { notifyStorageSignal } from "@/lib/storage-signals";
import { useAlignmentStore } from "@/stores/alignment";
import { useBeatDetectionStore } from "@/stores/beat-detection";
import { useSeparationStore } from "@/stores/separation";
import type { VocalModelVariant } from "@/stores/settings";

// -- Errors -------------------------------------------------------------------

class ModelInUseError extends Error {
  constructor(kind: ModelKind) {
    super(`The ${kind} model is downloading or running`);
    this.name = "ModelInUseError";
  }
}

// -- Helpers ------------------------------------------------------------------

function knownModelUrls(): KnownModelUrls {
  return {
    vocalFileNames: [...Object.values(VOCAL_MODEL_FILENAMES), ...RETIRED_VOCAL_MODEL_FILENAMES, ...ROFORMER_FILE_NAMES],
    beatUrl: BEAT_MODEL.url,
  };
}

function vocalVariantOfFile(url: string): VocalModelVariant | undefined {
  const name = modelFileName(url);
  if (ROFORMER_FILE_NAMES.includes(name)) return "roformer";
  return (Object.keys(VOCAL_MODEL_FILENAMES) as HtdemucsVariant[]).find(
    (variant) => VOCAL_MODEL_FILENAMES[variant] === name,
  );
}

// -- Reads --------------------------------------------------------------------

async function listModelFiles(): Promise<ModelFile[]> {
  if (typeof caches === "undefined") return [];
  const cache = await caches.open(MODEL_CACHE_NAME);
  const requests = await cache.keys();
  return Promise.all(
    requests.map(async (request) => {
      const blob = await (await cache.match(request))?.blob();
      return { url: request.url, bytes: blob?.size ?? 0 };
    }),
  );
}

// A model held in memory is not busy: deleting its cache entry does not unload it.
function modelKindBusy(kind: ModelKind): boolean {
  if (kind === "vocal") {
    const { status } = useSeparationStore.getState();
    return status === "downloading" || status === "processing";
  }
  if (kind === "alignment") {
    const { status } = useAlignmentStore.getState();
    return status === "downloading" || status === "running";
  }
  const { status } = useBeatDetectionStore.getState();
  return status === "downloading" || status === "detecting";
}

// -- Writes -------------------------------------------------------------------

async function sharePreviewModel(cache: Cache, request: Request): Promise<void> {
  const url = request.url;
  if ((await storageRequest({ kind: "model", action: "offer", url })) !== true) return;
  const file = await (await cache.match(request))?.blob();
  if (file && !(await storageRequest({ kind: "model", action: "store", url, file })))
    console.warn(LOG_PREFIX, "model remains local", url);
}

async function sharePreviewModels(): Promise<void> {
  if (typeof caches === "undefined") return;
  const cache = await caches.open(MODEL_CACHE_NAME);
  for (const request of await cache.keys()) {
    try {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- checksum verification can hold hundreds of MB per model in memory
      await sharePreviewModel(cache, request);
    } catch (error) {
      console.warn(LOG_PREFIX, "could not share cached model", error);
    }
  }
}

async function removeModelFiles(kind: ModelKind, onlyUrls?: readonly string[]): Promise<void> {
  if (modelKindBusy(kind)) throw new ModelInUseError(kind);
  if (typeof caches === "undefined") return;
  const wanted = onlyUrls ? new Set(onlyUrls) : null;
  const files = groupModelFiles(await listModelFiles(), knownModelUrls())[kind].filter(
    (file) => !wanted || wanted.has(file.url),
  );
  if (files.length === 0) return;
  const cache = await caches.open(MODEL_CACHE_NAME);
  if (modelKindBusy(kind)) throw new ModelInUseError(kind);
  await Promise.all(files.map((file) => cache.delete(file.url)));
  notifyStorageSignal("media-removed");
  await Promise.all([
    useSeparationStore.getState().refreshModelCacheStatus(),
    useAlignmentStore.getState().refreshModelCached(),
  ]);
}

// -- Exports ------------------------------------------------------------------

export {
  knownModelUrls,
  listModelFiles,
  ModelInUseError,
  modelKindBusy,
  removeModelFiles,
  sharePreviewModels,
  vocalVariantOfFile,
};
