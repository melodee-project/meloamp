/**
 * Wire types for the Melodee API.
 *
 * They mirror `api/openapi/v1/openapi.json` (the authoritative contract) with a
 * `Wire` prefix: camelCase members exactly as the server serializes them, `?`
 * where the contract leaves a property optional, and `| null` where the server
 * sends an explicit null. Integers are the server's i64 values read as JS
 * numbers; every timestamp is epoch milliseconds (`*Millis`).
 *
 * The catalog is normalized: a `Track` row is `{id, title, durationMs, favorite}`
 * and carries no artist or release name. Context comes from the enclosing
 * `ReleaseDetail` memberships or from `TrackDetail` credits, so list views fetch
 * it deliberately instead of assuming it is present.
 *
 * When the API artifact changes, change these types in the same commit.
 */

export type { WireAuthCapabilities, WireCapabilities } from './capabilities';

/** @schema ChartSummary */
export interface WireChartSummary {
  id: string;
  slug: string;
  title: string;
  itemCount: number;
  tags: string[];
  isGeneratedPlaylistEnabled: boolean;
  sourceName?: string | null;
  sourceUrl?: string | null;
  year?: number | null;
  description?: string | null;
}

/** @schema ChartItem */
export interface WireChartItem {
  rank: number;
  artistName: string;
  albumTitle: string;
  releaseYear?: number | null;
  releaseId?: string | null;
  releaseTitle?: string | null;
  artworkUrl?: string | null;
}

/** @schema ChartPage */
export interface WireChartPage {
  items: WireChartSummary[];
  nextCursor?: string | null;
}

/** @schema ChartDetail */
export interface WireChartDetail {
  id: string;
  slug: string;
  title: string;
  itemCount: number;
  tags: string[];
  isGeneratedPlaylistEnabled: boolean;
  sourceName?: string | null;
  sourceUrl?: string | null;
  year?: number | null;
  description?: string | null;
  items: WireChartItem[];
}

/** @schema PageArtist */
export interface WireArtistPage {
  items: WireArtist[];
  nextCursor?: string;
}

/** @schema ArtistDetail */
export interface WireArtistDetail {
  aliases: WireArtistAlias[];
  id: string;
  kind: "person" | "group" | "ensemble" | "orchestra" | "choir" | "organization" | "system";
  name: string;
  releaseCount: number;
  releases: WireReleasePage;
  revision: number;
  trackCreditCount: number;
  listenerState?: WireListenerState;
  sortName?: string | null;
}

/** @schema RelationshipEvidence */
export interface WireRelationshipEvidence {
  createdAtMillis: number;
  evidenceSummary: string;
  sourceKind: string;
  confidence?: string;
  recordedBy?: string;
  sourceRef?: string;
}

/**
 * One verified factual Artist-to-Artist relationship (ADR-0063).
 *
 * `relationshipType` is one of `member_of`, `founder_of`, `leader_of`,
 * `contributor_to`, `collaborates_with`, `side_project_of`, `backing_band_of`
 * or `successor_of`; the server also publishes a display `label`, so the client
 * prefers that and localises the type only as a fallback.
 */
/** @schema ArtistRelationship */
export interface WireArtistRelationship {
  createdAtMillis: number;
  direction: string;
  ended: boolean;
  id: string;
  label: string;
  relatedArtistId: string;
  relatedArtistName: string;
  relatedArtistRetired: boolean;
  relationshipType: string;
  sourceArtistId: string;
  targetArtistId: string;
  updatedAtMillis: number;
  verificationStatus: string;
  endDay?: number;
  endMonth?: number;
  endYear?: number;
  evidence?: WireRelationshipEvidence[];
  notes?: string;
  startDay?: number;
  startMonth?: number;
  startYear?: number;
  verifiedAtMillis?: number;
  verifiedBy?: string;
}

/** @schema ArtistRelationshipList */
export interface WireArtistRelationshipList {
  items: WireArtistRelationship[];
}

/** @schema PageRelease */
export interface WireReleasePage {
  items: WireRelease[];
  nextCursor?: string;
}

/** @schema RatedArtist */
export interface WireRatedArtist {
  id: string;
  name: string;
  rating: number;
  ratedAtMillis: number;
}

/** @schema PageRatedArtist */
export interface WireRatedArtistPage {
  items: WireRatedArtist[];
  nextCursor?: string;
}

/** @schema RatedRelease */
export interface WireRatedRelease {
  id: string;
  title: string;
  mainArtist: string;
  rating: number;
  ratedAtMillis: number;
}

