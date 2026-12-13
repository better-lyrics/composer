import type { CachedModel } from "@/audio/separation/model-cache";

// Dichroic: Voc_FT (UVR-MDX-NET) and pruned copies of it distilled back toward it, as LiteRT models.
// https://github.com/KTibow/dichroic. Each is the `model.tflite` of its Hugging Face repo, fetched at a pinned
// revision and checked against its SHA-256. Hugging Face serves them with CORS, so they need no copy in the bucket.

// -- Types --------------------------------------------------------------------

type DichroicVariant = "dichroic-5x" | "dichroic-4x" | "dichroic-3x" | "dichroic-2x" | "voc-ft";

interface DichroicModel {
  /** The Hugging Face repo, KTibow/<repo>. */
  repo: string;
  revision: string;
  bytes: number;
  sha256: string;
  /** STFT bins the model sees: 2048 keeps up to 11.8 kHz, 3072 up to 17.6 kHz. */
  dimF: number;
}

// -- Constants ----------------------------------------------------------------

const DICHROIC_MODELS: Record<DichroicVariant, DichroicModel> = {
  "dichroic-5x": {
    repo: "Voc_FT_5x",
    revision: "bec58c49bf885d097d7c4b0c76971f87d289d4bd",
    bytes: 16_756_184,
    sha256: "fb3072db2c4a475e966f62f9bea8ae6b5b9f4ec7d199be587a0e5c4be6adee78",
    dimF: 1536,
  },
  "dichroic-4x": {
    repo: "Voc_FT_4x",
    revision: "2b0bfc3052c7b0b4132ca16b93c995414c02e633",
    bytes: 17_904_344,
    sha256: "2270f6f55c21eceaf5f03f91fa2a7e95d18dc8c0c36de4d86e7f142313189bb4",
    dimF: 2048,
  },
  "dichroic-3x": {
    repo: "Voc_FT_3x",
    revision: "86085ce48171860f930fc41b46c4576562e08964",
    bytes: 19_576_252,
    sha256: "40cea0bb1ced419f96fcc25f5d72da908308f10c57aee8e3d50750fdc20a31c8",
    dimF: 2048,
  },
  "dichroic-2x": {
    repo: "Voc_FT_2x",
    revision: "4f13302ae1a9f822d0b8c5d053239e9f0674c6eb",
    bytes: 58_383_804,
    sha256: "960ff5769259bb93366a7d0d18875f9c953e7cdc312547d739460bfe8114b596",
    dimF: 2048,
  },
  "voc-ft": {
    repo: "Voc_FT_litert",
    revision: "c88d00f00436f168a45adedfe4fd6ba585b7c497",
    bytes: 66_767_292,
    sha256: "b2ff84d8b841c2eaaf06e13b08d5ef40cf0ee566524601f0e4da38c700eef5fe",
    dimF: 3072,
  },
};

const DICHROIC_VARIANTS = Object.keys(DICHROIC_MODELS) as DichroicVariant[];

// -- Functions ----------------------------------------------------------------

function isDichroicVariant(variant: string): variant is DichroicVariant {
  return variant in DICHROIC_MODELS;
}

function dichroicFile(variant: DichroicVariant): CachedModel {
  const { repo, revision, bytes, sha256 } = DICHROIC_MODELS[variant];
  return { url: `https://huggingface.co/KTibow/${repo}/resolve/${revision}/model.tflite`, approxBytes: bytes, sha256 };
}

// -- Exports ------------------------------------------------------------------

export { DICHROIC_MODELS, DICHROIC_VARIANTS, dichroicFile, isDichroicVariant };
export type { DichroicVariant };
