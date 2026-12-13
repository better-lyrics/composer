import { type DichroicVariant, isDichroicVariant } from "@/audio/separation/dichroic/models";
import type { HtdemucsVariant } from "@/audio/separation/model-registry";
import { RoformerWorker } from "@/audio/separation/roformer/worker-host";
import type { VocalSeparator } from "@/audio/separation/vocal-separator";
import { SeparationWorker } from "@/audio/separation/worker-host";
import type { VocalModelVariant } from "@/stores/settings";

let worker: SeparationWorker<HtdemucsVariant> | null = null;
let dichroic: SeparationWorker<DichroicVariant> | null = null;
let roformer: RoformerWorker | null = null;

function getSeparationWorker(): SeparationWorker<HtdemucsVariant> {
  worker ??= new SeparationWorker(() => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }));
  return worker;
}

function getDichroicWorker(): SeparationWorker<DichroicVariant> {
  dichroic ??= new SeparationWorker(
    () => new Worker(new URL("./dichroic/worker.ts", import.meta.url), { type: "module" }),
  );
  return dichroic;
}

function getRoformerWorker(): RoformerWorker {
  if (!roformer) roformer = new RoformerWorker();
  return roformer;
}

function workerSeparator<Variant extends string>(host: SeparationWorker<Variant>, variant: Variant): VocalSeparator {
  return {
    init: (onProgress) => host.init({ variant, onProgress }),
    process: (opts) => host.process(opts),
  };
}

function getVocalSeparator(variant: VocalModelVariant): VocalSeparator {
  if (variant === "roformer") return getRoformerWorker();
  if (isDichroicVariant(variant)) return workerSeparator(getDichroicWorker(), variant);
  return workerSeparator(getSeparationWorker(), variant);
}

function cancelSeparationWorker(): void {
  worker?.cancel();
  dichroic?.cancel();
  roformer?.cancel();
}

// The RoFormer keeps its sessions for the next song; only its run is stopped.
function disposeSeparationWorker(): void {
  roformer?.cancel();
  worker?.dispose();
  worker = null;
  dichroic?.dispose();
  dichroic = null;
}

/**
 * Frees the RoFormer's memory unless it's separating; another model is about to load, or it was deselected.
 * `onUnloading` runs first when that means a wait.
 */
async function releaseIdleRoformer(onUnloading?: () => void): Promise<void> {
  if (roformer?.hasMemoryToFree) onUnloading?.();
  await roformer?.releaseIfIdle();
  await roformer?.settled();
}

export { cancelSeparationWorker, disposeSeparationWorker, getVocalSeparator, releaseIdleRoformer };