/** @schema PageRatedRelease */
export interface WireRatedReleasePage {
  items: WireRatedRelease[];
  nextCursor?: string;
}

/** @schema RatedTrack */
export interface WireRatedTrack {
  id: string;
  title: string;
  rating: number;
  ratedAtMillis: number;
}

/** @schema PageRatedTrack */
export interface WireRatedTrackPage {
  items: WireRatedTrack[];
  nextCursor?: string;
}

/** @schema ReleaseDetail */
export interface WireReleaseDetail {
  classification: string;
  id: string;
  kind: string;
  mainArtist: WireArtist;
  originalYear: number;
  revision: number;
  title: string;
  tracks: WireMembership[];
  listenerState?: WireListenerState;
}

/** @schema PageTrack */
export interface WireTrackPage {
  items: WireTrack[];
  nextCursor?: string;
}

/** @schema TrackDetail */
export interface WireTrackDetail {
  credits: WireTrackCredit[];
  favorite: boolean;
  genres: string[];
  id: string;
  membershipTotal: number;
  memberships: WireTrackMembershipRef[];
  membershipsTruncated: boolean;
  revision: number;
  title: string;
  durationMs?: number | null;
  listenerState?: WireListenerState;
  preferredAsset?: WirePreferredAsset;
}

/** @schema Search */
export interface WireSearch {
  artists: WireArtist[];
  nextCursors: WireSearchCursors;
  releases: WireRelease[];
  tracks: WireTrack[];
}

/** @schema GenreRegistry */
export interface WireGenreRegistry {
  items: WireGenre[];
  registryVersion: number;
}

/** @schema AutoplayPage */
export interface WireAutoplayPage {
  items: WireTrack[];
  policy: WireAutoplayPolicy;
}

/** @schema Favorite */
export interface WireFavorite {
  favorite: boolean;
  trackId: string;
}

/** @schema ArtistFavorite */
export interface WireArtistFavorite {
  artistId: string;
  favorite: boolean;
}

/** @schema ReleaseFavorite */
export interface WireReleaseFavorite {
  favorite: boolean;
  releaseId: string;
}

/**
 * Favorite, rating, dislike and pin are independent listener facts. Melodee
 * nests this shape in artist, release and track details, so the client reads it
 * from the detail response instead of issuing a second state request.
 */
/** @schema ListenerState */
export interface WireListenerState {
  disliked: boolean;
  favorite: boolean;
  pinned: boolean;
  rating: number | null;
}

/** @schema ArtistPin */
export interface WireArtistPin {
  artistId: string;
  pinned: boolean;
}

/** @schema ReleasePin */
export interface WireReleasePin {
  pinned: boolean;
  releaseId: string;
}

/** @schema TrackPin */
export interface WireTrackPin {
  pinned: boolean;
  trackId: string;
}

/** @schema PlayResult */
export interface WirePlayResult {
  eventId: string;
  qualification: string;
  recorded: boolean;
}

/** @schema HistoryPage */
export interface WireHistoryPage {
  items: WireHistoryEvent[];
  nextCursor?: string | null;
}

/** @schema RecentPage */
export interface WireRecentPage {
  items: WireRecentTrack[];
}

/** @schema ListeningStats */
export interface WireListeningStats {
  days: WireListeningDay[];
  fromMillis: number;
  timezone: string;
  toMillis: number;
  topArtists: WireArtistChartRow[];
  topReleases: WireReleaseChartRow[];
  topTracks: WireTrackChartRow[];
  totals: WireListeningTotals;
}

/** @schema CatalogStats */
export interface WireCatalogStats {
  artists: number;
  plays: number;
  releases: number;
  totalDurationMs: number;
  tracks: number;
}

/** @schema PlaylistPage */
export interface WirePlaylistPage {
  items: WirePlaylist[];
  nextCursor?: string | null;
}

/** @schema Playlist */
export interface WirePlaylist {
  entryCount: number;
  id: string;
  kind: "static" | "dynamic" | "concert";
  owned: boolean;
  ownerId: string;
  revision: number;
  title: string;
  updatedAtMillis: number;
  visibility: "private" | "public";
  artworkUrl?: string | null;
  concert?: WirePlaylistConcert | null;
  description?: string | null;
  mqlQuery?: string | null;
}

/** @schema PlaylistDetail */
export interface WirePlaylistDetail {
  entries: WirePlaylistEntry[];
  entryCount: number;
  id: string;
  kind: "static" | "dynamic" | "concert";
  owned: boolean;
  ownerId: string;
  revision: number;
  title: string;
  updatedAtMillis: number;
  visibility: "private" | "public";
  artworkUrl?: string | null;
  concert?: WirePlaylistConcert | null;
  description?: string | null;
  evaluated?: WirePlaylistEvaluation | null;
  mqlQuery?: string | null;
}

