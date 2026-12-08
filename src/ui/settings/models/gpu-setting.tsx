import { useGpuChoice } from "@/hooks/useGpuChoice";
import { SettingRowLayout } from "@/ui/settings/setting-row-layout";
import { SettingText } from "@/ui/settings/setting-text";

// -- Component ----------------------------------------------------------------

// Browsers can pick the integrated GPU on a laptop with two, and a slow run is the only other sign of it.
const GpuSetting: React.FC = () => {
  const choice = useGpuChoice();
  const name = choice ? (choice.backend === "webgpu" ? choice.adapterLabel : "CPU") : "Checking…";
  return (
    <SettingRowLayout>
      <SettingText
        id="gpu"
        description={choice?.backend === "wasm" ? `Models run on the CPU because ${choice.reason}.` : undefined}
      />
      <span className="max-w-[24ch] truncate text-sm text-composer-text" title={name}>
        {name}
      </span>
    </SettingRowLayout>
  );
};

// -- Exports ------------------------------------------------------------------

export { GpuSetting };
