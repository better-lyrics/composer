import { getModelBaseUrl } from "@/audio/separation/model-registry";
import { baseLanguage, isAlignableLanguage } from "@/domain/alignment/language";

// -- Types --------------------------------------------------------------------

/** What a model's license asks its users to be told, such as weights it's derived from and the license they bind them to. */
interface ModelTerms {
  notice: string;
  /** The full license text. */
  url: string;
}

/** One selectable alignment checkpoint. Every model must share the bundled phone vocabulary. */
interface AlignmentModel {
  id: string;
  label: string;
  modelUrl: string;
  dictionaryUrl: string;
  /** The model's own phones for every language but English (`readers/phone-table.ts`); null for the bundled ones. */
  phonesUrl: string | null;
  approxBytes: number;
  /** The model file's SHA-256 in hex, when the manifest pins one: a download that differs is refused. */
  sha256: string | null;
  /** Base language codes the checkpoint was trained for, such as "en". */
  languages: string[];
  /** Marked in the manifest as the one to use; the picker tags it. */
  recommended: boolean;
  /** Shown with the model wherever it's picked; null when its license asks for nothing. */
  terms: ModelTerms | null;
}

// -- Constants ----------------------------------------------------------------

const MIB = 1024 * 1024;
const SHA256_HEX_LENGTH = 64;

// HubertFA v0.0.7 (Apache-2.0) in fp32, with its two fp32 -> fp16 -> fp32 Cast
// round-trips removed: WebGPU can only run fp16 casts on GPUs with shader-f16,
// and the round-trips only dropped precision. v2 splits the encoder's two
// longest Convs into short dispatches with the same result: an Intel iGPU
// resets the device when another app needs the GPU during a long dispatch.
const BUILTIN_ALIGNMENT_MODEL = {
  id: "hubertfa-v007",
  label: "HubertFA v0.0.7",
  filename: "hubertfa_v007_fp32_webgpu_v2.onnx",
  approxBytes: 396 * MIB,
  languages: ["en", "zh", "ja"],
};
/** The default setting: whichever model the manifest recommends, so a new recommendation reaches everyone who didn't pick one. */
const RECOMMENDED_ALIGNMENT_MODEL = "recommended";
const DICTIONARY_FILENAME = "hubertfa_v007_cmudict.txt";
const DICTIONARY_APPROX_BYTES = 3.3 * MIB;
// A checkpoint that finds lines takes inputs older builds don't send, so those are listed in a second manifest
// that older builds never read; one with its own phone table means other sounds on some rows, so builds that can't
// read the table never see it, in a third. The first manifest that loads is the whole list, and a deployment with
// only an older one keeps working.
const MANIFEST_FILENAMES = ["hubertfa-models-3.json", "hubertfa-models-2.json", "hubertfa-models.json"];
const LOG_PREFIX = "[alignment-models]";

// -- State --------------------------------------------------------------------

let modelsPromise: Promise<AlignmentModel[]> | null = null;

// -- Functions ----------------------------------------------------------------

function builtinModel(baseUrl: string): AlignmentModel {
  return {
    id: BUILTIN_ALIGNMENT_MODEL.id,
    label: BUILTIN_ALIGNMENT_MODEL.label,
    modelUrl: `${baseUrl}/${BUILTIN_ALIGNMENT_MODEL.filename}`,
    dictionaryUrl: `${baseUrl}/${DICTIONARY_FILENAME}`,
    phonesUrl: null,
    approxBytes: BUILTIN_ALIGNMENT_MODEL.approxBytes,
    sha256: null,
    languages: BUILTIN_ALIGNMENT_MODEL.languages,
    recommended: false,
    terms: null,
  };
}

// A model whose license asks for a notice isn't listed without one, so terms
// that can't be read throw and drop the entry.
function parseTerms(raw: unknown, manifestUrl: string): ModelTerms | null {
  if (raw === undefined) return null;
  const { notice, url } = (raw ?? {}) as Record<string, unknown>;
  if (typeof notice !== "string" || !notice.trim() || typeof url !== "string" || !url.trim()) {
    throw new Error("terms need a notice and a url");
  }
  return { notice: notice.trim(), url: new URL(url, manifestUrl).href };
}

// The base language of a code ("en_US" -> "en"), or null for one Intl can't
// name: the picker names languages with Intl.DisplayNames, which throws on those.
function canonicalBase(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const base = code.trim().replaceAll("_", "-").split("-")[0].toLowerCase();
  try {
    return Intl.getCanonicalLocales(base)[0] ?? null;
  } catch (err) {
    console.warn(`${LOG_PREFIX} skipping language code ${JSON.stringify(code)}`, err);
    return null;
  }
}