/** @schema PlaylistAddedEntry */
export interface WirePlaylistAddedEntry {
  entryId: string;
  revision: number;
}

/** @schema PlaylistRevision */
export interface WirePlaylistRevision {
  revision: number;
}

/** @schema PlaylistExport */
export interface WirePlaylistExport {
  entries: WirePlaylistEntry[];
  exportedAtMillis: number;
  kind: "static" | "dynamic" | "concert";
  playlistId: string;
  revision: number;
  schema: "melodee-playlist/1";
  title: string;
  visibility: "private" | "public";
  concert?: WirePlaylistConcert | null;
  description?: string | null;
  mqlQuery?: string | null;
}

/** @schema PlaylistImportResult */
export interface WirePlaylistImportResult {
  entriesWritten: number;
  playlistId: string;
  replayed: boolean;
  revision: number;
}

/** @schema MqlRegistry */
export interface WireMqlRegistry {
  fields: WireMqlField[];
  version: "mql/1";
}

/** @schema MqlValidation */
export interface WireMqlValidation {
  errors: WireMqlError[];
  valid: boolean;
  version: "mql/1";
  nodeCount?: number | null;
}

/** @schema MqlExecution */
export interface WireMqlExecution {
  items: WireTrack[];
  version: "mql/1";
  nextCursor?: string | null;
}

/** @schema ShareList */
export interface WireShareList {
  items: WireShareSummary[];
}

/** @schema ShareCreated */
export interface WireShareCreated {
  expiresAtMillis: number;
  id: string;
  sharePath: string;
  token: string;
  maxUses?: number | null;
}

/** @schema ShareRecipientView */
export interface WireShareRecipientView {
  expiresAtMillis: number;
  items: WireShareRecipientItem[];
  kind: "playlist" | "release" | "track";
  playbackExpiresAtMillis: number;
  nextCursor?: string | null;
  title?: string | null;
}

/** @schema NotificationInbox */
export interface WireNotificationInbox {
  items: WireInboxNotification[];
}

/** @schema NotificationMarked */
export interface WireNotificationMarked {
  updated: number;
}

/** @schema DeviceCodeResponse */
export interface WireDeviceCode {
  deviceCode: string;
  expiresIn: number;
  interval: number;
  userCode: string;
  verificationUri: string;
}

/** @schema DeviceTokenResponse */
export interface WireDeviceToken {
  accessToken: string;
  expiresIn: number;
  scopes: WireAutomationScope[];
  tokenType: string;
}

/** @schema Error */
export interface WireApiError {
  error: { code: string; message: string; fields: Record<string, unknown>[] };
}

/** @schema Artist */
export interface WireArtist {
  id: string;
  name: string;
}

/** @schema ArtistAlias */
export interface WireArtistAlias {
  name: string;
  scope: string;
}

/** @schema Release */
export interface WireRelease {
  classification: string;
  id: string;
  kind: string;
  mainArtist: WireArtist;
  originalYear: number;
  revision: number;
  title: string;
}

/** @schema Membership */
export interface WireMembership {
  discNumber: number;
  id: string;
  isAddition: boolean;
  position: number;
  track: WireTrackRef;
  displayTitle?: string;
}

/** @schema Track */
export interface WireTrack {
  favorite: boolean;
  id: string;
  title: string;
  durationMs?: number | null;
}

/** @schema PreferredAsset */
export interface WirePreferredAsset {
  digest: string;
  format: string;
  id: string;
  playable: boolean;
  streamUrl: string;
}

/** @schema TrackCredit */
export interface WireTrackCredit {
  artistId: string;
  artistName: string;
  position: number;
  role: string;
  billingText?: string | null;
}

/** @schema TrackMembershipRef */
export interface WireTrackMembershipRef {
  discNumber: number;
  id: string;
  isAddition: boolean;
  position: number;
  releaseId: string;
  releaseKind: string;
  releaseTitle: string;
  displayTitle?: string | null;
}

/** @schema SearchCursors */
export interface WireSearchCursors {
  artists?: string | null;
  releases?: string | null;
  tracks?: string | null;
}

/** @schema Genre */
export interface WireGenre {
  extension: boolean;
  id: string;
  id3Index: number;
  name: string;
}

