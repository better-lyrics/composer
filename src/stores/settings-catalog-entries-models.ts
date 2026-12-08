import type { SettingEntry } from "@/stores/settings-catalog";

// -- Catalog ------------------------------------------------------------------

const MODELS_CATALOG_ENTRIES = {
  gpu: {
    section: "models",
    label: "GPU",
    description:
      "The graphics card the models run on. If your computer has two and this names the built-in one, often Intel, set your browser to High performance in your system's graphics settings and restart it.",
    keywords: ["webgpu", "graphics", "adapter", "integrated", "discrete", "dedicated", "igpu", "dgpu", "nvidia", "amd"],
  },
  vocalModelFiles: {
    section: "models",
    group: "Vocal separation",
    label: "Vocal model files",
    description: "Downloaded the first time you separate vocals.",
    keywords: ["htdemucs", "download", "disk"],
  },
  vocalModelVariant: {
    section: "models",
    group: "Vocal separation",
    label: "Vocal model",
    description:
      "fp16 is half the size and faster. Without WebGPU shader-f16, fp32 runs instead. High quality vocals use Mel-Band RoFormer: cleaner stems, but slower, especially on weaker GPUs.",
    keywords: ["fp16", "fp32", "stems", "separation", "precision", "roformer", "mel-band", "high quality"],
    settingKey: "vocalModelVariant",
  },
  autoSeparateOnImport: {
    section: "models",
    group: "Vocal separation",
    label: "Separate vocals on import",
    description: "Runs the vocal model each time you load a new song.",
    keywords: ["stems", "isolate", "auto-separate", "automatically"],
    settingKey: "autoSeparateOnImport",
  },
  alignmentModelFiles: {
    section: "models",
    group: "Auto-align",
    label: "Alignment model files",
    description: "Downloaded the first time you auto-align.",
    keywords: ["hubertfa", "dictionary", "download", "disk"],
  },
  alignmentModelId: {
    section: "models",
    group: "Auto-align",
    label: "Alignment model",
    description: "The model that times each word. Recommended follows the newest tested model.",
    keywords: ["hubertfa", "auto-align", "forced alignment", "checkpoint", "manifest"],
    settingKey: "alignmentModelId",
  },
  keepAlignmentModelLoaded: {
    section: "models",
    group: "Auto-align",
    label: "Keep alignment model loaded",
    description:
      "Aligning one line starts at once, and splitting a word times its syllables from the audio. Uses about 400 MB of memory.",
    keywords: ["hubertfa", "auto-align", "memory", "gpu", "unload"],
    settingKey: "keepAlignmentModelLoaded",
  },
  smoothAlignedWords: {
    section: "models",
    group: "Auto-align",
    label: "Smooth auto-aligned words",
    description:
      "Auto-align ends a word where the next begins when the gap between them is under 0.1 seconds. Longer pauses are kept.",
    keywords: ["smoothing", "gaps", "auto-align", "syllables", "flicker", "pause"],
    settingKey: "smoothAlignedWords",
  },
  beatModelFiles: {
    section: "models",
    group: "Beat detection",
    label: "Beat model files",
    description: "Downloaded the first time you detect beats.",
    keywords: ["beat this", "download", "disk"],
  },
} as const satisfies Record<string, SettingEntry>;

// -- Exports ------------------------------------------------------------------

export { MODELS_CATALOG_ENTRIES };
