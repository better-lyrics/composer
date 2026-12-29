import {
  type AlignmentModel,
  DICTIONARY_APPROX_BYTES,
  resolveAlignmentModel,
} from "@/audio/alignment/hubertfa/model-manifest";
import { type CachedModel, hasCachedModel } from "@/audio/separation/model-cache";
import { getModelBaseUrl } from "@/audio/separation/model-registry";

// -- Types --------------------------------------------------------------------

interface AlignmentAssets {
  /** The resolved model's manifest id, whatever the setting asked for. */
  id: string;
  model: CachedModel;
  dictionary: CachedModel;
  /** The model's phone table, when it has phones of its own. */
  phones: CachedModel | null;
  /** kuromoji's IPADIC files (gzipped), needed only to read kanji. */
  japaneseDictionary: Record<string, CachedModel>;
  approxBytes: number;
  languages: readonly string[];
}

// -- Constants ----------------------------------------------------------------

const PHONE_TABLE_APPROX_BYTES = 16 * 1024;
const JAPANESE_DICTIONARY_DIR = "kuromoji-ipadic";
const JAPANESE_DICTIONARY_FILES: Record<string, number> = {
  "base.dat.gz": 3956825,
  "cc.dat.gz": 1692067,
  "check.dat.gz": 3111633,
  "tid.dat.gz": 1605820,
  "tid_map.dat.gz": 1485576,
  "tid_pos.dat.gz": 5916009,
  "unk.dat.gz": 10512,
  "unk_char.dat.gz": 306,
  "unk_compat.dat.gz": 338,
  "unk_invoke.dat.gz": 1140,
  "unk_map.dat.gz": 1190,
  "unk_pos.dat.gz": 10540,
};

// -- Functions ----------------------------------------------------------------

// The kanji dictionary is hosted next to the vocal separation model whichever
// alignment model is selected.
function getAlignmentAssets(model: AlignmentModel): AlignmentAssets | null {
  const base = getModelBaseUrl();
  if (!base) return null;
  return {
    id: model.id,
    model: { url: model.modelUrl, approxBytes: model.approxBytes, ...(model.sha256 ? { sha256: model.sha256 } : {}) },
    dictionary: { url: model.dictionaryUrl, approxBytes: DICTIONARY_APPROX_BYTES },
    phones: model.phonesUrl ? { url: model.phonesUrl, approxBytes: PHONE_TABLE_APPROX_BYTES } : null,
    japaneseDictionary: Object.fromEntries(
      Object.entries(JAPANESE_DICTIONARY_FILES).map(([name, approxBytes]) => [
        name,
        { url: `${base}/${JAPANESE_DICTIONARY_DIR}/${name}`, approxBytes },
      ]),
    ),
    approxBytes: model.approxBytes + DICTIONARY_APPROX_BYTES + (model.phonesUrl ? PHONE_TABLE_APPROX_BYTES : 0),
    languages: model.languages,
  };
}

async function resolveAlignmentAssets(modelId: string): Promise<AlignmentAssets | null> {
  const model = await resolveAlignmentModel(modelId);
  return model ? getAlignmentAssets(model) : null;
}

// The kanji dictionary is left out: it's fetched only for Japanese lyrics.
async function areAlignmentAssetsCached(assets: AlignmentAssets | null): Promise<boolean> {
  if (!assets) return false;
  const files = [assets.model, assets.dictionary, ...(assets.phones ? [assets.phones] : [])];
  return (await Promise.all(files.map(hasCachedModel))).every(Boolean);
}

// -- Exports ------------------------------------------------------------------

export type { AlignmentAssets };
export { areAlignmentAssetsCached, getAlignmentAssets, resolveAlignmentAssets };
