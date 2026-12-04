/**
 * Typed Melodee API calls, one function per endpoint.
 *
 * These are the only place request shapes are written down; pages consume them
 * and never build URLs by hand. Paths come from `routes.ts` and responses are
 * decoded with the `Wire*` types from `wire.ts`, which mirror
 * `api/openapi/v1/openapi.json`.
 */

import { melodeeDelete, melodeeGet, melodeePost, melodeePut } from './http';
import { MELODEE_ROUTES as R } from './routes';
import type {
  WireArtistDetail,
  WireArtistPage,
  WireAutoplayPage,
  WireCapabilities,
  WireFavorite,
  WireGenreRegistry,
  WireHistoryPage,
  WireListeningStats,
  WireMqlExecution,
  WireMqlRegistry,
  WireMqlValidation,
  WireNotificationInbox,
  WireNotificationMarked,
  WirePlaylist,
  WirePlaylistAddedEntry,
  WirePlaylistDetail,
  WirePlaylistExport,
  WirePlaylistImportResult,
  WirePlaylistPage,
  WirePlaylistRevision,
  WirePlayResult,
  WirePrincipal,
  WireRecentPage,
  WireReleaseDetail,
  WireReleasePage,
  WireSearch,
  WireShareCreated,
  WireShareList,
  WireShareRecipientView,
  WireTrackDetail,
  WireTrackListenerState,
  WireTrackPage,
} from './wire';

/** `POST /api/v1/shares` request body. */
export interface ShareCreateInput {
  targetKind: 'playlist' | 'release' | 'track';
  targetId: string;
  expiresInDays?: number;
  maxUses?: number;
}