/** @schema AutoplayPolicy */
export interface WireAutoplayPolicy {
  affectsExplicitPlayback: boolean;
  enabled: boolean;
  excludedGenres: number;
  excludesDisliked: boolean;
}

/** @schema HistoryEvent */
export interface WireHistoryEvent {
  id: string;
  occurredAtMillis: number;
  playedMillis: number;
  source: string;
  title: string;
  trackId: string;
}

/** @schema RecentTrack */
export interface WireRecentTrack {
  lastPlayedAtMillis: number;
  playCount: number;
  title: string;
  trackId: string;
}

/** @schema ListeningTotals */
export interface WireListeningTotals {
  distinctArtists: number;
  distinctReleases: number;
  distinctTracks: number;
  playedMillis: number;
  plays: number;
}

/** @schema ListeningDay */
export interface WireListeningDay {
  date: string;
  playedMillis: number;
  plays: number;
}

/** @schema TrackChartRow */
export interface WireTrackChartRow {
  playedMillis: number;
  plays: number;
  title: string;
  trackId: string;
}

/** @schema ArtistChartRow */
export interface WireArtistChartRow {
  artistId: string;
  name: string;
  playedMillis: number;
  plays: number;
}

/** @schema ReleaseChartRow */
export interface WireReleaseChartRow {
  playedMillis: number;
  plays: number;
  releaseId: string;
  title: string;
}

/** @schema PlaylistConcert */
export interface WirePlaylistConcert {
  artistId?: string | null;
  city?: string | null;
  date?: string | null;
  venue?: string | null;
}

/** @schema PlaylistEntry */
export interface WirePlaylistEntry {
  available: boolean;
  id: string;
  position: number;
  title: string;
  trackId: string;
  note?: string | null;
  section?: string | null;
}

/** @schema PlaylistEvaluation */
export interface WirePlaylistEvaluation {
  items: WireTrack[];
  nextCursor?: string | null;
}

/** @schema MqlField */
export interface WireMqlField {
  description: string;
  kind: "string" | "int" | "bool";
  name: string;
  nullable: boolean;
  cost?: "indexed" | "related" | "aggregate";
  scope?: "catalog" | "current_listener" | "community";
  sortable?: boolean;
}

/** @schema MqlError */
export interface WireMqlError {
  code: string;
  end: number;
  message: string;
  start: number;
}

/** @schema ShareSummary */
export interface WireShareSummary {
  createdAtMillis: number;
  expiresAtMillis: number;
  id: string;
  revoked: boolean;
  targetId: string;
  targetKind: "playlist" | "release" | "track";
  useCount: number;
  lastUsedMillis?: number | null;
  maxUses?: number | null;
  title?: string | null;
}

/** @schema ShareRecipientItem */
export interface WireShareRecipientItem {
  playable: boolean;
  title: string;
  trackId: string;
  discNumber?: number | null;
  durationMillis?: number | null;
  note?: string | null;
  position?: number | null;
  section?: string | null;
  streamPath?: string | null;
}

/** @schema InboxNotification */
export interface WireInboxNotification {
  createdAtMillis: number;
  eventKind: string;
  id: string;
  occurrences: number;
  severity: "info" | "warning" | "critical";
  summary: string;
  lastOccurredAtMillis?: number | null;
  readAtMillis?: number | null;
}

/**
 * Automation scope payload. The contract exposes no fields today; it is a
 * document the client must tolerate rather than model, so it is an open record.
 */
/** @schema AutomationScope */
export type WireAutomationScope =
  | 'catalog.read'
  | 'catalog.favorite.write'
  | 'playback.report'
  | 'reporting.read'
  | 'operations.read'
  | 'operations.write'
  | 'catalog.admin.read'
  | 'catalog.admin.write'
  | 'providers.read'
  | 'providers.write'
  | 'listener.read'
  | 'listener.write';

/** @schema TrackRef */
export interface WireTrackRef {
  id: string;
  title: string;
}

/** `GET /api/v1/auth/principal` — the account behind the presented credential. */
/** @schema Principal */
export interface WirePrincipal {
  accountId: string;
  /** Present but null for an automation credential that never proved interactive auth. */
  authenticatedAtMillis: number | null;
  /** Scopes of the automation credential in use; null for an interactive session. */
  automationScopes: string[] | null;
  /** Account capabilities, e.g. `admin_accounts`; not implied by any scope. */
  capabilities: string[];
  displayName: string;
  status: "active" | "disabled";
}

/* ------------------------------------------------------------------ *
 * Request bodies. The client sends these shapes and nothing else; the
 * contract guard test (`contract.test.ts`) checks every field against
 * `contracts/openapi/v1/openapi.json`.
 * ------------------------------------------------------------------ */

