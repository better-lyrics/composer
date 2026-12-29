import { projectStemJobKey } from "@/audio/separation/stem-job-liveness";
import { getStem, hasStems, stemJobKey, stemLookupOrder } from "@/audio/separation/stem-store";
import { STEM_SLOTS, type StemOrigin, type StemSlot } from "@/domain/stems/stem-slot";
import { storedDataBytes } from "@/domain/storage/stored-data";
import { loadProjectStems, stemFile } from "@/lib/project-stems";
import type { AudioSource } from "@/stores/audio";
import type { VocalModelVariant } from "@/stores/settings";

// -- Types --------------------------------------------------------------------

interface ImportedStemDetails {
  name: string;
  type: string;
  durationSeconds: number;
  bytes: number;
}

interface ResolvedStem {
  file: Blob;
  origin: StemOrigin;
  key: string;
  details?: ImportedStemDetails;
}

interface ResolvedStems {
  jobKey: string;
  slots: Partial<Record<StemSlot, ResolvedStem>>;
  /** The model that made separated stems read from the cache. */
  model?: VocalModelVariant;
}

// -- Song identity ------------------------------------------------------------

// A YouTube song is the video, whatever bytes this session downloaded; a file is its content.
function songKeyFor(source: AudioSource, audioHash: string): string {
  return source?.type === "youtube" ? `youtube:${source.videoId}` : audioHash;
}

// -- Resolution ---------------------------------------------------------------

async function cachedStems(cacheHash: string, selected: VocalModelVariant): Promise<ResolvedStems> {
  let variant: VocalModelVariant | null = null;
  for (const candidate of stemLookupOrder(selected)) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- the first model with stems wins
    if (await hasStems(cacheHash, candidate)) {
      variant = candidate;
      break;
    }
  }
  const jobKey = stemJobKey(cacheHash, variant ?? selected);
  const slots: ResolvedStems["slots"] = {};
  if (!variant) return { jobKey, slots };
  const blobs = await Promise.all(STEM_SLOTS.map((slot) => getStem(cacheHash, slot, variant)));
  STEM_SLOTS.forEach((slot, index) => {
    const blob = blobs[index];
    if (blob) slots[slot] = { file: blob, origin: "separated", key: `${jobKey}|${slot}` };
  });
  return { jobKey, slots, model: variant };
}

// Reads only: stems saved for another song stay stored but are not used, so a relink never loses them.
async function resolveStems(
  projectId: string | undefined,
  songKey: string,
  cacheHash: string,
  variant: VocalModelVariant,
): Promise<ResolvedStems> {
  const stems = projectId ? await loadProjectStems(projectId) : undefined;
  const owned = stems?.songKey === songKey && STEM_SLOTS.some((slot) => stems.slots[slot]);
  if (!projectId || !stems || !owned) return cachedStems(cacheHash, variant);
  const slots: ResolvedStems["slots"] = {};
  for (const slot of STEM_SLOTS) {
    const stem = stems.slots[slot];
    if (!stem) continue;
    slots[slot] = {
      file: stemFile(stem),
      origin: stem.origin,
      key: `${projectId}|${slot}|r${stem.revision}`,
      details: {
        name: stem.name,
        type: stem.type,
        durationSeconds: stem.durationSeconds,
        bytes: storedDataBytes(stem.data),
      },
    };
  }
  return { jobKey: projectStemJobKey(projectId, stems.slots.vocals?.revision ?? 0), slots };
}

// -- Exports ------------------------------------------------------------------

export type { ImportedStemDetails, ResolvedStem };
export { resolveStems, songKeyFor };
