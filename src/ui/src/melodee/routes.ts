/**
 * Melodee API paths, relative to the same-origin relay base (`/relay/api/v1`).
 *
 * One place spells out the native endpoint layout, so page code reads
 * `MELODEE_ROUTES.playlistEntry(id, entryId)` instead of assembling strings, and
 * a contract change is a one-line fix here. The relay appends everything below
 * `/relay` to the configured server's `/api/v1`, and the server has no
 * compatibility routes: there is nothing else to point at.
 */

const id = (value: string) => encodeURIComponent(value);

/**
 * Sort fields `GET /api/v1/tracks` accepts, and their order in the contract's
 * `sort` enum. Kept here (next to the path table) so `api.ts`, the Tracks page
 * and the contract guard all read the same list; `album`, `genre`, `duration`
 * and `track_number` are rejected by Melodee with `400 invalid_sort`.
 */
export const TRACK_SORT_FIELDS = ['title', 'artist', 'release', 'year'] as const;
export type TrackSortField = (typeof TRACK_SORT_FIELDS)[number];

/** Direction values `GET /api/v1/tracks` accepts (`direction` in the contract). */
export const TRACK_SORT_DIRECTIONS = ['asc', 'desc'] as const;
export type TrackSortDirection = (typeof TRACK_SORT_DIRECTIONS)[number];

