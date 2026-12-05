/**
 * Typed Melodee API calls, one function per endpoint.
 *
 * These are the only place request shapes are written down; pages consume them
 * and never build URLs by hand. Paths come from `routes.ts` and responses are
 * decoded with the `Wire*` types from `wire.ts`, which mirror
 * `api/openapi/v1/openapi.json`.
 */

import { melodeeDelete, melodeeGet, melodeePost, melodeePut, melodeeRequest } from './http';
import { MELODEE_ROUTES as R } from './routes';
import type {
  WireArtistDetail,
  WireMqlExecuteRequest,
  WireMqlValidateRequest,
  WirePlayRequest,
  WirePlaylistCreate,
  WirePlaylistEntryCreate,
  WirePlaylistEntryMove,
  WirePlaylistImport,
  WirePlaylistReorder,
  WirePlaylistUpdate,
  WireRatingUpdate,
  WireShareCreate,
  WireArtistPage,
  WireChartDetail,
  WireChartPage,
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
  principal: (signal?: AbortSignal) => melodeeGet<WirePrincipal>(R.principal(), signal),

  // ---- catalog ----

  artists: (params: PageParams = {}, signal?: AbortSignal) => melodeeGet<WireArtistPage>(R.artists() + qs(params), signal),

  charts: (params: { limit?: number } = {}, signal?: AbortSignal) =>
    melodeeGet<WireChartPage>(R.charts() + qs(params), signal),

  chart: (slug: string, signal?: AbortSignal) => melodeeGet<WireChartDetail>(R.chart(slug), signal),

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

  search: (q: string, type: 'all' | 'artists' | 'releases' | 'tracks' = 'all', params: PageParams = {}, signal?: AbortSignal) =>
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
  setRating: (trackId: string, rating: number) =>
    melodeePut<void>(R.rating(trackId), { rating } satisfies WireRatingUpdate),
  clearRating: (trackId: string) => melodeeDelete<void>(R.rating(trackId)),
  /** Dislike is a stored state, so the contract spells it `PUT`, not `POST`. */
  setDislike: (trackId: string) => melodeePut<void>(R.dislike(trackId)),
  clearDislike: (trackId: string) => melodeeDelete<void>(R.dislike(trackId)),

  // ---- playback history ----

  /**
   * Record one playback event.
   *
   * `eventId` is a client-generated idempotency key, so a retry after a dropped
   * response is acknowledged (`recorded: false`) rather than counted twice. The
   * server applies the play policy and answers with its qualification; a short
   * audition is recorded and reported as not qualified, which is not an error.
   */
  reportPlay: (input: {
    trackId: string;
    playedMs: number;
    completion: WirePlayRequest['completion'];
    eventId?: string;
    occurredAtMillis?: number;
  }) => {
    const { trackId, playedMs, completion, eventId, occurredAtMillis } = input;
    const body: WirePlayRequest = {
      eventId: eventId ?? newIdempotencyKey(),
      trackId,
      playedMs: Math.max(0, Math.round(playedMs)),
      completion,
      occurredAtMillis: occurredAtMillis ?? Date.now(),
    };
    return melodeePost<WirePlayResult>(R.plays(), body);
  },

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
  createPlaylist: (input: WirePlaylistCreate) => melodeePost<WirePlaylist>(R.playlists(), input),
  playlist: (playlistId: string, params: PageParams = {}, signal?: AbortSignal) =>
    melodeeGet<WirePlaylistDetail>(R.playlist(playlistId) + qs(params), signal),
  updatePlaylist: (playlistId: string, revision: number, changes: Omit<WirePlaylistUpdate, 'revision'>) =>
    melodeePut<WirePlaylist>(R.playlist(playlistId), { revision, ...changes } satisfies WirePlaylistUpdate),
  deletePlaylist: (playlistId: string, revision: number) =>
    melodeeDelete<void>(`${R.playlist(playlistId)}${qs({ revision })}`),
  addPlaylistEntry: (
    playlistId: string,
    revision: number,
    trackId: string,
    options: Omit<WirePlaylistEntryCreate, 'revision' | 'trackId'> = {},
  ) =>
    melodeePost<WirePlaylistAddedEntry>(
      R.playlistEntries(playlistId),
      { revision, trackId, ...options } satisfies WirePlaylistEntryCreate,
    ),
  movePlaylistEntry: (
    playlistId: string,
    entryId: string,
    revision: number,
    position: number,
    options: Omit<WirePlaylistEntryMove, 'revision' | 'position'> = {},
  ) =>
    melodeePut<WirePlaylistRevision>(
      R.playlistEntry(playlistId, entryId),
      { revision, position, ...options } satisfies WirePlaylistEntryMove,
    ),
  removePlaylistEntry: (playlistId: string, entryId: string, revision: number) =>
    melodeeDelete<WirePlaylistRevision>(`${R.playlistEntry(playlistId, entryId)}${qs({ revision })}`),
  reorderPlaylist: (playlistId: string, revision: number, entryIds: string[]) =>
    melodeePut<WirePlaylistRevision>(
      R.playlistOrder(playlistId),
      { revision, entryIds } satisfies WirePlaylistReorder,
    ),
  exportPlaylist: (playlistId: string, signal?: AbortSignal) =>
    melodeeGet<WirePlaylistExport>(R.playlistExport(playlistId), signal),
  importPlaylist: (input: WirePlaylistImport) =>
    melodeePost<WirePlaylistImportResult>(R.playlistImport(), input),

  // ---- MQL (dynamic playlists) ----

  mqlFields: (signal?: AbortSignal) => melodeeGet<WireMqlRegistry>(R.mqlFields(), signal),
  mqlValidate: (query: string) =>
    melodeePost<WireMqlValidation>(R.mqlValidate(), { query } satisfies WireMqlValidateRequest),
  mqlExecute: (query: string, params: { limit?: number; cursor?: string } = {}, signal?: AbortSignal) =>
    melodeePost<WireMqlExecution>(R.mqlExecute(), { query, ...params } satisfies WireMqlExecuteRequest, signal),

  // ---- shares ----

  shares: (limit = 50, signal?: AbortSignal) => melodeeGet<WireShareList>(R.shares() + qs({ limit }), signal),
  createShare: (input: WireShareCreate) => melodeePost<WireShareCreated>(R.shares(), input),
  revokeShare: (shareId: string) => melodeeDelete<void>(R.share(shareId)),
  publicShare: (token: string, params: PageParams = {}, signal?: AbortSignal) =>
    melodeeRequest<WireShareRecipientView>(R.publicShare(token) + qs(params), { signal, anonymous: true }),

  // ---- notifications ----

  notifications: (params: { limit?: number; unreadOnly?: boolean } = {}, signal?: AbortSignal) =>
    melodeeGet<WireNotificationInbox>(R.notifications() + qs(params), signal),
  markNotificationRead: (notificationId: string) => melodeePut<Record<string, never>>(R.notificationRead(notificationId), {}),
  markAllNotificationsRead: () => melodeePut<WireNotificationMarked>(R.notificationsReadAll(), {}),

  /**
   * Revoke the credential in use (`DELETE /auth/automation-tokens/self`).
   *
   * This is the only `/auth/*` route a device credential may call besides
   * `principal`, and it is how sign-out really ends the session server-side
   * instead of merely forgetting a token. A 404 means it is already gone.
   */
  revokeCurrentCredential: (signal?: AbortSignal) =>
    melodeeRequest<void>(R.automationCredentialSelf(), { method: 'DELETE', signal }),
};