/** A URL-encoded query string from defined values only. */
function qs(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

/** A client-generated idempotency key so a retried play event is not counted twice. */
export function newIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `evt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface PageParams {
  limit?: number;
  cursor?: string | null;
}

export const melodeeApi = {
  capabilities: () => melodeeGet<WireCapabilities>(R.capabilities()),

  /** The signed-in account (display name, capabilities). */
  principal: (signal?: AbortSignal) => melodeeGet<WirePrincipal>('/auth/principal', signal),

  // ---- catalog ----

  artists: (params: PageParams = {}, signal?: AbortSignal) => melodeeGet<WireArtistPage>(R.artists() + qs(params), signal),

  artist: (artistId: string, params: PageParams = {}, signal?: AbortSignal) =>
    melodeeGet<WireArtistDetail>(`${R.artist(artistId)}${qs(params)}`, signal),

  releases: (params: PageParams = {}, signal?: AbortSignal) => melodeeGet<WireReleasePage>(R.releases() + qs(params), signal),

  release: (releaseId: string, signal?: AbortSignal) => melodeeGet<WireReleaseDetail>(R.release(releaseId), signal),

  tracks: (
    params: PageParams & {
      q?: string;
      artist?: string;
      release?: string;
      genre?: string;
      year?: number;
      sort?: 'title' | 'artist' | 'album' | 'year' | 'genre' | 'duration' | 'track_number';
      direction?: 'asc' | 'desc';
    } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WireTrackPage>(R.tracks() + qs(params), signal),

  track: (trackId: string, signal?: AbortSignal) =>
    melodeeGet<WireTrackDetail>(R.track(trackId), signal),

  search: (q: string, type: 'all' | 'artist' | 'release' | 'track' = 'all', params: PageParams = {}, signal?: AbortSignal) =>
    melodeeGet<WireSearch>(R.search() + qs({ q, type, ...params }), signal),

  genres: (signal?: AbortSignal) => melodeeGet<WireGenreRegistry>(R.genres(), signal),

  autoplay: (seed?: string, limit = 50, signal?: AbortSignal) =>
    melodeeGet<WireAutoplayPage>(R.autoplay() + qs({ seed, limit }), signal),

  // ---- favorites ----

  favorites: (params: PageParams = {}, signal?: AbortSignal) => melodeeGet<WireTrackPage>(R.favorites() + qs(params), signal),
  favoriteState: (trackId: string, signal?: AbortSignal) => melodeeGet<WireFavorite>(R.favoriteState(trackId), signal),
  addFavorite: (trackId: string) => melodeePut<WireFavorite>(R.favorite(trackId)),
  removeFavorite: (trackId: string) => melodeeDelete<WireFavorite>(R.favorite(trackId)),

  // ---- listener state (rating, like, dislike) ----

  listenerState: (trackId: string, signal?: AbortSignal) => melodeeGet<WireTrackListenerState>(R.listenerState(trackId), signal),
  setRating: (trackId: string, rating: number) => melodeePut<void>(R.rating(trackId), { rating }),
  clearRating: (trackId: string) => melodeeDelete<void>(R.rating(trackId)),
  setDislike: (trackId: string) => melodeePost<void>(R.dislike(trackId)),
  clearDislike: (trackId: string) => melodeeDelete<void>(R.dislike(trackId)),

  // ---- playback history ----

  reportPlay: (input: {
    trackId: string;
    playSessionId: string;
    startedAtMillis?: number;
    durationMillis?: number;
    completed?: boolean;
    skipped?: boolean;
    sourceContext?: 'native' | 'subsonic' | 'jellyfin' | 'meloamp';
  }) =>
    melodeePost<WirePlayResult>(R.plays(), {
      eventId: newIdempotencyKey(),
      startedAtMillis: Date.now(),
      sourceContext: 'meloamp',
      ...input,
    }),

  history: (
    params: PageParams & { fromMillis?: number; toMillis?: number } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WireHistoryPage>(R.history() + qs(params), signal),

  recent: (limit = 50, signal?: AbortSignal) => melodeeGet<WireRecentPage>(R.recent() + qs({ limit }), signal),

  listeningStats: (
    params: { fromMillis?: number; toMillis?: number; timezone?: string; limit?: number } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WireListeningStats>(R.listeningStats() + qs(params), signal),

  // ---- playlists ----

  playlists: (params: PageParams = {}, signal?: AbortSignal) => melodeeGet<WirePlaylistPage>(R.playlists() + qs(params), signal),
  createPlaylist: (input: {
    title: string;
    kind: 'static' | 'dynamic' | 'concert';
    description?: string | null;
    visibility?: 'private' | 'public';
    mqlQuery?: string;
  }) => melodeePost<WirePlaylist>(R.playlists(), input),
  playlist: (playlistId: string, params: PageParams = {}, signal?: AbortSignal) =>
    melodeeGet<WirePlaylistDetail>(`/playlists/${encodeURIComponent(playlistId)}${qs(params)}`, signal),
  updatePlaylist: (
    playlistId: string,
    revision: number,
    changes: {
      title?: string;
      description?: string | null;
      visibility?: 'private' | 'public';
      mqlQuery?: string;
    },
  ) => melodeePut<WirePlaylist>(R.playlist(playlistId), { revision, ...changes }),
  deletePlaylist: (playlistId: string, revision: number) =>
    melodeeDelete<void>(`${R.playlist(playlistId)}${qs({ revision })}`),
  addPlaylistEntry: (
    playlistId: string,
    revision: number,
    trackId: string,
    options: { position?: number; section?: string; note?: string } = {},
  ) => melodeePost<WirePlaylistAddedEntry>(R.playlistEntries(playlistId), { revision, trackId, ...options }),
  movePlaylistEntry: (
    playlistId: string,
    entryId: string,
    revision: number,
    position: number,
    options: { section?: string | null; note?: string | null } = {},
  ) => melodeePut<WirePlaylistRevision>(R.playlistEntry(playlistId, entryId), { revision, position, ...options }),
  removePlaylistEntry: (playlistId: string, entryId: string, revision: number) =>
    melodeeDelete<WirePlaylistRevision>(`${R.playlistEntry(playlistId, entryId)}${qs({ revision })}`),
  reorderPlaylist: (playlistId: string, revision: number, entryIds: string[]) =>
    melodeePut<WirePlaylistRevision>(R.playlistOrder(playlistId), { revision, entryIds }),
  exportPlaylist: (playlistId: string, signal?: AbortSignal) =>
    melodeeGet<WirePlaylistExport>(R.playlistExport(playlistId), signal),
  importPlaylist: (input: {
    mode: 'replace' | 'append';
    idempotencyKey: string;
    playlistId?: string;
    revision?: number;
    playlist?: { title: string; kind: 'static' | 'dynamic' | 'concert'; description?: string | null };
    entries: { trackId: string; section?: string; note?: string }[];
  }) => melodeePost<WirePlaylistImportResult>(R.playlistImport(), input),

  // ---- MQL (dynamic playlists) ----

  mqlFields: (signal?: AbortSignal) => melodeeGet<WireMqlRegistry>(R.mqlFields(), signal),
  mqlValidate: (query: string) => melodeePost<WireMqlValidation>(R.mqlValidate(), { query }),
  mqlExecute: (query: string, params: PageParams = {}) =>
    melodeePost<WireMqlExecution>(R.mqlExecute(), { query, ...params }),

  // ---- shares ----

  shares: (limit = 50, signal?: AbortSignal) => melodeeGet<WireShareList>(R.shares() + qs({ limit }), signal),
  createShare: (input: ShareCreateInput) => melodeePost<WireShareCreated>(R.shares(), input),
  revokeShare: (shareId: string) => melodeeDelete<void>(R.share(shareId)),
  publicShare: (token: string, signal?: AbortSignal) => melodeeGet<WireShareRecipientView>(R.publicShare(token), signal),

  // ---- notifications ----

  notifications: (params: { limit?: number; unreadOnly?: boolean } = {}, signal?: AbortSignal) =>
    melodeeGet<WireNotificationInbox>(`/notifications${qs(params)}`, signal),
  markNotificationRead: (notificationId: string) => melodeePut<Record<string, never>>(R.notificationRead(notificationId), {}),
  markAllNotificationsRead: () => melodeePut<WireNotificationMarked>(R.notificationsReadAll(), {}),
};
