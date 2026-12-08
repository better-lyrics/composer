import type { CpuFallbackTask } from "@/audio/cpu-fallback-notice";
import { useTaskGpu } from "@/hooks/useGpuChoice";
import { PopText } from "@/ui/pop-layout";

// -- Component ----------------------------------------------------------------

/** Names the GPU a task's model runs on, so a run on the integrated GPU or the CPU is noticed while it runs. */
const RunningOn: React.FC<{ task: CpuFallbackTask; className?: string }> = ({ task, className }) => {
  const { name, probed } = useTaskGpu(task);
  if (!probed) return null;
  return (
    <PopText className={className}>
      {name ? `Running on ${name}.` : "Running on the CPU, so it will take longer."}
    </PopText>
  );
};

// -- Exports ------------------------------------------------------------------

export { RunningOn };
