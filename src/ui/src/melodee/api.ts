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
import type { TrackSortDirection, TrackSortField } from './routes';
import type {
  WireArtistDetail,
  WireArtistFavorite,
  WireArtistPage,
  WireArtistPin,
  WireArtistRelationshipList,
  WireAutoplayPage,
  WireCapabilities,
  WireCatalogStats,
  WireChartDetail,
  WireChartPage,
  WireCommunitySharing,
  WireCommunitySharingUpdate,
  WireDynamicPlaylistActive,
  WireDynamicPlaylistCreate,
  WireDynamicPlaylistCreated,
  WireDynamicPlaylistDefinitionDocument,
  WireDynamicPlaylistPage,
  WireDynamicPlaylistRevision,
  WireFavorite,
  WireGenreRegistry,
  WireHistoryPage,
  WireImportApplyRequest,
  WireImportApplyResponse,
  WireImportPlanDetail,
  WireImportPlanList,
  WireImportPreviewRequest,
  WireImportPreviewResponse,
  WireListenerState,
  WireListeningStats,
  WireMqlExecuteRequest,
  WireMqlExecution,
  WireMqlRegistry,
  WireMqlValidateRequest,
  WireMqlValidation,
  WireNotificationInbox,
  WireNotificationMarked,
  WirePlayRequest,
  WirePlayResult,
  WirePlaylist,
  WirePlaylistAddedEntry,
  WirePlaylistCreate,
  WirePlaylistDetail,
  WirePlaylistEntryCreate,
  WirePlaylistEntryMove,
  WirePlaylistEvaluationCreate,
  WirePlaylistEvaluationPage,
  WirePlaylistExport,
  WirePlaylistImport,
  WirePlaylistImportResult,
  WirePlaylistPage,
  WirePlaylistPreviewRequest,
  WirePlaylistReorder,
  WirePlaylistRevision,
  WirePlaylistSnapshot,
  WirePlaylistUpdate,
  WirePrincipal,
  WireRatingUpdate,
  WireRatedArtistPage,
  WireRatedReleasePage,
  WireRatedTrackPage,
  WireQueuedImportJob,
  WireResolveReferenceRequest,
  WireRecentPage,
  WireReleaseDetail,
  WireReleaseFavorite,
  WireReleasePage,
  WireReleasePin,
  WireSearch,
  WireShareCreate,
  WireShareCreated,
  WireShareList,
  WireShareRecipientView,
  WireTrackDetail,
  WireTrackPage,
  WireTrackPin,
  WireUnresolvedList,
  WireUserStateExport,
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

  /** Verified factual relationships (band members, founders, side projects, …). */
  artistRelationships: (artistId: string, signal?: AbortSignal) =>
    melodeeGet<WireArtistRelationshipList>(R.artistRelationships(artistId), signal),

  releases: (params: PageParams = {}, signal?: AbortSignal) => melodeeGet<WireReleasePage>(R.releases() + qs(params), signal),

  release: (releaseId: string, signal?: AbortSignal) => melodeeGet<WireReleaseDetail>(R.release(releaseId), signal),

  tracks: (
    params: PageParams & {
      q?: string;
      artist?: string;
      release?: string;
      genre?: string;
      year?: number;
      sort?: TrackSortField;
      direction?: TrackSortDirection;
    } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WireTrackPage>(R.tracks() + qs(params), signal),

  /**
   * Random Tracks eligible for automatic playback.
   *
   * Not paged: `items` may hold fewer rows than `limit`, including none, when
   * the eligible set is small. `excludeDisliked` defaults to true server-side.
   */
  randomTracks: (
    params: {
      limit?: number;
      genre?: string;
      fromYear?: number;
      toYear?: number;
      excludeDisliked?: boolean;
    } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WireTrackPage>(R.randomTracks() + qs(params), signal),

  track: (trackId: string, signal?: AbortSignal) =>
    melodeeGet<WireTrackDetail>(R.track(trackId), signal),

  search: (q: string, type: 'all' | 'artists' | 'releases' | 'tracks' = 'all', params: PageParams = {}, signal?: AbortSignal) =>
    melodeeGet<WireSearch>(R.search() + qs({ q, type, ...params }), signal),

  genres: (signal?: AbortSignal) => melodeeGet<WireGenreRegistry>(R.genres(), signal),

  autoplay: (seed?: string, limit = 50, signal?: AbortSignal) =>
    melodeeGet<WireAutoplayPage>(R.autoplay() + qs({ seed, limit }), signal),

  // ---- favorites ----

  favorites: (params: PageParams = {}, signal?: AbortSignal) => melodeeGet<WireTrackPage>(R.favorites() + qs(params), signal),

  /** Artist favorites, newest first. */
  favoriteArtists: (params: PageParams = {}, signal?: AbortSignal) =>
    melodeeGet<WireArtistPage>(R.favoriteArtists() + qs(params), signal),

  /** Artist ratings, optionally bounded by a star rating. */
  ratedArtists: (
    params: PageParams & { minRating?: number; maxRating?: number } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WireRatedArtistPage>(R.ratedArtists() + qs(params), signal),

  /** Release ratings, optionally bounded by a star rating. */
  ratedReleases: (
    params: PageParams & { minRating?: number; maxRating?: number } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WireRatedReleasePage>(R.ratedReleases() + qs(params), signal),

  /** Track ratings, optionally bounded by a star rating. */
  ratedTracks: (
    params: PageParams & { minRating?: number; maxRating?: number } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WireRatedTrackPage>(R.ratedTracks() + qs(params), signal),
  favoriteState: (trackId: string, signal?: AbortSignal) => melodeeGet<WireFavorite>(R.favoriteState(trackId), signal),
  addFavorite: (trackId: string) => melodeePut<WireFavorite>(R.favorite(trackId)),
  removeFavorite: (trackId: string) => melodeeDelete<WireFavorite>(R.favorite(trackId)),

  // ---- listener state (favorite, rating, dislike, pin) ----

  listenerState: (trackId: string, signal?: AbortSignal) => melodeeGet<WireListenerState>(R.listenerState(trackId), signal),
  setRating: (trackId: string, rating: number) =>
    melodeePut<void>(R.rating(trackId), { rating } satisfies WireRatingUpdate),
  clearRating: (trackId: string) => melodeeDelete<void>(R.rating(trackId)),
  /** Dislike is a stored state, so the contract spells it `PUT`, not `POST`. */
  setDislike: (trackId: string) => melodeePut<void>(R.dislike(trackId)),
  clearDislike: (trackId: string) => melodeeDelete<void>(R.dislike(trackId)),
  setTrackPin: (trackId: string) => melodeePut<WireTrackPin>(R.trackPin(trackId)),
  removeTrackPin: (trackId: string) => melodeeDelete<WireTrackPin>(R.trackPin(trackId)),

  // Artist and release listener state (contract 1.3.0). Detail responses nest
  // the current facts; these calls change one independent fact at a time.
  addArtistFavorite: (artistId: string) => melodeePut<WireArtistFavorite>(R.artistFavorite(artistId)),
  removeArtistFavorite: (artistId: string) => melodeeDelete<WireArtistFavorite>(R.artistFavorite(artistId)),
  setArtistRating: (artistId: string, rating: number) =>
    melodeePut<void>(R.artistRating(artistId), { rating } satisfies WireRatingUpdate),
  clearArtistRating: (artistId: string) => melodeeDelete<void>(R.artistRating(artistId)),
  setArtistDislike: (artistId: string) => melodeePut<void>(R.artistDislike(artistId)),
  clearArtistDislike: (artistId: string) => melodeeDelete<void>(R.artistDislike(artistId)),
  setArtistPin: (artistId: string) => melodeePut<WireArtistPin>(R.artistPin(artistId)),
  removeArtistPin: (artistId: string) => melodeeDelete<WireArtistPin>(R.artistPin(artistId)),

  addReleaseFavorite: (releaseId: string) => melodeePut<WireReleaseFavorite>(R.releaseFavorite(releaseId)),
  removeReleaseFavorite: (releaseId: string) => melodeeDelete<WireReleaseFavorite>(R.releaseFavorite(releaseId)),
  setReleaseRating: (releaseId: string, rating: number) =>
    melodeePut<void>(R.releaseRating(releaseId), { rating } satisfies WireRatingUpdate),
  clearReleaseRating: (releaseId: string) => melodeeDelete<void>(R.releaseRating(releaseId)),
  setReleaseDislike: (releaseId: string) => melodeePut<void>(R.releaseDislike(releaseId)),
  clearReleaseDislike: (releaseId: string) => melodeeDelete<void>(R.releaseDislike(releaseId)),
  setReleasePin: (releaseId: string) => melodeePut<WireReleasePin>(R.releasePin(releaseId)),
  removeReleasePin: (releaseId: string) => melodeeDelete<WireReleasePin>(R.releasePin(releaseId)),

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

  /** Instance-wide catalog totals and the qualified play count. */
  catalogStats: (signal?: AbortSignal) => melodeeGet<WireCatalogStats>(R.catalogStats(), signal),

  /**
   * The account's complete listener state: Track/Artist/Release favorites,
   * ratings and dislikes, pins, history summaries and owned playlists.
   *
   * One payload is what My Library and the Dashboard's Pinned section need,
   * including facts (Artist/Release dislikes, pins) no list endpoint publishes.
   */
  userStateExport: (signal?: AbortSignal) => melodeeGet<WireUserStateExport>(R.userStateExport(), signal),

  /** Validate and stage a portable state document without writing any state. */
  previewUserStateImport: (input: WireImportPreviewRequest) =>
    melodeePost<WireImportPreviewResponse>(R.userStateImportPreview(), input),

  userStateImports: (params: { limit?: number } = {}, signal?: AbortSignal) =>
    melodeeGet<WireImportPlanList>(R.userStateImports() + qs(params), signal),

  userStateImport: (
    planId: string,
    params: { limit?: number; cursor?: string | null } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WireImportPlanDetail>(R.userStateImport(planId) + qs(params), signal),

  /** Apply one bounded, resumable batch of a previewed plan. */
  applyUserStateImport: (planId: string, input: WireImportApplyRequest) =>
    melodeePost<WireImportApplyResponse>(R.userStateImportApply(planId), input),

  /** Queue the durable background job for a large plan. */
  enqueueUserStateImportJob: (planId: string) =>
    melodeePost<WireQueuedImportJob>(R.userStateImportApplyJob(planId), {}),

  userStateUnresolved: (
    params: { limit?: number; includeResolved?: boolean } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WireUnresolvedList>(R.userStateUnresolved() + qs(params), signal),

  resolveUserStateUnresolved: (unresolvedId: string, trackId: string) =>
    melodeePost<void>(
      R.userStateResolveUnresolved(unresolvedId),
      { trackId } satisfies WireResolveReferenceRequest,
    ),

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

  // ---- dynamic playlist definitions, previews and evaluations ----

  /**
   * Personal dynamic definitions visible to the caller.
   *
   * `state`/`visibility`/`listSort` are server-side filters; passing an
   * evaluation `order` would instead ask the server to evaluate them, which is
   * not what a management list wants.
   */
  playlistDefinitions: (
    params: {
      view?: 'mine' | 'shared';
      q?: string;
      state?: 'active' | 'inactive' | 'all';
      visibility?: 'private' | 'public';
      listSort?: 'title_asc' | 'updated_desc';
      limit?: number;
      cursor?: string | null;
    } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WireDynamicPlaylistPage>(R.playlistDefinitions() + qs(params), signal),

  playlistDefinition: (playlistId: string, signal?: AbortSignal) =>
    melodeeGet<WireDynamicPlaylistDefinitionDocument>(R.playlistDefinition(playlistId), signal),

  /** `POST /playlists/definitions` requires an `Idempotency-Key` header. */
  createDynamicPlaylist: (input: WireDynamicPlaylistCreate, idempotencyKey: string) =>
    melodeePost<WireDynamicPlaylistCreated>(
      R.playlistDefinitions(),
      input,
      undefined,
      { 'Idempotency-Key': idempotencyKey },
    ),

  setDynamicPlaylistActive: (playlistId: string, input: WireDynamicPlaylistActive) =>
    melodeePut<WireDynamicPlaylistRevision>(R.playlistActive(playlistId), input),

  /** Evaluate an unsaved draft; the response is a bounded evaluation page. */
  previewDynamicPlaylist: (input: WirePlaylistPreviewRequest, signal?: AbortSignal) =>
    melodeePost<WirePlaylistEvaluationPage>(R.playlistPreview(), input, signal),

  createPlaylistEvaluation: (
    playlistId: string,
    input: WirePlaylistEvaluationCreate,
    idempotencyKey?: string,
    signal?: AbortSignal,
  ) =>
    melodeePost<WirePlaylistEvaluationPage>(
      R.playlistEvaluations(playlistId),
      input,
      signal,
      idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    ),

  playlistEvaluation: (
    evaluationId: string,
    params: { pageSize?: number; cursor?: string | null } = {},
    signal?: AbortSignal,
  ) => melodeeGet<WirePlaylistEvaluationPage>(R.playlistEvaluation(evaluationId) + qs(params), signal),

  cancelPlaylistEvaluation: (evaluationId: string) =>
    melodeeDelete<void>(R.playlistEvaluation(evaluationId)),

  playlistEvaluationSnapshot: (evaluationId: string, signal?: AbortSignal) =>
    melodeeGet<WirePlaylistSnapshot>(R.playlistEvaluationSnapshot(evaluationId), signal),

  /** Current-account consent for community rating aggregates. */
  communitySharing: (signal?: AbortSignal) =>
    melodeeGet<WireCommunitySharing>(R.communitySharing(), signal),

  setCommunitySharing: (input: WireCommunitySharingUpdate) =>
    melodeePut<WireCommunitySharing>(R.communitySharing(), input),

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