/** @schema DeviceCodeRequest */
export interface WireDeviceCodeRequest {
  clientId: string;
  scopes: string[];
}

/** @schema PlayRequest */
export interface WirePlayRequest {
  /** Client-generated idempotency key; a replay is acknowledged, not double-counted. */
  eventId: string;
  trackId: string;
  /** Milliseconds actually played. */
  playedMs: number;
  completion: 'completed' | 'skipped' | 'interrupted' | 'unknown';
  occurredAtMillis?: number;
}

/** @schema RatingUpdate */
export interface WireRatingUpdate {
  /** 1..5. */
  rating: number;
}

/** @schema PlaylistCreate */
export interface WirePlaylistCreate {
  title: string;
  description?: string | null;
  kind: 'static' | 'dynamic' | 'concert';
  visibility?: 'private' | 'public';
  mqlQuery?: string;
  concert?: WirePlaylistConcert;
}

/** @schema DynamicPlaylistResultPolicy */
export interface WireDynamicPlaylistResultPolicy {
  maxTracks: number;
  order: "title_asc" | "title_desc" | "random" | "play_count_desc" | "last_played_desc" | "rating_desc";
}

/** @schema DynamicPlaylistPermissions */
export interface WireDynamicPlaylistPermissions {
  canActivate: boolean;
  canCopy: boolean;
  canDelete: boolean;
  canEdit: boolean;
  canEvaluate: boolean;
  canExportDefinition: boolean;
  canExportSnapshot: boolean;
  canManageArtwork: boolean;
  canPreviewDraft: boolean;
}

/** @schema DynamicPlaylistDefinition */
export interface WireDynamicPlaylistDefinition {
  id: string;
  ownerId: string;
  managementScope: "personal" | "catalog";
  title: string;
  kind: "dynamic";
  visibility: "private" | "public";
  isActive: boolean;
  mqlVersion: "mql/1";
  mqlQuery: string | null;
  resultPolicy: WireDynamicPlaylistResultPolicy | null;
  revision: number;
  updatedAtMillis: number;
  description?: string | null;
  artworkUrl?: string | null;
  permissions: WireDynamicPlaylistPermissions;
}

/** @schema DynamicPlaylistPage */
export interface WireDynamicPlaylistPage {
  items: WireDynamicPlaylistDefinition[];
  nextCursor?: string | null;
}

/** @schema DynamicPlaylistDefinitionSource */
export interface WireDynamicPlaylistDefinitionSource {
  namespace: string;
  instance: string;
  id: string;
}

/**
 * `GET /playlists/{id}/definition` — the portable, readable definition body.
 *
 * It is a document, not the management row: it carries no id, revision or
 * permissions, and it is only produced for a definition that has a result
 * policy (a legacy null-policy definition answers 409).
 */
/** @schema DynamicPlaylistDefinitionDocument */
export interface WireDynamicPlaylistDefinitionDocument {
  schema: "melodee-dynamic-playlist/1";
  source: WireDynamicPlaylistDefinitionSource;
  title: string;
  kind: "dynamic";
  visibility: "private" | "public";
  isActive: boolean;
  mqlVersion: "mql/1";
  mqlQuery: string;
  resultPolicy: WireDynamicPlaylistResultPolicy;
  description?: string | null;
}

/** @schema DynamicPlaylistCreate */
export interface WireDynamicPlaylistCreate {
  title: string;
  mqlQuery: string;
  resultPolicy: WireDynamicPlaylistResultPolicy;
  description?: string | null;
  visibility?: "private" | "public";
  isActive?: boolean;
  mqlVersion?: "mql/1";
}

/** @schema DynamicPlaylistUpdate */
export interface WireDynamicPlaylistUpdate {
  revision: number;
  title: string;
  mqlQuery: string;
  resultPolicy: WireDynamicPlaylistResultPolicy;
  description?: string | null;
  visibility?: "private" | "public";
  isActive?: boolean;
  mqlVersion?: "mql/1";
}

/** @schema DynamicPlaylistActive */
export interface WireDynamicPlaylistActive {
  revision: number;
  isActive: boolean;
}

/** @schema DynamicPlaylistRevision */
export interface WireDynamicPlaylistRevision {
  revision: number;
}

/** @schema DynamicPlaylistCreated */
export interface WireDynamicPlaylistCreated {
  playlistId: string;
  revision: number;
  replayed: boolean;
}

