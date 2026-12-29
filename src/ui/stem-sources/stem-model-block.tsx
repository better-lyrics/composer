import { IconAdjustmentsHorizontal } from "@tabler/icons-react";
import { VOCAL_MODEL_APPROX_BYTES } from "@/audio/separation/model-registry";
import type { SeparationError, UnloadingModel } from "@/audio/separation/types";
import { STEM_SLOTS, type StemSlot } from "@/domain/stems/stem-slot";
import { useRoformerSupport } from "@/hooks/useGpuChoice";
import { useSeparationStore } from "@/stores/separation";
import { useSettingsStore, type VocalModelVariant } from "@/stores/settings";
import { useUIStore } from "@/stores/ui";
import { Button } from "@/ui/button";
import { IconButton } from "@/ui/icon-button";
import { ModelErrorNotice } from "@/ui/model-error-notice";
import { ModelProgress } from "@/ui/model-progress";
import { VOCAL_MODEL_LABELS } from "@/ui/settings/vocal-model-setting";
import { STEM_LABELS } from "@/ui/stem-labels";
import { separationErrorCopy } from "@/ui/stem-sources/separation-error-copy";
import { formatMegabytesOf, formatWholeMegabytes } from "@/utils/format-file-size";
import { percent } from "@/utils/percent";

// -- Constants ----------------------------------------------------------------

const UNLOADING_COPY: Record<UnloadingModel, { title: string; next: string }> = {
  alignment: { title: "Unloading the alignment model…", next: "high quality vocals" },
  roformer: { title: "Unloading high quality vocals…", next: "the standard vocal model" },
};

function stemNames(slots: readonly StemSlot[]): string {
  return slots.map((slot) => STEM_LABELS[slot].toLowerCase()).join(" and ");
}

// -- Components ---------------------------------------------------------------

const Separator: React.FC = () => <div className="h-px my-2.5 bg-(--divider)" />;

const ModelError: React.FC<{ error: SeparationError }> = ({ error }) => {
  const { retry, dismissError } = useSeparationStore.getState();
  return (
    <ModelErrorNotice
      {...separationErrorCopy(error.code)}
      message={error.message}
      onDismiss={dismissError}
      onRetry={() => void retry()}
      className="-mx-1.5"
    />
  );
};

// The stem popover still insets 14px; -mx-2 brings the progress to the pop layout's 6px.
const StemProgress: React.FC<{ downloading: boolean; fills: string; approxBytes: number }> = ({
  downloading,
  fills,
  approxBytes,
}) => {
  const progress = useSeparationStore((s) => s.progress);
  const unloadingModel = useSeparationStore((s) => s.unloadingModel);
  const keepsImported = useSeparationStore((s) => STEM_SLOTS.some((slot) => s.stemOrigins[slot] === "imported"));
  const pct = percent(progress.loaded, progress.total);
  const onCancel = () => useSeparationStore.getState().cancel();
  if (downloading && unloadingModel) {
    const { title, next } = UNLOADING_COPY[unloadingModel];
    return (
      <div className="-mx-2">
        <ModelProgress
          title={title}
          meta=""
          pct={0}
          note={`It frees GPU memory for ${next}, which loads next.`}
          onCancel={onCancel}
        />
      </div>
    );
  }
  return (
    <div className="-mx-2">
      <ModelProgress
        title={downloading ? "Downloading model…" : fills ? `Separating ${fills}…` : "Separating…"}
        meta={downloading ? formatMegabytesOf(progress.loaded, progress.total || approxBytes) : `${pct}%`}
        pct={pct}
        note={keepsImported && "Your imported stems stay as they are."}
        device={downloading ? undefined : "separation"}
        onCancel={onCancel}
      />
    </div>
  );
};

const ChooseModelButton: React.FC = () => (
  <IconButton
    label="Choose the vocal model"
    icon={<IconAdjustmentsHorizontal className="size-4" />}
    variant="ghost"
    onClick={() => useUIStore.getState().openSettings({ target: { setting: "vocalModelVariant" } })}
  />
);

const StemModelChoice: React.FC<{ variant: VocalModelVariant; emptySlots: StemSlot[] }> = ({ variant, emptySlots }) => {
  const modelCached = useSeparationStore((s) => s.modelCached);
  const stemsModel = useSeparationStore((s) => s.stemsModel);
  const support = useRoformerSupport();
  const approxBytes = VOCAL_MODEL_APPROX_BYTES[variant];
  const current = stemsModel && VOCAL_MODEL_LABELS[stemsModel];
  const complete = emptySlots.length === 0;
  if (complete && !current) return null;
  const selected = VOCAL_MODEL_LABELS[variant];
  const canSeparate = !complete || stemsModel !== variant;
  const unsupported = variant === "roformer" && support?.supported === false;
  const title = canSeparate ? `Separate with ${selected}` : `Separated with ${selected}`;
  const detail = current ? `Current stems use ${current}.` : `Makes the ${stemNames(emptySlots)} from this song.`;

  return (
    <>
      <Separator />
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-medium text-composer-text">{title}</p>
          {canSeparate && (
            <p className="mt-0.5 text-xs leading-[1.45] text-(--muted) text-pretty">
              {unsupported ? support.reason : detail}
              {!unsupported && !modelCached && ` Needs a one-time ${formatWholeMegabytes(approxBytes)} download.`}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <ChooseModelButton />
          {canSeparate && !unsupported && (
            <Button
              size="sm"
              variant={emptySlots.length === STEM_SLOTS.length ? "primary" : "secondary"}
              onClick={() => void useSeparationStore.getState().separate()}
            >
              Separate
            </Button>
          )}
        </div>
      </div>
    </>
  );
};

const StemModelBlock: React.FC = () => {
  const hostingConfigured = useSeparationStore((s) => s.hostingConfigured);
  const status = useSeparationStore((s) => s.status);
  const error = useSeparationStore((s) => s.error);
  const stemUrls = useSeparationStore((s) => s.stemUrls);
  const variant = useSettingsStore((s) => s.vocalModelVariant);
  if (!hostingConfigured) return null;
  if (status === "error" && error) {
    return (
      <>
        <Separator />
        <ModelError error={error} />
      </>
    );
  }

  const emptySlots = STEM_SLOTS.filter((slot) => stemUrls[slot] === undefined);
  if (status === "downloading" || status === "processing") {
    return (
      <>
        <Separator />
        <StemProgress
          downloading={status === "downloading"}
          fills={stemNames(emptySlots)}
          approxBytes={VOCAL_MODEL_APPROX_BYTES[variant]}
        />
      </>
    );
  }
  return <StemModelChoice variant={variant} emptySlots={emptySlots} />;
};

export { StemModelBlock };
