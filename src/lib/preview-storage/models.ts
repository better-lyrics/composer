import { loadAlignmentModels } from "@/audio/alignment/hubertfa/model-manifest";
import { getAlignmentAssets } from "@/audio/alignment/hubertfa/model-registry";
import { BEAT_MODEL } from "@/audio/beat/beat-model";
import {
  type CachedModel,
  fetchAndCacheModel,
  hasCachedModel,
  readCachedModel,
  verifyAndCache,
} from "@/audio/separation/model-cache";
import { vocalModelFiles } from "@/audio/separation/model-registry";
import type { ModelBackup, ModelRequest } from "@/lib/preview-storage/protocol";

async function trustedModel(url: string): Promise<CachedModel | undefined> {
  if (url === BEAT_MODEL.url) return BEAT_MODEL;
  for (const variant of ["fp16", "fp32", "roformer"] as const) {
    const file = vocalModelFiles(variant)?.find((asset) => asset.url === url);
    if (file) return file;
  }
  for (const model of await loadAlignmentModels()) {
    const assets = getAlignmentAssets(model);
    if (!assets) continue;
    const file = [assets.model, assets.dictionary, assets.phones, ...Object.values(assets.japaneseDictionary)].find(
      (asset) => asset?.url === url,
    );
    if (file) return file;
  }
  return undefined;
}

// The main build chooses both the download URL and checksum.
async function handleModelRequest(request: ModelRequest | ModelBackup, port: MessagePort) {
  const controller = new AbortController();
  port.onmessage = () => controller.abort();
  const model = await trustedModel(request.url);
  if (!model) return null;
  if (request.action === "offer") return !(await hasCachedModel(model));
  if (request.action === "store") {
    if (!(request.file instanceof Blob) || !request.file.size) return false;
    if (!(await hasCachedModel(model))) await verifyAndCache(model, request.file);
    return hasCachedModel(model);
  }
  if (model.sha256 !== request.sha256) return null;
  if (request.action === "has") return hasCachedModel(model);
  if (request.action === "read") return readCachedModel(model);
  if (request.action !== "download") return null;
  return fetchAndCacheModel(model, controller.signal, (loaded, total) =>
    port.postMessage({ progress: true, loaded, total }),
  );
}

export { handleModelRequest };
