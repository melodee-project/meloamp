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
  WireAuthCapabilities,
  WireCapabilities,
  WireDeviceCode,
  WireDeviceToken,
  WirePlaylist,
  WirePlaylistImportResult,
  WireSearch,
  WireTrack,
  WireTrackDetail,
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
  return { id: 'track-1', title: 'Test Song', durationMs: 240_000, favorite: false, ...overrides };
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
