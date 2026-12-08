import { PopActions, PopButton, PopHead, PopText } from "@/ui/pop-layout";
import { ProgressBar } from "@/ui/progress-bar";
import { RunningOn } from "@/ui/running-on";
import type { CpuFallbackTask } from "@/audio/cpu-fallback-notice";

// -- Types --------------------------------------------------------------------

interface ModelProgressProps {
  title: string;
  meta: string;
  pct: number;
  note?: React.ReactNode;
  onCancel: () => void;
  onBack?: () => void;
  /** The task whose model is running, to name the GPU it runs on. */
  device?: CpuFallbackTask;
}

// -- Component ----------------------------------------------------------------

const ModelProgress: React.FC<ModelProgressProps> = ({ title, meta, pct, note, onCancel, onBack, device }) => (
  <>
    <PopHead title={title} meta={meta} onBack={onBack} />
    <ProgressBar percent={pct} label={title} className="h-1.5 mx-2.5 mt-2.5 bg-(--well) shadow-(--well-edge)" />
    {note && <PopText className="mt-2.5">{note}</PopText>}
    {device && <RunningOn task={device} className={note ? "mt-1" : "mt-2.5"} />}
    <PopActions className="mt-4">
      <PopButton onClick={onCancel}>Cancel</PopButton>
    </PopActions>
  </>
);

// -- Exports ------------------------------------------------------------------

export { ModelProgress };
