import { useGpuChoice } from "@/hooks/useGpuChoice";
import { PopText } from "@/ui/pop-layout";

// -- Component ----------------------------------------------------------------

/** Names the GPU a model runs on, so a run on the integrated GPU is noticed while it runs. */
const RunningOn: React.FC<{ className?: string }> = ({ className }) => {
  const choice = useGpuChoice();
  if (!choice) return null;
  return (
    <PopText className={className}>
      Running on {choice.backend === "webgpu" ? choice.adapterLabel : "the CPU"}.
    </PopText>
  );
};

// -- Exports ------------------------------------------------------------------

export { RunningOn };
