import { UNISON_STALE_TIME_MS, unisonQueryKeys } from "@/hooks/unison/query-keys";
import { useUnisonSession } from "@/hooks/useUnisonSession";
import { fetchLyric } from "@/lib/unison/endpoints";
import type { UnisonLyric } from "@/lib/unison/api-types";
import { readUnisonSession } from "@/lib/unison/session";
import { type QueryClient, useQuery } from "@tanstack/react-query";

// -- Queries -------------------------------------------------------------------

function unisonLyricQuery(id: number, viewerKeyId: string | null) {
  return {
    queryKey: unisonQueryKeys.lyricSeenBy(id, viewerKeyId),
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchLyric(id, { signal }),
    staleTime: UNISON_STALE_TIME_MS,
  };
}

function fetchUnisonLyric(queryClient: QueryClient, id: number): Promise<UnisonLyric> {
  return queryClient.fetchQuery(unisonLyricQuery(id, readUnisonSession()?.keyId ?? null));
}

// -- Hook ----------------------------------------------------------------------

function useUnisonLyric(id: number | null) {
  const viewerKeyId = useUnisonSession()?.keyId ?? null;
  return useQuery({ ...unisonLyricQuery(id ?? 0, viewerKeyId), enabled: id !== null });
}

// -- Exports -------------------------------------------------------------------

export { fetchUnisonLyric, useUnisonLyric };
