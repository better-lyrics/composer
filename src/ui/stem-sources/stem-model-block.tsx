import { VOCAL_MODEL_APPROX_BYTES } from "@/audio/separation/model-registry";
import type { SeparationError, UnloadingModel } from "@/audio/separation/types";
import { STEM_SLOTS } from "@/domain/stems/stem-slot";
import { useRoformerSupport } from "@/hooks/useGpuChoice";
import { useSeparationStore } from "@/stores/separation";
import { useSettingsStore } from "@/stores/settings";
import { Button } from "@/ui/button";
import { ModelErrorNotice } from "@/ui/model-error-notice";
import { ModelProgress } from "@/ui/model-progress";
import { STEM_LABELS } from "@/ui/stem-labels";
import { separationErrorCopy } from "@/ui/stem-sources/separation-error-copy";
import { formatMegabytesOf, formatWholeMegabytes } from "@/utils/format-file-size";
import { percent } from "@/utils/percent";

// -- Constants ----------------------------------------------------------------

const UNLOADING_COPY: Record<UnloadingModel, { title: string; next: string }> = {
  alignment: { title: "Unloading the alignment model…", next: "high quality vocals" },
  roformer: { title: "Unloading high quality vocals…", next: "the standard vocal model" },
};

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

// The RoFormer is much slower on a weak GPU, so the offer says so before it runs.
function separateCopy(fills: string, highQuality: boolean, fromOtherModel: boolean): string {
  if (fromOtherModel)
    return "These stems are from the standard vocal model. High quality vocals take much longer on weaker GPUs.";
  return `Makes the ${fills} from this song.${highQuality ? " High quality vocals take much longer on weaker GPUs." : ""}`;
}

const StemModelBlock: React.FC = () => {
  const status = useSeparationStore((s) => s.status);
  const error = useSeparationStore((s) => s.error);
  const stemUrls = useSeparationStore((s) => s.stemUrls);
  const modelCached = useSeparationStore((s) => s.modelCached);
  const hostingConfigured = useSeparationStore((s) => s.hostingConfigured);
  const fromOtherModel = useSeparationStore((s) => s.stemsFromOtherModel);
  const variant = useSettingsStore((s) => s.vocalModelVariant);
  const support = useRoformerSupport();
  const approxBytes = VOCAL_MODEL_APPROX_BYTES[variant];

  const emptySlots = STEM_SLOTS.filter((slot) => stemUrls[slot] === undefined);
  const fills = emptySlots.map((slot) => STEM_LABELS[slot].toLowerCase()).join(" and ");
  if (!hostingConfigured) return null;

  if (status === "error" && error) {
    return (
      <>
        <Separator />
        <ModelError error={error} />
      </>
    );
  }

  if (status === "downloading" || status === "processing") {
    return (
      <>
        <Separator />
        <StemProgress downloading={status === "downloading"} fills={fills} approxBytes={approxBytes} />
      </>
    );
  }
  // The upgrade from another model's stems is offered only where the RoFormer can run.
  if (emptySlots.length === 0 && !(fromOtherModel && support?.supported)) return null;

  return (
    <>
      <Separator />
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-medium text-composer-text">
            {variant === "roformer" ? "Separate with high quality vocals" : "Separate with the vocal model"}
          </p>
          <p className="mt-0.5 text-xs leading-[1.45] text-(--muted) text-pretty">
            {separateCopy(fills, variant === "roformer", fromOtherModel)}
            {!modelCached && ` Needs a one-time ${formatWholeMegabytes(approxBytes)} download.`}
          </p>
        </div>
        <Button
          size="sm"
          variant={emptySlots.length === STEM_SLOTS.length ? "primary" : "secondary"}
          className="shrink-0"
          onClick={() => void useSeparationStore.getState().separate()}
        >
          Separate
        </Button>
      </div>
    </>
  );
};

// -- Exports ------------------------------------------------------------------

export { StemModelBlock };