/** @schema PlaylistPreviewRequest */
export interface WirePlaylistPreviewRequest {
  title: string;
  mqlQuery: string;
  resultPolicy: WireDynamicPlaylistResultPolicy;
  description?: string | null;
  visibility?: "private" | "public";
  isActive?: boolean;
  mqlVersion?: "mql/1";
  mode?: "explicit" | "automatic";
  pageSize?: number;
}

/** @schema PlaylistEvaluationCreate */
export interface WirePlaylistEvaluationCreate {
  revision: number;
  mode?: "explicit" | "automatic";
  pageSize?: number;
}

/** @schema PlaylistEvaluationItem */
export interface WirePlaylistEvaluationItem {
  occurrenceId: string;
  ordinal: number;
  trackId: string;
  title: string;
  available: boolean;
  durationMillis?: number | null;
}

/** @schema PlaylistEvaluationPage */
export interface WirePlaylistEvaluationPage {
  evaluationId: string;
  evaluatedAtMillis: number;
  expiresAtMillis: number;
  mode: "explicit" | "automatic";
  appliedPolicy: WireDynamicPlaylistResultPolicy;
  resultCount: number;
  hasMoreMatches: boolean;
  knownDurationMillis: number;
  unknownDurationCount: number;
  items: WirePlaylistEvaluationItem[];
  draftDigest?: string | null;
  nextCursor?: string | null;
  revision?: number | null;
  sourcePlaylistId?: string | null;
}

/** @schema PlaylistSnapshotTrack */
export interface WirePlaylistSnapshotTrack {
  namespace: string;
  instance: string;
  id: string;
  capturedTitle: string;
  artist?: string | null;
  capturedDurationMillis?: number | null;
  release?: string | null;
}

/** @schema PlaylistSnapshotEntry */
export interface WirePlaylistSnapshotEntry {
  occurrenceId: string;
  ordinal: number;
  available: boolean;
  track: WirePlaylistSnapshotTrack;
}

/** @schema PlaylistSnapshotSource */
export interface WirePlaylistSnapshotSource {
  namespace: string;
  instance: string;
  id: string;
  revision?: number | null;
}

/** @schema PlaylistSnapshot */
export interface WirePlaylistSnapshot {
  schema: "melodee-playlist-snapshot/1";
  kind: "static";
  source: WirePlaylistSnapshotSource;
  evaluationId: string;
  evaluatedAtMillis: number;
  exportedAtMillis: number;
  selectionMode: "explicit" | "automatic";
  resultPolicy: WireDynamicPlaylistResultPolicy;
  entries: WirePlaylistSnapshotEntry[];
}

/** @schema CommunitySharing */
export interface WireCommunitySharing {
  shareRatingsWithCommunity: boolean;
  revision: number;
  updatedAtMillis: number;
}

/** @schema CommunitySharingUpdate */
export interface WireCommunitySharingUpdate {
  shareRatingsWithCommunity: boolean;
  revision: number;
}

/** @schema PlaylistUpdate */
export interface WirePlaylistUpdate {
  revision: number;
  title?: string;
  description?: string | null;
  visibility?: 'private' | 'public';
  mqlQuery?: string;
  concert?: WirePlaylistConcert;
  resultPolicy?: WireDynamicPlaylistResultPolicy | null;
}

/** @schema PlaylistEntryCreate */
export interface WirePlaylistEntryCreate {
  revision: number;
  trackId: string;
  position?: number;
  section?: string;
  note?: string;
}

/** @schema PlaylistEntryMove */
export interface WirePlaylistEntryMove {
  revision: number;
  position: number;
  section?: string | null;
  note?: string | null;
}

/** @schema PlaylistReorder */
export interface WirePlaylistReorder {
  revision: number;
  entryIds: string[];
}

/** @schema PlaylistImportEntry */
export interface WirePlaylistImportEntry {
  trackId: string;
  section?: string;
  note?: string;
}

/** @schema PlaylistImport */
export interface WirePlaylistImport {
  /** `create` makes the playlist from `playlist`; the others target `playlistId`. */
  mode: 'create' | 'append' | 'replace';
  idempotencyKey: string;
  playlistId?: string;
  revision?: number;
  playlist?: WirePlaylistCreate;
  entries: WirePlaylistImportEntry[];
}

/** @schema MqlValidateRequest */
export interface WireMqlValidateRequest {
  query: string;
}

/** @schema MqlExecuteRequest */
export interface WireMqlExecuteRequest {
  query: string;
  limit?: number;
  cursor?: string;
}

/** @schema ShareCreate */
export interface WireShareCreate {
  targetKind: 'playlist' | 'release' | 'track';
  targetId: string;
  expiresInDays?: number;
  maxUses?: number;
}

