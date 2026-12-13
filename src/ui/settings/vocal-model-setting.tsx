import { DICHROIC_VARIANTS, type DichroicVariant } from "@/audio/separation/dichroic/models";
import { VOCAL_MODEL_APPROX_BYTES, getModelBaseUrl } from "@/audio/separation/model-registry";
import type { RoformerSupport } from "@/audio/separation/roformer/availability";
import { roformerTerms } from "@/audio/separation/roformer/model-parts";
import { releaseIdleRoformer } from "@/audio/separation/shared-separation-worker";
import { useRoformerSupport } from "@/hooks/useGpuChoice";
import { useSeparationStore } from "@/stores/separation";
import { settingEntry } from "@/stores/settings-catalog";
import { DEFAULTS, type VocalModelVariant, useSettingsStore } from "@/stores/settings";
import { ModelTermsHint, ModelTermsInfo } from "@/ui/model-terms-info";
import { OptionLabel, Select, type SelectOption } from "@/ui/select";
import { SettingRowLayout } from "@/ui/settings/setting-row-layout";
import { SettingText } from "@/ui/settings/setting-text";
import { formatWholeMegabytes } from "@/utils/format-file-size";

// -- Constants -----------------------------------------------------------------

const VOCAL_MODEL_LABELS: Record<VocalModelVariant, string> = {
  "dichroic-5x": "Dichroic 5x",
  "dichroic-4x": "Dichroic 4x",
  "dichroic-3x": "Dichroic 3x",
  "dichroic-2x": "Dichroic 2x",
  "voc-ft": "Voc_FT",
  roformer: "High quality vocals",
  fp16: "HTDemucs",
  fp32: "HTDemucs fp32",
};

// Measured in Composer on a Radeon Vega 8 iGPU (Ryzen 5 3501U): a 3.5-minute song, WebGPU, model cached.
const DICHROIC_SPEED: Record<DichroicVariant, string> = {
  "dichroic-5x": "Fastest: ~12 s a song on a Radeon Vega 8 iGPU",
  "dichroic-4x": "~18 s a song on a Radeon Vega 8 iGPU",
  "dichroic-3x": "~21 s a song on a Radeon Vega 8 iGPU",
  "dichroic-2x": "~30 s a song on a Radeon Vega 8 iGPU",
  "voc-ft": "The original, cleanest of these: ~44 s a song on a Radeon Vega 8 iGPU",
};

// Measured on a laptop RTX 4070: about 70 s for a 3.5-minute song.
const ROFORMER_SPEED = "Slower: ~1 min a song on an RTX 4070, longer on weaker GPUs";

// -- Helpers -------------------------------------------------------------------

function sized(variant: VocalModelVariant, detail: string): string {
  return `${formatWholeMegabytes(VOCAL_MODEL_APPROX_BYTES[variant])} · ${detail}`;
}

function vocalModelOptions(support: RoformerSupport | null): SelectOption[] {
  return [
    ...DICHROIC_VARIANTS.map((variant) => ({
      value: variant,
      label: VOCAL_MODEL_LABELS[variant],
      group: "Dichroic",
      badge: variant === DEFAULTS.vocalModelVariant ? "Recommended" : undefined,
      detail: sized(variant, DICHROIC_SPEED[variant]),
    })),
    {
      value: "roformer",
      label: VOCAL_MODEL_LABELS.roformer,
      group: "Other models",
      disabled: support?.supported === false,
      detail: support?.supported === false ? support.reason : sized("roformer", ROFORMER_SPEED),
    },
    {
      value: "fp16",
      label: VOCAL_MODEL_LABELS.fp16,
      group: "Other models",
      detail: sized("fp16", "Uses fp32 without WebGPU shader-f16"),
    },
    {
      value: "fp32",
      label: VOCAL_MODEL_LABELS.fp32,
      group: "Other models",
      detail: sized("fp32", "Full precision"),
    },
  ];
}

// -- Components ----------------------------------------------------------------

const VocalModelSetting: React.FC = () => {
  const value = useSettingsStore((s) => s.vocalModelVariant);
  const set = useSettingsStore((s) => s.set);
  const support = useRoformerSupport();
  const baseUrl = getModelBaseUrl();
  const terms = baseUrl ? roformerTerms(baseUrl) : null;

  const onChange = (next: string) => {
    if (next === value) return;
    set("vocalModelVariant", next as VocalModelVariant);
    // The open song's stems are looked up again, so stems from the other model are offered an upgrade.
    void useSeparationStore.getState().refreshForCurrentSource();
    // The RoFormer keeps its sessions for the next song; picking another model frees them.
    if (value === "roformer") void releaseIdleRoformer();
  };

  return (
    <SettingRowLayout>
      <SettingText id="vocalModelVariant" />
      <span className="flex items-center gap-1">
        {value === "roformer" && terms && <ModelTermsInfo terms={terms} />}
        <Select
          aria-label={settingEntry("vocalModelVariant").label}
          value={value}
          onChange={onChange}
          options={vocalModelOptions(support)}
          renderOption={(option) => (
            <span className="flex flex-1 items-center gap-3 min-w-0">
              <OptionLabel option={option} />
              {option.value === "roformer" && terms && <ModelTermsHint terms={terms} />}
            </span>
          )}
        />
      </span>
    </SettingRowLayout>
  );
};

// -- Exports -------------------------------------------------------------------

export { VOCAL_MODEL_LABELS, VocalModelSetting };
