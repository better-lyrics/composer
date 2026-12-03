import type {
  LyricsSubmission,
  LyricsSubmissionResult,
  LyricVideoSuggestions,
  SongForSuggestions,
  SuggestedVideo,
  UnisonChallenge,
  UnisonLyric,
  UnisonMineItem,
  UnisonPage,
  UnisonProfile,
  UnisonSearchResult,
  UnisonSessionResponse,
  UnisonSignedSessionBody,
  UnisonVariant,
  VideoLink,
  WantedSong,
} from "@/lib/unison/api-types";
import { UNISON_BASE_URL, unisonFetch, unisonFetchPage } from "@/lib/unison/client";
import type {
  RevisionDetail,
  RevisionDiff,
  RevisionInput,
  RevisionPreview,
  RevisionSummary,
  SavedRevision,
} from "@/lib/unison/revision-types";
import { blobToDataUrl } from "@/utils/blob-data-url";

// -- Types ---------------------------------------------------------------------

interface CallOptions {
  signal?: AbortSignal;
}

interface PageOptions extends CallOptions {
  cursor?: string;
}

interface SizedPageOptions extends PageOptions {
  limit?: number;
}

// -- Auth ----------------------------------------------------------------------

function fetchChallenge(options: CallOptions = {}): Promise<UnisonChallenge> {
  return unisonFetch("/auth/challenge", options);
}

function createSession(signedBody: UnisonSignedSessionBody, options: CallOptions = {}): Promise<UnisonSessionResponse> {
  return unisonFetch("/auth/session", { ...options, method: "POST", body: signedBody });
}

async function logout(options: CallOptions = {}): Promise<void> {
  await unisonFetch("/auth/logout", { ...options, method: "POST", auth: true });
}

// -- Profile -------------------------------------------------------------------

function fetchProfile(keyId: string, options: CallOptions = {}): Promise<UnisonProfile> {
  return unisonFetch(`/leaderboard/users/${keyId}`, options);
}

// -- Lyrics --------------------------------------------------------------------

function fetchMine({ cursor, limit, signal }: SizedPageOptions = {}): Promise<UnisonPage<UnisonMineItem>> {
  return unisonFetchPage("/lyrics/mine", {
    signal,
    auth: true,
    query: { cursor, limit: limit === undefined ? undefined : String(limit) },
  });
}

const MINE_PAGE_LIMIT = 50;
const MAX_MINE_PAGES = 6;

interface MinePagesOptions {
  /** Defaults to 6 pages of 50, enough for checks that only need most of the list. */
  maxPages?: number;
  stopAfter?: (page: readonly UnisonMineItem[]) => boolean | Promise<boolean>;
}

/** Walks `/lyrics/mine` page by page. `complete` is true only when the last page was reached. */
async function fetchMinePages(
  signal: AbortSignal,
  { maxPages = MAX_MINE_PAGES, stopAfter = () => false }: MinePagesOptions = {},
): Promise<{ items: UnisonMineItem[]; complete: boolean }> {
  const items: UnisonMineItem[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const result = await fetchMine({ cursor, limit: MINE_PAGE_LIMIT, signal });
    items.push(...result.items);
    if (result.nextCursor === null) return { items, complete: true };
    if ((await stopAfter(result.items)) || seenCursors.has(result.nextCursor)) break;
    seenCursors.add(result.nextCursor);
    cursor = result.nextCursor;
  }
  return { items, complete: false };
}

function fetchLyric(id: number, options: CallOptions = {}): Promise<UnisonLyric> {
  return unisonFetch(`/lyrics/${id}`, { ...options, auth: "optional" });
}

function submitLyrics(input: LyricsSubmission, options: CallOptions = {}): Promise<LyricsSubmissionResult> {
  return unisonFetch("/lyrics/submit", { ...options, method: "POST", body: input, auth: true });
}

async function deleteLyrics(id: number, options: CallOptions = {}): Promise<void> {
  await unisonFetch(`/lyrics/${id}`, { ...options, method: "DELETE", auth: true });
}

function searchLyrics(q: string, options: CallOptions = {}): Promise<UnisonSearchResult[]> {
  return unisonFetch("/lyrics/search", { ...options, query: { q } });
}

function fetchVariants(videoId: string, options: CallOptions = {}): Promise<UnisonVariant[]> {
  return unisonFetch(`/lyrics/variants/${encodeURIComponent(videoId)}`, { ...options, auth: "optional" });
}

// -- Revisions -----------------------------------------------------------------

async function fetchRevisions(id: number, options: CallOptions = {}): Promise<RevisionSummary[]> {
  const { revisions } = await unisonFetch<{ revisions: RevisionSummary[] }>(`/lyrics/${id}/revisions`, options);
  return revisions;
}

function fetchRevision(id: number, revId: number, options: CallOptions = {}): Promise<RevisionDetail> {
  return unisonFetch(`/lyrics/${id}/revisions/${revId}`, options);
}

// Without `againstRevId`, Unison compares with the revision that was live before this one.
function fetchRevisionDiff(
  id: number,
  revId: number,
  againstRevId: number | null,
  options: CallOptions = {},
): Promise<RevisionDiff> {
  const query = { against: againstRevId === null ? undefined : String(againstRevId) };
  return unisonFetch(`/lyrics/${id}/revisions/${revId}/diff`, { ...options, query });
}

