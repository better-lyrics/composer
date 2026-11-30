import { toast } from "sonner";

// -- Types --------------------------------------------------------------------

type CpuFallbackTask = "separation" | "alignment" | "beats";

/** What a model worker posts when a model that would run on the GPU runs on the CPU. */
interface CpuFallbackMessage {
  type: "cpu-fallback";
  reason: string;
}

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[cpu-fallback]";

const TASK_NAMES: Record<CpuFallbackTask, string> = {
  separation: "Vocal separation",
  alignment: "Auto-align",
  beats: "Beat detection",
};

// -- State --------------------------------------------------------------------

// A browser without WebGPU gives the same reason on every run; the user hears it once per page load.
const shown = new Set<string>();

// -- Functions ----------------------------------------------------------------

function sentence(reason: string): string {
  const text = reason.charAt(0).toUpperCase() + reason.slice(1);
  return text.endsWith(".") ? text : `${text}.`;
}

/** Tells the user a task moved from the GPU to the CPU, and why. */
function noticeCpuFallback(task: CpuFallbackTask, reason: string): void {
  console.warn(LOG_PREFIX, `${task} is running on the CPU:`, reason);
  const key = `${task}\n${reason}`;
  if (shown.has(key)) return;
  shown.add(key);
  toast.warning(`${TASK_NAMES[task]} is running on the CPU, so it will take longer.`, {
    description: sentence(reason),
  });
}

// -- Exports ------------------------------------------------------------------

export { noticeCpuFallback };
export type { CpuFallbackMessage };