// A checkpoint that lists no readable language keeps the base model's. Listed
// languages auto-align can't run are dropped, so a model never claims them.
function parseLanguages(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return fallback;
  const listed = raw.map(canonicalBase).filter((code): code is string => code !== null);
  if (listed.length === 0) return fallback;
  return [...new Set(listed.filter(isAlignableLanguage).map((code) => baseLanguage(code) ?? code))];
}

function parseEntry(raw: unknown, manifestUrl: string, fallback: AlignmentModel): AlignmentModel | null {
  if (!raw || typeof raw !== "object") return null;
  const { id, label, model, dictionary, phones, sizeMb, sha256, languages, recommended, terms } = raw as Record<
    string,
    unknown
  >;
  if (typeof id !== "string" || !id || typeof model !== "string" || !model) return null;
  if (id === RECOMMENDED_ALIGNMENT_MODEL) {
    console.warn(`${LOG_PREFIX} skipping manifest entry ${id}: that id is reserved for following the recommendation`);
    return null;
  }
  try {
    return {
      id,
      label: typeof label === "string" && label ? label : id,
      modelUrl: new URL(model, manifestUrl).href,
      dictionaryUrl: typeof dictionary === "string" ? new URL(dictionary, manifestUrl).href : fallback.dictionaryUrl,
      phonesUrl: typeof phones === "string" && phones ? new URL(phones, manifestUrl).href : null,
      approxBytes: typeof sizeMb === "number" && sizeMb > 0 ? sizeMb * MIB : fallback.approxBytes,
      sha256: typeof sha256 === "string" && sha256.length === SHA256_HEX_LENGTH ? sha256.toLowerCase() : null,
      languages: parseLanguages(languages, fallback.languages),
      recommended: recommended === true,
      terms: parseTerms(terms, manifestUrl),
    };
  } catch (err) {
    console.warn(`${LOG_PREFIX} skipping manifest entry ${id}: bad URL or terms`, err);
    return null;
  }
}

// Relative paths resolve against the manifest, so a manifest can sit next to
// its checkpoints anywhere. The built-in model is always first and wins its id.
function parseAlignmentManifest(json: unknown, manifestUrl: string, baseUrl: string): AlignmentModel[] {
  const builtin = builtinModel(baseUrl);
  const entries = (json as { models?: unknown } | null)?.models;
  const models = [builtin];
  if (!Array.isArray(entries)) return models;
  for (const raw of entries) {
    const model = parseEntry(raw, manifestUrl, builtin);
    if (model && !models.some((m) => m.id === model.id)) models.push(model);
  }
  return models;
}

function getManifestUrls(baseUrl: string): string[] {
  const override = import.meta.env.VITE_ALIGNMENT_MODEL_MANIFEST_URL;
  if (typeof override === "string" && override.trim()) return [override.trim()];
  return MANIFEST_FILENAMES.map((name) => `${baseUrl}/${name}`);
}

// No manifest is the normal case for a deployment: only the built-in model. A host may answer a missing file
// with something other than a 404 (a 403, or a page that isn't JSON), so any failure moves on to the next one.
async function fetchModels(baseUrl: string): Promise<AlignmentModel[]> {
  for (const url of getManifestUrls(baseUrl)) {
    try {
      // The models host caches everything at the edge; the manifest must stay fresh.
      const response = await fetch(url, { cache: "no-store" });
      if (response.status === 404) continue;
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return parseAlignmentManifest(await response.json(), url, baseUrl);
    } catch (err) {
      console.warn(`${LOG_PREFIX} could not load ${url}`, err);
    }
  }
  return [builtinModel(baseUrl)];
}

/** Every selectable model, fetched once per page load. Empty when model hosting isn't configured. */
function loadAlignmentModels(): Promise<AlignmentModel[]> {
  const baseUrl = getModelBaseUrl();
  if (!baseUrl) return Promise.resolve([]);
  modelsPromise ??= fetchModels(baseUrl);
  return modelsPromise;
}

/** The model a setting means: the recommended one, the one picked by hand, or the built-in one when neither exists. */
function pickAlignmentModel(models: readonly AlignmentModel[], id: string): AlignmentModel | null {
  const wanted =
    id === RECOMMENDED_ALIGNMENT_MODEL ? models.find((m) => m.recommended) : models.find((m) => m.id === id);
  return wanted ?? models[0] ?? null;
}

async function resolveAlignmentModel(id: string): Promise<AlignmentModel | null> {
  return pickAlignmentModel(await loadAlignmentModels(), id);
}

// -- Exports ------------------------------------------------------------------

export {
  BUILTIN_ALIGNMENT_MODEL,
  DICTIONARY_APPROX_BYTES,
  loadAlignmentModels,
  RECOMMENDED_ALIGNMENT_MODEL,
  parseAlignmentManifest,
  pickAlignmentModel,
  resolveAlignmentModel,
};
export type { AlignmentModel, ModelTerms };
