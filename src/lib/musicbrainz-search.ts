import { type SongQuery, leadArtist, songSearchUrl } from "@/domain/musicbrainz/query";
import type { MbSearchResponse } from "@/domain/musicbrainz/types";
import { MusicBrainzHttpError, fetchMusicBrainz } from "@/lib/musicbrainz-client";

// -- Constants ----------------------------------------------------------------

const NOT_FOUND_STATUS = 404;

// -- Search -------------------------------------------------------------------

const isNotFound = (error: unknown): boolean =>
  error instanceof MusicBrainzHttpError && error.status === NOT_FOUND_STATUS;

async function searchRecordings(query: SongQuery, signal?: AbortSignal): Promise<MbSearchResponse> {
  if (query.isrc) {
    try {
      return await fetchMusicBrainz<MbSearchResponse>(songSearchUrl(query), signal);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }
  const byName = { ...query, isrc: null };
  const found = await fetchMusicBrainz<MbSearchResponse>(songSearchUrl(byName), signal);
  const lead = leadArtist(query.artist);
  if (found.recordings.length > 0 || !lead) return found;
  return fetchMusicBrainz<MbSearchResponse>(songSearchUrl({ ...byName, artist: lead }), signal);
}

// -- Exports ------------------------------------------------------------------

export { searchRecordings };
