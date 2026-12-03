// -- Constants ----------------------------------------------------------------

const MUSICBRAINZ_API = "https://musicbrainz.org/ws/2";
const SEARCH_LIMIT = "25";
const LOOKUP_INCLUDES = [
  "isrcs",
  "releases",
  "release-groups",
  "artist-credits",
  "work-rels",
  "work-level-rels",
  "artist-rels",
];
const PHRASE_SPECIALS = /["\\]/g;

// -- Types --------------------------------------------------------------------

interface SongQuery {
  title: string;
  artist: string;
  isrc: string | null;
}

// -- Helpers ------------------------------------------------------------------

const phrase = (field: string, value: string): string => `${field}:"${value.trim().replace(PHRASE_SPECIALS, "\\$&")}"`;

function apiUrl(path: string): URL {
  const url = new URL(`${MUSICBRAINZ_API}${path}`);
  url.searchParams.set("fmt", "json");
  return url;
}

// -- URLs ---------------------------------------------------------------------

function songSearchUrl(query: SongQuery): string {
  if (query.isrc) {
    const url = apiUrl(`/isrc/${encodeURIComponent(query.isrc)}`);
    url.searchParams.set("inc", "artist-credits releases");
    return url.toString();
  }
  const clauses = [phrase("recording", query.title)];
  if (query.artist.trim()) clauses.push(phrase("artist", query.artist));
  const url = apiUrl("/recording");
  url.searchParams.set("query", clauses.join(" AND "));
  url.searchParams.set("limit", SEARCH_LIMIT);
  return url.toString();
}

// A tag like "Artist A, Artist B" rarely matches a MusicBrainz credit, which joins names with "&" or "feat.".
function leadArtist(artist: string): string | null {
  const [first, ...rest] = artist.split(",");
  const lead = first.trim();
  return rest.length > 0 && lead ? lead : null;
}

function recordingLookupUrl(recordingId: string): string {
  const url = apiUrl(`/recording/${encodeURIComponent(recordingId)}`);
  url.searchParams.set("inc", LOOKUP_INCLUDES.join(" "));
  return url.toString();
}

// -- Exports ------------------------------------------------------------------

export { leadArtist, recordingLookupUrl, songSearchUrl };
export type { SongQuery };
