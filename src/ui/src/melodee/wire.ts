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

export type {
  WireAuthenticationCapability,
  WireCapabilities,
  WireDeviceAuthorizationCapability,
} from './capabilities';

export interface WireArtistPage {
  items: WireArtist[];
  nextCursor?: string;
}

export interface WireArtistDetail {
  aliases: WireArtistAlias[];
  id: string;
  kind: "person" | "group" | "ensemble" | "orchestra" | "choir" | "organization" | "system";
  name: string;
  releaseCount: number;
  releases: WireReleasePage;
  revision: number;
  trackCreditCount: number;
  sortName?: string | null;
}

export interface WireReleasePage {
  items: WireRelease[];
  nextCursor?: string;
}

export interface WireReleaseDetail {
  classification: string;
  id: string;
  kind: string;
  mainArtist: WireArtist;
  originalYear: number;
  revision: number;
  title: string;
  tracks: WireMembership[];
}

export interface WireTrackPage {
  items: WireTrack[];
  nextCursor?: string;
}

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
  preferredAsset?: WirePreferredAsset;
}

export interface WireSearch {
  artists: WireArtist[];
  nextCursors: WireSearchCursors;
  releases: WireRelease[];
  tracks: WireTrack[];
}

export interface WireGenreRegistry {
  items: WireGenre[];
  registryVersion: number;
}

export interface WireAutoplayPage {
  items: WireTrack[];
  policy: WireAutoplayPolicy;
}

export interface WireFavorite {
  favorite: boolean;
  trackId: string;
}

/** Favorite, rating and dislike are independent facts on the canonical Track. */
export interface WireTrackListenerState {
  disliked: boolean;
  favorite: boolean;
  rating: number | null;
}

export interface WirePlayResult {
  eventId: string;
  qualification: string;
  recorded: boolean;
}

export interface WireHistoryPage {
  items: WireHistoryEvent[];
  nextCursor?: string | null;
}

export interface WireRecentPage {
  items: WireRecentTrack[];
}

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

export interface WirePlaylistPage {
  items: WirePlaylist[];
  nextCursor?: string | null;
}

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

export interface WirePlaylistAddedEntry {
  entryId: string;
  revision: number;
}

export interface WirePlaylistRevision {
  revision: number;
}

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

export interface WirePlaylistImportResult {
  entriesWritten: number;
  playlistId: string;
  replayed: boolean;
  revision: number;
}

export interface WireMqlRegistry {
  fields: WireMqlField[];
  version: "mql/1";
}

export interface WireMqlValidation {
  errors: WireMqlError[];
  valid: boolean;
  version: "mql/1";
  nodeCount?: number | null;
}

export interface WireMqlExecution {
  items: WireTrack[];
  version: "mql/1";
  nextCursor?: string | null;
}

export interface WireShareList {
  items: WireShareSummary[];
}

export interface WireShareCreated {
  expiresAtMillis: number;
  id: string;
  sharePath: string;
  token: string;
  maxUses?: number | null;
}

export interface WireShareRecipientView {
  expiresAtMillis: number;
  items: WireShareRecipientItem[];
  kind: "playlist" | "release" | "track";
  playbackExpiresAtMillis: number;
  nextCursor?: string | null;
  title?: string | null;
}

export interface WireNotificationInbox {
  items: WireInboxNotification[];
}

export interface WireNotificationMarked {
  updated: number;
}

export interface WireDeviceCode {
  deviceCode: string;
  expiresIn: number;
  interval: number;
  userCode: string;
  verificationUri: string;
}

export interface WireDeviceToken {
  accessToken: string;
  expiresIn: number;
  scopes: WireAutomationScope[];
  tokenType: string;
}

export interface WireApiError {
  error: { code: string; message: string; fields: Record<string, unknown>[] };
}

export interface WireArtist {
  id: string;
  name: string;
}

export interface WireArtistAlias {
  name: string;
  scope: string;
}

export interface WireRelease {
  classification: string;
  id: string;
  kind: string;
  mainArtist: WireArtist;
  originalYear: number;
  revision: number;
  title: string;
}

export interface WireMembership {
  discNumber: number;
  id: string;
  isAddition: boolean;
  position: number;
  track: WireTrackRef;
  displayTitle?: string;
}

export interface WireTrack {
  favorite: boolean;
  id: string;
  title: string;
  durationMs?: number | null;
}

export interface WirePreferredAsset {
  digest: string;
  format: string;
  id: string;
  playable: boolean;
  streamUrl: string;
}

export interface WireTrackCredit {
  artistId: string;
  artistName: string;
  position: number;
  role: string;
  billingText?: string | null;
}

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

export interface WireSearchCursors {
  artists?: string | null;
  releases?: string | null;
  tracks?: string | null;
}

export interface WireGenre {
  extension: boolean;
  id: string;
  id3Index: number;
  name: string;
}

export interface WireAutoplayPolicy {
  affectsExplicitPlayback: boolean;
  enabled: boolean;
  excludedGenres: number;
  excludesDisliked: boolean;
}

export interface WireHistoryEvent {
  id: string;
  occurredAtMillis: number;
  playedMillis: number;
  source: string;
  title: string;
  trackId: string;
}

export interface WireRecentTrack {
  lastPlayedAtMillis: number;
  playCount: number;
  title: string;
  trackId: string;
}

export interface WireListeningTotals {
  distinctArtists: number;
  distinctReleases: number;
  distinctTracks: number;
  playedMillis: number;
  plays: number;
}

export interface WireListeningDay {
  date: string;
  playedMillis: number;
  plays: number;
}

export interface WireTrackChartRow {
  playedMillis: number;
  plays: number;
  title: string;
  trackId: string;
}

export interface WireArtistChartRow {
  artistId: string;
  name: string;
  playedMillis: number;
  plays: number;
}

export interface WireReleaseChartRow {
  playedMillis: number;
  plays: number;
  releaseId: string;
  title: string;
}

export interface WirePlaylistConcert {
  artistId?: string | null;
  city?: string | null;
  date?: string | null;
  venue?: string | null;
}

export interface WirePlaylistEntry {
  available: boolean;
  id: string;
  position: number;
  title: string;
  trackId: string;
  note?: string | null;
  section?: string | null;
}

export interface WirePlaylistEvaluation {
  items: WireTrack[];
  nextCursor?: string | null;
}

export interface WireMqlField {
  description: string;
  kind: "string" | "int" | "bool";
  name: string;
  nullable: boolean;
}

export interface WireMqlError {
  code: string;
  end: number;
  message: string;
  start: number;
}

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
export type WireAutomationScope = Record<string, unknown>;

export interface WireTrackRef {
  id: string;
  title: string;
}


/** `GET /api/v1/auth/principal` — the account behind the presented credential. */
export interface WirePrincipal {
  accountId: string;
  authenticatedAtMillis?: number | null;
  automationScopes?: (string | null)[] | null;
  capabilities: string[];
  displayName: string;
  status: "active" | "disabled";
}
