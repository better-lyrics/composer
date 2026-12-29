import type { CachedModel } from "@/audio/separation/model-cache";

// Only weights come from Hugging Face. Pin both the revision and the contents of each download.
const DICHROIC_MODELS = {
  "dichroic-4x": {
    url: "https://huggingface.co/KTibow/Voc_FT_4x/resolve/2b0bfc3052c7b0b4132ca16b93c995414c02e633/model.tflite",
    approxBytes: 17_904_344,
    sha256: "2270f6f55c21eceaf5f03f91fa2a7e95d18dc8c0c36de4d86e7f142313189bb4",
  },
  "dichroic-2x": {
    url: "https://huggingface.co/KTibow/Voc_FT_2x/resolve/4f13302ae1a9f822d0b8c5d053239e9f0674c6eb/model.tflite",
    approxBytes: 58_383_804,
    sha256: "960ff5769259bb93366a7d0d18875f9c953e7cdc312547d739460bfe8114b596",
  },
} satisfies Record<string, CachedModel>;

type DichroicVariant = keyof typeof DICHROIC_MODELS;

function isDichroicVariant(variant: string): variant is DichroicVariant {
  return Object.hasOwn(DICHROIC_MODELS, variant);
}

export { DICHROIC_MODELS, isDichroicVariant };
export type { DichroicVariant };
