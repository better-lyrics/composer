// The R2 filenames change with the weights so cached downloads can keep their original URLs.
const DICHROIC_MODELS = {
  "dichroic-4x": {
    filename: "dichroic_4x_v1.tflite",
    approxBytes: 17_904_344,
    sha256: "2270f6f55c21eceaf5f03f91fa2a7e95d18dc8c0c36de4d86e7f142313189bb4",
  },
  "dichroic-2x": {
    filename: "dichroic_2x_v1.tflite",
    approxBytes: 58_383_804,
    sha256: "960ff5769259bb93366a7d0d18875f9c953e7cdc312547d739460bfe8114b596",
  },
} as const;

type DichroicVariant = keyof typeof DICHROIC_MODELS;

function isDichroicVariant(variant: string): variant is DichroicVariant {
  return Object.hasOwn(DICHROIC_MODELS, variant);
}

export { DICHROIC_MODELS, isDichroicVariant };
export type { DichroicVariant };