function previewRevision(id: number, input: RevisionInput, options: CallOptions = {}): Promise<RevisionPreview> {
  return unisonFetch(`/lyrics/${id}/revisions/preview`, { ...options, method: "POST", body: input, auth: true });
}

async function compareWithLive(id: number, input: RevisionInput, options: CallOptions = {}): Promise<boolean> {
  const { same } = await unisonFetch<{ same: boolean }>(`/lyrics/${id}/revisions/compare`, {
    ...options,
    method: "POST",
    body: input,
    auth: true,
  });
  return same;
}

function saveRevision(
  id: number,
  input: RevisionInput,
  note?: string,
  options: CallOptions = {},
): Promise<SavedRevision> {
  return unisonFetch<SavedRevision>(`/lyrics/${id}/revisions`, {
    ...options,
    method: "POST",
    body: note ? { ...input, note } : input,
    auth: true,
  });
}

async function revertRevision(id: number, revId: number, options: CallOptions = {}): Promise<RevisionSummary> {
  const { revision } = await unisonFetch<{ revision: RevisionSummary }>(`/lyrics/${id}/revisions/${revId}/revert`, {
    ...options,
    method: "POST",
    auth: true,
  });
  return revision;
}

async function withdrawPendingRevision(id: number, options: CallOptions = {}): Promise<RevisionSummary> {
  const { revision } = await unisonFetch<{ revision: RevisionSummary }>(`/lyrics/${id}/revisions/pending`, {
    ...options,
    method: "DELETE",
    auth: true,
  });
  return revision;
}

// -- Videos --------------------------------------------------------------------

async function fetchVideoLinks(id: number, options: CallOptions = {}): Promise<VideoLink[]> {
  const { videos } = await unisonFetch<{ videos: VideoLink[] }>(`/lyrics/${id}/videos`, options);
  return videos;
}

async function linkVideo(id: number, videoId: string, options: CallOptions = {}): Promise<VideoLink[]> {
  const { videos } = await unisonFetch<{ videos: VideoLink[] }>(`/lyrics/${id}/videos`, {
    ...options,
    method: "POST",
    body: { videoId },
    auth: true,
  });
  return videos;
}

async function unlinkVideo(id: number, videoId: string, options: CallOptions = {}): Promise<VideoLink[]> {
  const path = `/lyrics/${id}/videos/${encodeURIComponent(videoId)}`;
  const { videos } = await unisonFetch<{ videos: VideoLink[] }>(path, { ...options, method: "DELETE", auth: true });
  return videos;
}

async function suggestVideosForSong(song: SongForSuggestions, options: CallOptions = {}): Promise<SuggestedVideo[]> {
  const { suggestions } = await unisonFetch<{ suggestions: SuggestedVideo[] }>("/lyrics/suggested-videos", {
    ...options,
    method: "POST",
    body: song,
    auth: true,
  });
  return suggestions;
}

async function suggestVideosForLyric(id: number, options: CallOptions = {}): Promise<LyricVideoSuggestions> {
  const { suggestions, linked } = await unisonFetch<Partial<LyricVideoSuggestions>>(`/lyrics/${id}/suggested-videos`, {
    ...options,
    method: "POST",
    auth: true,
  });
  return { suggestions: suggestions ?? [], linked: linked ?? [] };
}

// -- Artwork -------------------------------------------------------------------

const ARTWORK_THUMBNAIL_SIZE = 256;

// Unison serves the cover itself, falling back to its own copy when the original is gone.
function artworkUrl(videoId: string): string {
  const query = new URLSearchParams({ v: videoId, size: String(ARTWORK_THUMBNAIL_SIZE) });
  return `${UNISON_BASE_URL}/artwork/image?${query}`;
}

async function fetchArtworkDataUrl(videoId: string, { signal }: CallOptions = {}): Promise<string | null> {
  const response = await fetch(artworkUrl(videoId), { signal });
  return response.ok ? blobToDataUrl(await response.blob()) : null;
}

// -- Leaderboard ---------------------------------------------------------------

// The server returns the unpaged top list unless a cursor is present, so the first page sends an empty one.
function fetchMostWanted({ cursor = "", signal }: PageOptions = {}): Promise<UnisonPage<WantedSong>> {
  return unisonFetchPage("/leaderboard/songs", { signal, query: { cursor } });
}

// -- Exports -------------------------------------------------------------------

export {
  artworkUrl,
  compareWithLive,
  createSession,
  deleteLyrics,
  fetchArtworkDataUrl,
  fetchChallenge,
  fetchLyric,
  fetchMinePages,
  fetchMostWanted,
  fetchProfile,
  fetchRevision,
  fetchRevisionDiff,
  fetchRevisions,
  fetchVariants,
  fetchVideoLinks,
  linkVideo,
  logout,
  previewRevision,
  revertRevision,
  saveRevision,
  searchLyrics,
  submitLyrics,
  suggestVideosForLyric,
  suggestVideosForSong,
  unlinkVideo,
  withdrawPendingRevision,
};
