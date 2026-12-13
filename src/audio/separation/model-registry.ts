import {
  DICHROIC_MODELS,
  type DichroicVariant,
  dichroicFile,
  isDichroicVariant,
} from "@/audio/separation/dichroic/models";
import type { CachedModel } from "@/audio/separation/model-cache";
import { ROFORMER_APPROX_BYTES, roformerParts } from "@/audio/separation/roformer/model-parts";
import type { VocalModelVariant } from "@/stores/settings";

/** The HTDemucs builds. The RoFormer is a chain of graphs (roformer/model-parts.ts), Dichroic runs on LiteRT (dichroic/). */
type HtdemucsVariant = Exclude<VocalModelVariant, "roformer" | DichroicVariant>;

interface ModelDescriptor {
  variant: HtdemucsVariant;
  url: string;
  filename: string;
  approxBytes: number;
}

// Versioned so browsers that cached the old whole-graph fp16 model, which returns NaN on WebGPU, fetch the
// mixed-precision rebuild. Keep in sync with scripts/upload-htdemucs.sh.
const MODEL_FILENAMES: Record<HtdemucsVariant, string> = {
  fp16: "htdemucs_fp16_v2.onnx",
  fp32: "htdemucs_fp32.onnx",
};

// Still in some browsers' model cache, so Settings lists them as vocal files the user can remove.
const RETIRED_VOCAL_MODEL_FILENAMES = ["htdemucs_fp16.onnx"] as const;

const VOCAL_MODEL_APPROX_BYTES: Record<VocalModelVariant, number> = {
  fp16: 85 * 1024 * 1024,
  fp32: 171 * 1024 * 1024,
  roformer: ROFORMER_APPROX_BYTES,
  ...(Object.fromEntries(Object.entries(DICHROIC_MODELS).map(([variant, model]) => [variant, model.bytes])) as Record<
    DichroicVariant,
    number
  >),
};

// Vocal SDR on the same 100 MUSDB18-HQ and ccMixter clips: RoFormer 15.0 dB, Voc_FT 13.5, Dichroic 2x 13.2, 3x 12.7,
// 4x 12.3, 5x 11.6, HTDemucs 11.4. Stems from a cleaner model are kept over separating again with a less clean one.
const VOCAL_MODELS_CLEANEST_FIRST: readonly VocalModelVariant[] = [
  "roformer",
  "voc-ft",
  "dichroic-2x",
  "dichroic-3x",
  "dichroic-4x",
  "dichroic-5x",
  "fp32",
  "fp16",
];

function isCleanerModel(model: VocalModelVariant, than: VocalModelVariant): boolean {
  return VOCAL_MODELS_CLEANEST_FIRST.indexOf(model) < VOCAL_MODELS_CLEANEST_FIRST.indexOf(than);
}

function getBaseUrl(): string | null {
  const raw = import.meta.env.VITE_VOCAL_MODEL_BASE_URL;
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/\/$/, "");
  return trimmed.length > 0 ? trimmed : null;
}

function getModelDescriptor(variant: HtdemucsVariant): ModelDescriptor | null {
  const base = getBaseUrl();
  if (!base) return null;
  const filename = MODEL_FILENAMES[variant];
  const approxBytes = VOCAL_MODEL_APPROX_BYTES[variant];
  return {
    variant,
    url: `${base}/${filename}`,
    filename,
    approxBytes,
  };
}

/** Every file a vocal model downloads, or null when model hosting isn't configured. */
function vocalModelFiles(variant: VocalModelVariant): CachedModel[] | null {
  const base = getBaseUrl();
  if (!base) return null;
  if (variant === "roformer") return roformerParts(base);
  if (isDichroicVariant(variant)) return [dichroicFile(variant)];
  const descriptor = getModelDescriptor(variant);
  return descriptor ? [descriptor] : null;
}

function isModelHostingConfigured(): boolean {
  return getBaseUrl() !== null;
}

export {
  VOCAL_MODELS_CLEANEST_FIRST,
  getBaseUrl as getModelBaseUrl,
  isCleanerModel,
  getModelDescriptor,
  isModelHostingConfigured,
  MODEL_FILENAMES as VOCAL_MODEL_FILENAMES,
  RETIRED_VOCAL_MODEL_FILENAMES,
  VOCAL_MODEL_APPROX_BYTES,
  vocalModelFiles,
};
export type { HtdemucsVariant, ModelDescriptor };