// ---- Portable listener state (`GET /user-state/export`) ----
//
// The document is the account's complete preference inventory: Track, Artist
// and Release facts plus pins and playlists. It is the only endpoint that
// publishes Artist/Release dislikes and every pin, so My Library reads its
// counts from one payload instead of paging many list endpoints.

/** @schema UserStateExport */
export interface WireUserStateExport {
  document: WireUserStateDocument;
  digest: string;
}

/** @schema UserStateDocument */
export interface WireUserStateDocument {
  schema: 'melodee-user-state/1';
  source: WirePortableSource;
  favorites?: WirePortableFavorite[];
  ratings?: WirePortableRating[];
  dislikes?: WirePortableDislike[];
  artistFavorites?: WirePortableArtistFavorite[];
  artistRatings?: WirePortableArtistRating[];
  releaseFavorites?: WirePortableReleaseFavorite[];
  releaseRatings?: WirePortableReleaseRating[];
  artistDislikes?: WirePortableArtistDislike[];
  releaseDislikes?: WirePortableReleaseDislike[];
  trackPins?: WirePortableTrackPin[];
  artistPins?: WirePortableArtistPin[];
  releasePins?: WirePortableReleasePin[];
  history?: WirePortableHistory;
  playlists?: WirePortablePlaylist[];
  preferences?: WirePortablePreferences | null;
}

/** @schema PortableSource */
export interface WirePortableSource {
  namespace?: string;
  instance?: string;
  exportedAtMillis?: number;
}

/** @schema PortableTrackRef */
export interface WirePortableTrackRef {
  trackId?: string | null;
  legacyRef?: string | null;
  title?: string | null;
  artist?: string | null;
  release?: string | null;
  durationMs?: number | null;
}

/** @schema PortableArtistRef */
export interface WirePortableArtistRef {
  artistId?: string | null;
  legacyRef?: string | null;
  name?: string | null;
}

/** @schema PortableReleaseRef */
export interface WirePortableReleaseRef {
  releaseId?: string | null;
  legacyRef?: string | null;
  title?: string | null;
  artist?: string | null;
}

/** @schema PortableFavorite */
export interface WirePortableFavorite {
  track?: WirePortableTrackRef;
  favoritedAtMillis?: number | null;
}

/** @schema PortableRating */
export interface WirePortableRating {
  track?: WirePortableTrackRef;
  rating?: number;
  ratedAtMillis?: number | null;
}

/** @schema PortableDislike */
export interface WirePortableDislike {
  track?: WirePortableTrackRef;
  dislikedAtMillis?: number | null;
}

/** @schema PortableArtistFavorite */
export interface WirePortableArtistFavorite {
  artist: WirePortableArtistRef;
  favoritedAtMillis?: number | null;
}

/** @schema PortableArtistRating */
export interface WirePortableArtistRating {
  artist: WirePortableArtistRef;
  rating: number;
  ratedAtMillis?: number | null;
}

/** @schema PortableArtistDislike */
export interface WirePortableArtistDislike {
  artist: WirePortableArtistRef;
  dislikedAtMillis?: number | null;
}

/** @schema PortableArtistPin */
export interface WirePortableArtistPin {
  artist: WirePortableArtistRef;
  pinnedAtMillis?: number | null;
  sortOrder?: number | null;
}

/** @schema PortableReleaseFavorite */
export interface WirePortableReleaseFavorite {
  release: WirePortableReleaseRef;
  favoritedAtMillis?: number | null;
}

/** @schema PortableReleaseRating */
export interface WirePortableReleaseRating {
  release: WirePortableReleaseRef;
  rating: number;
  ratedAtMillis?: number | null;
}

/** @schema PortableReleaseDislike */
export interface WirePortableReleaseDislike {
  release: WirePortableReleaseRef;
  dislikedAtMillis?: number | null;
}

/** @schema PortableReleasePin */
export interface WirePortableReleasePin {
  release: WirePortableReleaseRef;
  pinnedAtMillis?: number | null;
  sortOrder?: number | null;
}

/** @schema PortableTrackPin */
export interface WirePortableTrackPin {
  track: WirePortableTrackRef;
  pinnedAtMillis?: number | null;
  sortOrder?: number | null;
}

/** @schema PortableConcert */
export interface WirePortableConcert {
  artistId?: string | null;
  date?: string | null;
  venue?: string | null;
  city?: string | null;
}