export const MELODEE_ROUTES = {
  /** Authenticated service descriptor: paging and play-policy facts. */
  capabilities: () => '/capabilities',
  /**
   * Unauthenticated discovery document. It is what the relay probe reads before
   * any credential exists: `/capabilities` itself requires a bearer, so it can
   * only answer once the device flow has completed.
   */
  authCapabilities: () => '/auth/capabilities',

  // Device Authorization Grant (RFC 8628). Both are unauthenticated.
  deviceCode: () => '/auth/device/code',
  deviceToken: () => '/auth/device/token',

  // Catalog.
  artists: () => '/artists',
  /** Curated release charts. */
  charts: () => '/charts',
  chart: (slug: string) => `/charts/${id(slug)}`,
  artist: (artistId: string) => `/artists/${id(artistId)}`,
  /** Verified factual Artist-to-Artist relationships (Melodee 1.6.0 / ADR-0063). */
  artistRelationships: (artistId: string) => `/artists/${id(artistId)}/relationships`,
  releases: () => '/releases',
  release: (releaseId: string) => `/releases/${id(releaseId)}`,
  tracks: () => '/tracks',
  /** A bounded, uniformly random selection of automatic-playback candidates. */
  randomTracks: () => '/tracks/random',
  track: (trackId: string) => `/tracks/${id(trackId)}`,
  /** Handed to `<audio>`; the relay authenticates it, so the URL holds no secret. */
  trackStream: (trackId: string) => `/tracks/${id(trackId)}/stream`,
  genres: () => '/genres',
  search: () => '/search',
  /** Server-curated radio seeded by one track, or by listener history when omitted. */
  autoplay: () => '/playback/autoplay',

  // Favorites and ratings lists for the listener's library.
  favorites: () => '/favorites',
  favoriteArtists: () => '/favorites/artists',
  ratedArtists: () => '/ratings/artists',
  ratedReleases: () => '/ratings/releases',
  ratedTracks: () => '/ratings/tracks',
  favorite: (trackId: string) => `/tracks/${id(trackId)}/favorite`,
  favoriteState: (trackId: string) => `/tracks/${id(trackId)}/favorite`,

  // Listener state: favorite, rating, dislike and pin are independent facts.
  // Track details nest the state; the paths below mutate one fact at a time.
  listenerState: (trackId: string) => `/tracks/${id(trackId)}/listener-state`,
  rating: (trackId: string) => `/tracks/${id(trackId)}/rating`,
  dislike: (trackId: string) => `/tracks/${id(trackId)}/dislike`,
  trackPin: (trackId: string) => `/tracks/${id(trackId)}/pin`,

  // Artist and release listener state (contract 1.3.0).
  artistFavorite: (artistId: string) => `/artists/${id(artistId)}/favorite`,
  artistRating: (artistId: string) => `/artists/${id(artistId)}/rating`,
  artistDislike: (artistId: string) => `/artists/${id(artistId)}/dislike`,
  artistPin: (artistId: string) => `/artists/${id(artistId)}/pin`,
  releaseFavorite: (releaseId: string) => `/releases/${id(releaseId)}/favorite`,
  releaseRating: (releaseId: string) => `/releases/${id(releaseId)}/rating`,
  releaseDislike: (releaseId: string) => `/releases/${id(releaseId)}/dislike`,
  releasePin: (releaseId: string) => `/releases/${id(releaseId)}/pin`,

  // Playback events and history.
  plays: () => '/plays',
  history: () => '/history',
  recent: () => '/history/recent',
  listeningStats: () => '/stats/listening',
  /** Instance-wide catalog totals and the qualified play count. */
  catalogStats: () => '/stats/catalog',

  /** The account's complete portable listener state (favorites, ratings, pins, ...). */
  userStateExport: () => '/user-state/export',
  /** Validate and stage a portable state file without mutating state. */
  userStateImportPreview: () => '/user-state/import/preview',
  userStateImports: () => '/user-state/imports',
  userStateImport: (planId: string) => `/user-state/imports/${id(planId)}`,
  userStateImportApply: (planId: string) => `/user-state/imports/${id(planId)}/apply`,
  userStateImportApplyJob: (planId: string) => `/user-state/imports/${id(planId)}/apply-job`,
  /** Legacy references that could not be matched to a canonical Track. */
  userStateUnresolved: () => '/user-state/unresolved',
  userStateResolveUnresolved: (unresolvedId: string) =>
    `/user-state/unresolved/${id(unresolvedId)}/resolve`,

  // Playlists (static, dynamic MQL and concert).
  playlists: () => '/playlists',
  playlist: (playlistId: string) => `/playlists/${id(playlistId)}`,
  playlistEntries: (playlistId: string) => `/playlists/${id(playlistId)}/entries`,
  playlistEntry: (playlistId: string, entryId: string) => `/playlists/${id(playlistId)}/entries/${id(entryId)}`,
  playlistOrder: (playlistId: string) => `/playlists/${id(playlistId)}/order`,
  playlistExport: (playlistId: string) => `/playlists/${id(playlistId)}/export`,
  playlistImport: () => '/playlists/import',

  // Dynamic playlist definitions, previews and bounded evaluations (1.2.0+).
  /** Personal dynamic definitions; POST here requires an `Idempotency-Key`. */
  playlistDefinitions: () => '/playlists/definitions',
  playlistDefinition: (playlistId: string) => `/playlists/${id(playlistId)}/definition`,
  playlistActive: (playlistId: string) => `/playlists/${id(playlistId)}/active`,
  /** Evaluate an unsaved draft without saving it. */
  playlistPreview: () => '/playlists/preview',
  playlistEvaluations: (playlistId: string) => `/playlists/${id(playlistId)}/evaluations`,
  playlistEvaluation: (evaluationId: string) => `/playlist-evaluations/${id(evaluationId)}`,
  playlistEvaluationSnapshot: (evaluationId: string) =>
    `/playlist-evaluations/${id(evaluationId)}/snapshot`,
  /** Consent for `community.has_rating` MQL queries. */
  communitySharing: () => '/listener/community-sharing',

  // Melodee Query Language, the server-side engine behind dynamic playlists.
  mqlFields: () => '/mql/fields',
  mqlValidate: () => '/mql/validate',
  mqlExecute: () => '/mql/execute',

  // Shares.
  shares: () => '/shares',
  share: (shareId: string) => `/shares/${id(shareId)}`,
  publicShare: (token: string) => `/public/shares/${id(token)}`,
  publicShareStream: (token: string, trackId: string) => `/public/shares/${id(token)}/tracks/${id(trackId)}/stream`,

  // The presenting credential itself. Of every `/auth/*` route, only this one
  // and `principal` accept a device-grant bearer; the rest are interactive-only.
  principal: () => '/auth/principal',
  automationCredentialSelf: () => '/auth/automation-tokens/self',

  // Notifications.
  notifications: () => '/notifications',
  notificationRead: (notificationId: string) => `/notifications/${id(notificationId)}/read`,
  notificationsReadAll: () => '/notifications/read-all',
} as const;
