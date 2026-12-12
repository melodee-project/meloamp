/**
 * Contract-exact fixtures for the Melodee gate.
 *
 * These are typed as the wire types the contract guard checks, so a fixture
 * cannot drift from `contracts/openapi/v1/openapi.json` without the type check
 * failing. Anything that answers as a server capability document in a test goes
 * through here — an invented shape is how a suite ends up green against an API
 * that does not exist.
 */

import type {
  WireArtist,
  WireArtistDetail,
  WireAuthCapabilities,
  WireCapabilities,
  WireCatalogStats,
  WireDynamicPlaylistDefinition,
  WireDynamicPlaylistDefinitionDocument,
  WireListeningStats,
  WireRelease,
  WireReleaseDetail,
  WireDeviceCode,
  WireDeviceToken,
  WirePlaylist,
  WirePlaylistImportResult,
  WireSearch,
  WireTrack,
  WireTrackDetail,
  WireUserStateExport,
} from '../melodee/wire';

/** A server this client can talk to: native `v1`, bearer accepted. */
export const MOCK_CAPABILITIES: WireCapabilities = {
  apiVersion: 'v1',
  serverVersion: '1.4.0',
  authentication: ['bearer', 'cookie'],
  maxPageSize: 500,
  rangeStreaming: true,
  streamValidator: 'sha256',
  playPolicyRevision: 2,
  playMinimumPlayedMs: 30_000,
  playMinimumFractionBasisPoints: 5_000,
  dynamicPlaylists: {
    definitionSchemaVersion: 'melodee-dynamic-playlist/1',
    snapshotSchemaVersion: 'melodee-playlist-snapshot/1',
    supportedOrders: [
      'title_asc',
      'title_desc',
      'random',
      'play_count_desc',
      'last_played_desc',
      'rating_desc',
    ],
    maxTracks: 200,
    maxPageSize: 100,
    evaluationTtlSeconds: 3600,
  },
};

/** The public discovery document every probe reads before a credential exists. */
export const MOCK_AUTH_CAPABILITIES: WireAuthCapabilities = {
  magicLink: { enabled: true },
  recovery: { enabled: true },
  passkey: { enabled: true, rpId: 'melodee.example.test', origin: 'https://melodee.example.test' },
  google: { enabled: false, browserReturnUrl: null },
  browserSessions: true,
  bootstrap: 'complete',
};

/** A server that speaks a different API family. */
export const MOCK_CAPABILITIES_WRONG_API: WireCapabilities = {
  ...MOCK_CAPABILITIES,
  apiVersion: 'v2',
};

/** A server that accepts no credential this app can obtain. */
export const MOCK_CAPABILITIES_NO_BEARER: WireCapabilities = {
  ...MOCK_CAPABILITIES,
  authentication: ['cookie'],
};

/** A pending device grant as `POST /auth/device/code` answers it. */
export const MOCK_DEVICE_CODE: WireDeviceCode = {
  deviceCode: 'device-code-for-tests',
  userCode: 'WQRS-4DP2',
  verificationUri: 'https://melodee.example.test/device',
  expiresIn: 600,
  interval: 2,
};

/** An approved device grant as `POST /auth/device/token` answers it. */
export const MOCK_DEVICE_TOKEN: WireDeviceToken = {
  accessToken: 'bearer-for-tests',
  tokenType: 'Bearer',
  expiresIn: 30 * 24 * 60 * 60,
  scopes: ['catalog.read', 'playback.report'],
};

/** Where a test session lives in storage, so tests can seed or clear it. */
export const MOCK_SESSION_STORAGE = {
  token: 'melodee.deviceToken',
  expiresAt: 'melodee.tokenExpiresAtMillis',
  scopes: 'melodee.tokenScopes',
} as const;

/** Seed a signed-in session for a test. */
export function seedSignedInSession(expiresInMs = 60_000): void {
  localStorage.setItem(MOCK_SESSION_STORAGE.token, 'bearer-for-tests');
  localStorage.setItem(MOCK_SESSION_STORAGE.expiresAt, String(Date.now() + expiresInMs));
  localStorage.setItem(MOCK_SESSION_STORAGE.scopes, JSON.stringify(MOCK_DEVICE_TOKEN.scopes));
}

/** A track as the contract's base `Track` shape. */
export function mockTrack(overrides: Partial<WireTrack> = {}): WireTrack {
  return {
    id: 'track-1',
    title: 'Test Song',
    durationMs: 240_000,
    favorite: false,
    ...overrides,
  };
}

