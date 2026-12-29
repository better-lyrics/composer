import { VOCAL_MODEL_APPROX_BYTES, getModelBaseUrl } from "@/audio/separation/model-registry";
import type { RoformerSupport } from "@/audio/separation/roformer/availability";
import { roformerTerms } from "@/audio/separation/roformer/model-parts";
import { releaseIdleRoformer } from "@/audio/separation/shared-separation-worker";
import { useRoformerSupport } from "@/hooks/useGpuChoice";
import { useSeparationStore } from "@/stores/separation";
import { settingEntry } from "@/stores/settings-catalog";
import { type VocalModelVariant, useSettingsStore } from "@/stores/settings";
import { ModelTermsHint, ModelTermsInfo } from "@/ui/model-terms-info";
import { OptionLabel, Select, type SelectOption } from "@/ui/select";
import { SettingRowLayout } from "@/ui/settings/setting-row-layout";
import { SettingText } from "@/ui/settings/setting-text";
import { formatWholeMegabytes } from "@/utils/format-file-size";

// -- Constants -----------------------------------------------------------------

const VOCAL_MODEL_LABELS: Record<VocalModelVariant, string> = {
  "dichroic-4x": "Dichroic 4x",
  "dichroic-2x": "Dichroic 2x",
  roformer: "Mel-Band RoFormer",
  fp16: "HTDemucs",
  fp32: "HTDemucs fp32",
};

function option(value: VocalModelVariant, detail: string, badge?: string): SelectOption {
  return {
    value,
    label: VOCAL_MODEL_LABELS[value],
    detail: `${formatWholeMegabytes(VOCAL_MODEL_APPROX_BYTES[value])} · ${detail}`,
    badge,
  };
}

// WebGPU time relative to 4x on Intel Gen 9, excluding model loading.
function vocalModelOptions(support: RoformerSupport | null): SelectOption[] {
  const highQuality = option("roformer", "High quality · ~23× as long as 4x on Intel Gen 9");
  return [
    option("dichroic-4x", "Fastest separation", "Default"),
    option("dichroic-2x", "Better quality · ~1.5× as long as 4x"),
    support?.supported === false
      ? { ...highQuality, disabled: true, detail: `High quality · ${support.reason}` }
      : highQuality,
    { ...option("fp16", "Uses fp32 without WebGPU shader-f16"), group: "Legacy" },
    { ...option("fp32", "Full precision"), group: "Legacy" },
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
    // Reuse the selected model’s stems when the song already has them.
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