/** @schema PortablePlaylistEntry */
export interface WirePortablePlaylistEntry {
  track?: WirePortableTrackRef;
  section?: string | null;
  note?: string | null;
}

/** @schema PortablePlaylist */
export interface WirePortablePlaylist {
  id?: string | null;
  title?: string;
  description?: string | null;
  kind?: 'static' | 'dynamic' | 'concert';
  visibility?: 'private' | 'public' | null;
  mqlQuery?: string | null;
  concert?: WirePortableConcert | null;
  entries?: WirePortablePlaylistEntry[];
}

/** @schema PortableHistoryEvent */
export interface WirePortableHistoryEvent {
  id?: string;
  track?: WirePortableTrackRef;
  occurredAtMillis?: number;
  playedMs?: number;
  source?: string | null;
  qualification?: string | null;
}

/** @schema PortableHistorySummary */
export interface WirePortableHistorySummary {
  track?: WirePortableTrackRef;
  playCount?: number;
  playedMs?: number | null;
  lastPlayedAtMillis?: number | null;
}

/** @schema PortableHistory */
export interface WirePortableHistory {
  events?: WirePortableHistoryEvent[];
  summaries?: WirePortableHistorySummary[];
}

/** @schema PortablePreferences */
export interface WirePortablePreferences {
  autoplayEnabled?: boolean;
  preferLossless?: boolean;
  scrobbleEnabled?: boolean;
  excludedGenres?: string[];
}

/* ------------------------------------------------------------------ *
 * Portable user-state import and unresolved reconciliation.
 * ------------------------------------------------------------------ */

/** @schema ImportPlan */
export interface WireImportPlan {
  id: string;
  targetAccountId: string;
  createdBy: string;
  sourceNamespace: string;
  sourceInstance: string;
  schemaVersion: string;
  contentDigest: string;
  status: "preview" | "applied" | "failed";
  itemCount: number;
  appliedCount: number;
  conflictCount: number;
  unresolvedCount: number;
  cursorOrdinal: number;
  planRevision: number;
  createdAtMillis: number;
  appliedAtMillis?: number | null;
}

/** @schema ImportPlanItem */
export interface WireImportPlanItem {
  ordinal: number;
  kind: "favorite" | "rating" | "dislike" | "history_event" | "history_summary" | "playlist" | "preference";
  decision: "apply" | "applied" | "skip_newer" | "conflict" | "unresolved" | "skipped";
  detail?: string | null;
  sourceRef?: string | null;
}

/** @schema ImportStats */
export interface WireImportStats {
  total: number;
  added: number;
  alreadyExisted: number;
  conflicts: number;
  pending: number;
  unresolved: number;
  missingTracks: number;
  missingArtists: number;
  missingReleases: number;
  foundPercent: number;
  completedPercent: number;
}

/** @schema ImportPreviewResponse */
export interface WireImportPreviewResponse {
  plan: WireImportPlan;
  replayed: boolean;
  stats: WireImportStats;
  conflicts: WireImportPlanItem[];
  unresolved: WireImportPlanItem[];
}

/** @schema ImportPlanDetail */
export interface WireImportPlanDetail {
  plan: WireImportPlan;
  stats: WireImportStats;
  items: WireImportPlanItem[];
  nextCursor?: number | null;
}

/** @schema ImportPlanList */
export interface WireImportPlanList {
  items: WireImportPlan[];
}

/** @schema LegacyMapping */
export interface WireLegacyMapping {
  legacyRef: string;
  trackId: string;
}

/** @schema ImportPreviewRequest */
export interface WireImportPreviewRequest {
  document: WireUserStateDocument;
  mappings?: WireLegacyMapping[];
  targetAccountId?: string | null;
  idempotencyKey?: string | null;
}

/** @schema ImportApplyRequest */
export interface WireImportApplyRequest {
  planRevision: number;
  limit?: number;
}

/** @schema ImportApplyResponse */
export interface WireImportApplyResponse {
  status: "preview" | "applied" | "failed";
  appliedNow: number;
  remaining: number;
  planRevision: number;
  appliedTotal: number;
}

/** @schema QueuedImportJob */
export interface WireQueuedImportJob {
  jobId: string;
}

/** @schema UnresolvedReference */
export interface WireUnresolvedReference {
  id: string;
  legacyRef: string;
  firstSeenMillis: number;
  hints?: string | null;
  resolvedTrackId?: string | null;
}

/** @schema UnresolvedList */
export interface WireUnresolvedList {
  items: WireUnresolvedReference[];
}

/** @schema ResolveReferenceRequest */
export interface WireResolveReferenceRequest {
  trackId: string;
}