/** A release summary as the contract's `Release` shape (no totals). */
export function mockRelease(overrides: Partial<WireRelease> = {}): WireRelease {
  return {
    id: 'release-1',
    title: 'Test Album',
    kind: 'album',
    classification: 'album',
    originalYear: 2024,
    revision: 1,
    mainArtist: { id: 'artist-1', name: 'Test Artist' },
    ...overrides,
  };
}

/** A track detail; credits and memberships carry artist and album. */
export function mockTrackDetail(overrides: Partial<WireTrackDetail> = {}): WireTrackDetail {
  return {
    ...mockTrack(),
    genres: [],
    membershipTotal: 1,
    membershipsTruncated: false,
    revision: 1,
    credits: [
      {
        artistId: 'artist-1',
        artistName: 'Test Artist',
        role: 'primary',
        position: 0,
        billingText: null,
      },
    ],
    memberships: [
      {
        id: 'membership-1',
        releaseId: 'release-1',
        releaseTitle: 'Test Album',
        releaseKind: 'album',
        discNumber: 1,
        position: 1,
        isAddition: false,
        displayTitle: null,
      },
    ],
    listenerState: { favorite: false, rating: null, disliked: false, pinned: false },
    ...overrides,
  };
}

/** A playlist as the contract's `Playlist` shape. */
export function mockPlaylist(overrides: Partial<WirePlaylist> = {}): WirePlaylist {
  return {
    id: 'playlist-1',
    ownerId: 'account-1',
    title: 'Test Playlist',
    description: null,
    kind: 'static',
    visibility: 'private',
    mqlQuery: null,
    revision: 1,
    entryCount: 0,
    updatedAtMillis: 1_700_000_000_000,
    owned: true,
    artworkUrl: null,
    ...overrides,
  };
}

/** A personal dynamic definition with an explicit, bounded result policy. */
export function mockDynamicPlaylistDefinition(
  overrides: Partial<WireDynamicPlaylistDefinition> = {},
): WireDynamicPlaylistDefinition {
  return {
    id: 'definition-1',
    ownerId: 'account-1',
    managementScope: 'personal',
    title: 'Test Smart Playlist',
    kind: 'dynamic',
    visibility: 'private',
    isActive: true,
    mqlVersion: 'mql/1',
    mqlQuery: 'preference.favorite',
    resultPolicy: { order: 'title_asc', maxTracks: 50 },
    revision: 1,
    updatedAtMillis: 1_700_000_000_000,
    description: null,
    artworkUrl: null,
    permissions: {
      canActivate: true,
      canCopy: true,
      canDelete: true,
      canEdit: true,
      canEvaluate: true,
      canExportDefinition: true,
      canExportSnapshot: true,
      canManageArtwork: true,
      canPreviewDraft: true,
    },
    ...overrides,
  };
}

/** The portable definition document `GET /playlists/{id}/definition` returns. */
export function mockDynamicPlaylistDefinitionDocument(
  overrides: Partial<WireDynamicPlaylistDefinitionDocument> = {},
): WireDynamicPlaylistDefinitionDocument {
  return {
    schema: 'melodee-dynamic-playlist/1',
    source: { namespace: 'melodee', instance: 'test', id: 'definition-1' },
    title: 'Test Smart Playlist',
    kind: 'dynamic',
    visibility: 'private',
    isActive: true,
    mqlVersion: 'mql/1',
    mqlQuery: 'preference.favorite',
    resultPolicy: { order: 'title_asc', maxTracks: 50 },
    ...overrides,
  };
}

/** A paged list payload; the contract's pages carry `items` plus a cursor. */
export function mockPage<T>(items: T[]): { items: T[]; nextCursor: null } {
  return { items, nextCursor: null };
}

/** Search results with nothing found, the starting point for a resolve test. */
export function mockSearch(overrides: Partial<WireSearch> = {}): WireSearch {
  return { artists: [], releases: [], tracks: [], nextCursors: {}, ...overrides };
}

/** What `POST /playlists/import` answers. */
export function mockPlaylistImportResult(overrides: Partial<WirePlaylistImportResult> = {}): WirePlaylistImportResult {
  return { playlistId: 'playlist-1', revision: 2, entriesWritten: 1, replayed: false, ...overrides };
}

/** A small catalog for pages that only need to render something. */
export const MOCK_ARTISTS: WireArtist[] = [
  { id: 'artist-1', name: 'Artist One' },
  { id: 'artist-2', name: 'Artist Two' },
  { id: 'artist-3', name: 'Artist Three' },
];

