import { UNISON_STALE_TIME_MS, unisonQueryKeys } from "@/hooks/unison/query-keys";
import { useUnisonSession } from "@/hooks/useUnisonSession";
import type { UnisonVariant } from "@/lib/unison/api-types";
import { isUnisonNotFound } from "@/lib/unison/client";
import { fetchVariants } from "@/lib/unison/endpoints";
import { useQuery } from "@tanstack/react-query";

// -- Functions -----------------------------------------------------------------

// Unison answers 404 when a video has no lyrics yet.
async function fetchVariantsOrNone(videoId: string, signal: AbortSignal): Promise<UnisonVariant[]> {
  try {
    return await fetchVariants(videoId, { signal });
  } catch (error) {
    if (isUnisonNotFound(error)) return [];
    throw error;
  }
}

// -- Hook ----------------------------------------------------------------------

function useUnisonVariants(videoId: string | undefined) {
  const viewerKeyId = useUnisonSession()?.keyId ?? null;
  return useQuery({
    queryKey: unisonQueryKeys.variantsSeenBy(videoId ?? "", viewerKeyId),
    queryFn: ({ signal }) => fetchVariantsOrNone(videoId ?? "", signal),
    staleTime: UNISON_STALE_TIME_MS,
    enabled: videoId !== undefined,
  });
}

// -- Exports -------------------------------------------------------------------

export { useUnisonVariants };
