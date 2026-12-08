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
// The tasks whose open model moved to the CPU, until the task opens its model again.
let onCpu: ReadonlySet<CpuFallbackTask> = new Set();
const listeners = new Set<() => void>();

// -- Functions ----------------------------------------------------------------

function sentence(reason: string): string {
  const text = reason.charAt(0).toUpperCase() + reason.slice(1);
  return text.endsWith(".") ? text : `${text}.`;
}

function setOnCpu(task: CpuFallbackTask, value: boolean): void {
  if (onCpu.has(task) === value) return;
  const next = new Set(onCpu);
  if (value) next.add(task);
  else next.delete(task);
  onCpu = next;
  for (const listener of listeners) listener();
}

function subscribeCpuFallback(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function isOnCpu(task: CpuFallbackTask): boolean {
  return onCpu.has(task);
}

/** Called when a task opens its model, which picks the GPU again. */
function resetCpuFallback(task: CpuFallbackTask): void {
  setOnCpu(task, false);
}

/** Tells the user a task moved from the GPU to the CPU, and why. */
function noticeCpuFallback(task: CpuFallbackTask, reason: string): void {
  console.warn(LOG_PREFIX, `${task} is running on the CPU:`, reason);
  setOnCpu(task, true);
  const key = `${task}\n${reason}`;
  if (shown.has(key)) return;
  shown.add(key);
  toast.warning(`${TASK_NAMES[task]} is running on the CPU, so it will take longer.`, {
    description: sentence(reason),
  });
}

// -- Exports ------------------------------------------------------------------

export { isOnCpu, noticeCpuFallback, resetCpuFallback, subscribeCpuFallback };
export type { CpuFallbackMessage, CpuFallbackTask };