export const MOCK_RELEASES: WireRelease[] = [
  mockRelease({ id: 'release-1', title: 'Album One', mainArtist: { id: 'artist-1', name: 'Artist One' } }),
  mockRelease({
    id: 'release-2',
    title: 'Album Two',
    originalYear: 2023,
    mainArtist: { id: 'artist-2', name: 'Artist Two' },
  }),
];

/** A release detail with two memberships, for the album play action. */
export const MOCK_RELEASE_DETAIL: WireReleaseDetail = {
  ...MOCK_RELEASES[0]!,
  tracks: [
    {
      id: 'membership-1',
      discNumber: 1,
      isAddition: false,
      position: 1,
      track: { id: 'track-1', title: 'Song One' },
    },
    {
      id: 'membership-2',
      discNumber: 1,
      isAddition: false,
      position: 2,
      track: { id: 'track-2', title: 'Song Two' },
    },
  ],
  listenerState: { favorite: false, rating: null, disliked: false, pinned: false },
};

/** Bare track rows for the songs page. */
export const MOCK_TRACKS: WireTrack[] = [
  { id: 'track-1', title: 'Song One', durationMs: 180_000, favorite: false },
  { id: 'track-2', title: 'Song Two', durationMs: 200_000, favorite: true },
];

/** Artist detail with one release, for the artist page. */
export const MOCK_ARTIST_DETAIL: WireArtistDetail = {
  id: 'artist-1',
  name: 'Artist One',
  kind: 'group',
  aliases: [],
  releaseCount: 1,
  trackCreditCount: 2,
  revision: 1,
  sortName: 'Artist One',
  releases: { items: MOCK_RELEASES, nextCursor: undefined },
  listenerState: { favorite: false, rating: null, disliked: false, pinned: false },
};

/** Track detail used by the song page. */
export const MOCK_TRACK_DETAIL = {
  ...mockTrackDetail(),
  title: 'Song One',
};

export const MOCK_LISTENING_STATS: WireListeningStats = {
  fromMillis: 1_700_000_000_000,
  toMillis: 1_700_086_400_000,
  timezone: 'UTC',
  days: [],
  topArtists: [],
  topReleases: [],
  topTracks: [],
  totals: { plays: 42, playedMillis: 7_200_000, distinctArtists: 3, distinctReleases: 2, distinctTracks: 10 },
};

export const MOCK_CATALOG_STATS: WireCatalogStats = {
  plays: 42,
  artists: 135,
  releases: 78,
  tracks: 732,
  totalDurationMs: 189_460_463,
};

/** The account's portable state, used by My Library and the Dashboard pins. */
export const MOCK_USER_STATE: WireUserStateExport = {
  digest: 'a'.repeat(64),
  document: {
    schema: 'melodee-user-state/1',
    source: { namespace: 'melodee', instance: 'test', exportedAtMillis: 1_700_000_000_000 },
    favorites: [
      { track: { trackId: 'track-1', title: 'Song One', durationMs: 180_000 } },
      { track: { trackId: 'track-2', title: 'Song Two', durationMs: 200_000 } },
    ],
    ratings: [{ track: { trackId: 'track-1', title: 'Song One' }, rating: 4 }],
    dislikes: [],
    artistFavorites: [{ artist: { artistId: 'artist-1', name: 'Artist One' } }],
    artistRatings: [{ artist: { artistId: 'artist-1', name: 'Artist One' }, rating: 5 }],
    releaseFavorites: [{ release: { releaseId: 'release-1', title: 'Album One', artist: 'Artist One' } }],
    releaseRatings: [{ release: { releaseId: 'release-1', title: 'Album One', artist: 'Artist One' }, rating: 4 }],
    artistDislikes: [{ artist: { artistId: 'artist-9', name: 'Disliked Artist' } }],
    releaseDislikes: [{ release: { releaseId: 'release-9', title: 'Disliked Album', artist: 'Disliked Artist' } }],
    trackPins: [{ track: { trackId: 'track-2', title: 'Song Two' } }],
    artistPins: [
      { artist: { artistId: 'artist-1', name: 'Artist One' }, sortOrder: 0 },
      { artist: { artistId: 'artist-2', name: 'Artist Two' }, sortOrder: 1 },
    ],
    releasePins: [
      { release: { releaseId: 'release-2', title: 'Album Two', artist: 'Artist Two' }, sortOrder: 0 },
    ],
    history: { events: [], summaries: [] },
    playlists: [
      { id: 'playlist-1', title: 'Test Playlist', kind: 'static' },
      { id: 'playlist-2', title: 'Another Playlist', kind: 'static' },
    ],
    preferences: { autoplayEnabled: true, preferLossless: false, scrobbleEnabled: true, excludedGenres: [] },
  },
};
