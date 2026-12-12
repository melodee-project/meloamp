/**
 * A `fetch` stand-in for the loopback relay.
 *
 * The device flow (`melodee/http.ts`) talks to the relay with `fetch`, while the
 * pages' transport is axios — so `axios-mock-adapter` alone leaves sign-in
 * requests hitting the real network and failing in ways that look like app bugs.
 * This stub answers the relay's API and session routes with Melodee-shaped
 * payloads so tests exercise the real code paths.
 *
 * Install it with `setupRelayFetchMock()` (done by `setupApiMock()`); every
 * unmatched route answers 404 with a Melodee error body rather than silently
 * succeeding, so a wrong path shows up as a failure.
 */

import { vi } from 'vitest';
import {
  MOCK_ARTISTS,
  MOCK_ARTIST_DETAIL,
  MOCK_AUTH_CAPABILITIES,
  MOCK_CAPABILITIES,
  MOCK_CATALOG_STATS,
  MOCK_DEVICE_CODE,
  MOCK_LISTENING_STATS,
  MOCK_RELEASE_DETAIL,
  MOCK_RELEASES,
  MOCK_TRACKS,
  MOCK_TRACK_DETAIL,
  MOCK_USER_STATE,
  mockPage,
  mockPlaylist,
} from './melodeeFixtures';

/** A Melodee device-code response; the long interval keeps tests from polling. */
export const RELAY_DEVICE_CODE = MOCK_DEVICE_CODE;

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

/** A JSON response for a route override. */
export function relayJson(status: number, body: unknown): Response {
  return jsonResponse(status, body);
}

/** A response with no body, for the routes that answer 204. */
export function relayNoContent(): Response {
  return { ok: true, status: 204, statusText: '', headers: new Headers(), json: async () => null, text: async () => '' } as Response;
}

function pathOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.pathname;
  return String((input as Request).url ?? '');
}

/** Answer relay traffic; returns the number of requests served for assertions. */
export function setupRelayFetchMock(overrides: Record<string, (init?: RequestInit, path?: string) => Response | Promise<Response>> = {}) {
  const requests: { path: string; method: string; body: unknown; headers: Record<string, string> }[] = [];

  const handler = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = pathOf(input).replace(/^https?:\/\/[^/]+/, '');
    const method = String(init?.method ?? 'GET').toUpperCase();
    let parsedBody: unknown = undefined;
    if (typeof init?.body === 'string') {
      try {
        parsedBody = JSON.parse(init.body);
      } catch {
        parsedBody = init.body;
      }
    }
    const headers: Record<string, string> = {};
    if (init?.headers instanceof Headers) {
      init.headers.forEach((value, name) => { headers[name] = value; });
    } else if (Array.isArray(init?.headers)) {
      for (const [name, value] of init.headers) headers[name] = value;
    } else if (init?.headers) {
      Object.assign(headers, init.headers as Record<string, string>);
    }
    requests.push({ path, method, body: parsedBody, headers });

    // Overrides are keyed by method plus contract pathname: the `/relay` prefix the
    // renderer adds and the `/api/v1` version segment are stripped, as is the query
    // string (which `requests` carries for assertions). So `GET /tracks/t1`.
    const pathname = path.replace(/^\/relay/, '').replace(/^\/api\/v1/, '').split('?')[0];
    const route = `${method} ${pathname}`;
    if (overrides[route]) return overrides[route]!(init, path);

    // The public discovery document the probe reads first; `/capabilities`
    // itself is authenticated and is answered after it.
    if (path.endsWith('/auth/capabilities')) return jsonResponse(200, MOCK_AUTH_CAPABILITIES);
    if (path.endsWith('/capabilities')) return jsonResponse(200, MOCK_CAPABILITIES);
    if (path.endsWith('/auth/device/code') && method === 'POST') return jsonResponse(200, RELAY_DEVICE_CODE);
    if (path.endsWith('/auth/device/token') && method === 'POST') {
      // Melodee reports a still-pending grant as an OAuth error body on 200.
      return jsonResponse(200, {
        error: { code: 'authorization_pending', message: 'The user has not entered the code yet.' },
      });
    }
    // Native catalog pages used by the migrated browse/dashboard screens.
    if (method === 'GET' && pathname === '/artists') return jsonResponse(200, mockPage(MOCK_ARTISTS));
    if (method === 'GET' && pathname === '/releases') return jsonResponse(200, mockPage(MOCK_RELEASES));
    if (method === 'GET' && pathname === '/tracks') return jsonResponse(200, mockPage(MOCK_TRACKS));
    if (method === 'GET' && pathname === '/tracks/random') return jsonResponse(200, mockPage(MOCK_TRACKS));
    if (method === 'GET' && pathname === '/playlists') return jsonResponse(200, { items: [], nextCursor: null });
    if (method === 'GET' && pathname === '/playlists/definitions') {
      return jsonResponse(200, { items: [], nextCursor: null });
    }
    if (method === 'POST' && pathname === '/playlists/definitions') {
      return jsonResponse(201, { playlistId: 'playlist-1', revision: 1, replayed: false });
    }
    if (method === 'GET' && pathname === '/listener/community-sharing') {
      return jsonResponse(200, { shareRatingsWithCommunity: false, revision: 0, updatedAtMillis: 1 });
    }
    if (method === 'GET' && pathname === '/playlists/playlist-1') return jsonResponse(200, { ...mockPlaylist({ title: 'My Favorites', entryCount: 1 }), entries: [{ id: 'entry-1', trackId: 'track-1', title: 'Song One', available: true, position: 1 }] });
    if (method === 'GET' && pathname === '/history') return jsonResponse(200, { items: [], nextCursor: null });
    if (method === 'GET' && pathname === '/charts') return jsonResponse(200, { items: [], nextCursor: null });
    if (method === 'GET' && pathname === '/playback/autoplay') {
      return jsonResponse(200, {
        items: [],
        policy: { enabled: true, affectsExplicitPlayback: false, excludesDisliked: true, excludedGenres: 0 },
      });
    }
    if (method === 'GET' && pathname === '/stats/listening') return jsonResponse(200, MOCK_LISTENING_STATS);
    if (method === 'GET' && pathname === '/stats/catalog') return jsonResponse(200, MOCK_CATALOG_STATS);
    if (method === 'GET' && pathname === '/user-state/export') return jsonResponse(200, MOCK_USER_STATE);
    if (method === 'GET' && pathname === '/artists/artist-1') return jsonResponse(200, MOCK_ARTIST_DETAIL);
    if (method === 'GET' && pathname === '/tracks/track-1/listener-state') {
      return jsonResponse(200, { favorite: false, rating: null, disliked: false, pinned: false });
    }
    if (method === 'GET' && pathname === '/tracks/track-1') return jsonResponse(200, MOCK_TRACK_DETAIL);
    if (method === 'PUT' && pathname === '/tracks/track-1/favorite') {
      return jsonResponse(200, { trackId: 'track-1', favorite: true });
    }
    if (method === 'DELETE' && pathname === '/tracks/track-1/favorite') {
      return jsonResponse(200, { trackId: 'track-1', favorite: false });
    }
    if (method === 'PUT' && pathname === '/tracks/track-1/rating') return relayNoContent();
    if (method === 'DELETE' && pathname === '/tracks/track-1/rating') return relayNoContent();
    if (method === 'PUT' && pathname === '/tracks/track-1/dislike') return relayNoContent();
    if (method === 'DELETE' && pathname === '/tracks/track-1/dislike') return relayNoContent();
    if (method === 'PUT' && pathname === '/tracks/track-1/pin') {
      return jsonResponse(200, { trackId: 'track-1', pinned: true });
    }
    if (method === 'DELETE' && pathname === '/tracks/track-1/pin') {
      return jsonResponse(200, { trackId: 'track-1', pinned: false });
    }
    if (method === 'PUT' && pathname === '/artists/artist-1/favorite') {
      return jsonResponse(200, { artistId: 'artist-1', favorite: true });
    }
    if (method === 'DELETE' && pathname === '/artists/artist-1/favorite') {
      return jsonResponse(200, { artistId: 'artist-1', favorite: false });
    }
    if (method === 'PUT' && pathname === '/artists/artist-1/rating') return relayNoContent();
    if (method === 'DELETE' && pathname === '/artists/artist-1/rating') return relayNoContent();
    if (method === 'PUT' && pathname === '/artists/artist-1/dislike') return relayNoContent();
    if (method === 'DELETE' && pathname === '/artists/artist-1/dislike') return relayNoContent();
    if (method === 'PUT' && pathname === '/artists/artist-1/pin') {
      return jsonResponse(200, { artistId: 'artist-1', pinned: true });
    }
    if (method === 'DELETE' && pathname === '/artists/artist-1/pin') {
      return jsonResponse(200, { artistId: 'artist-1', pinned: false });
    }
    if (method === 'GET' && pathname === `/releases/${MOCK_RELEASES[0]!.id}`) {
      return jsonResponse(200, MOCK_RELEASE_DETAIL);
    }
    if (method === 'PUT' && pathname === '/releases/release-1/favorite') {
      return jsonResponse(200, { releaseId: 'release-1', favorite: true });
    }
    if (method === 'DELETE' && pathname === '/releases/release-1/favorite') {
      return jsonResponse(200, { releaseId: 'release-1', favorite: false });
    }
    if (method === 'PUT' && pathname === '/releases/release-1/rating') return relayNoContent();
    if (method === 'DELETE' && pathname === '/releases/release-1/rating') return relayNoContent();
    if (method === 'PUT' && pathname === '/releases/release-1/dislike') return relayNoContent();
    if (method === 'DELETE' && pathname === '/releases/release-1/dislike') return relayNoContent();
    if (method === 'PUT' && pathname === '/releases/release-1/pin') {
      return jsonResponse(200, { releaseId: 'release-1', pinned: true });
    }
    if (method === 'DELETE' && pathname === '/releases/release-1/pin') {
      return jsonResponse(200, { releaseId: 'release-1', pinned: false });
    }
    if (path.endsWith('/auth/principal')) {
      return jsonResponse(200, {
        accountId: 'account-1',
        displayName: 'Test Listener',
        capabilities: ['catalog.read'],
        status: 'active',
      });
    }
    if (path.endsWith('/relay/session')) return jsonResponse(200, { ok: true });
    if (path.endsWith('/relay/configure')) return jsonResponse(200, { ok: true, configured: true });

    return jsonResponse(404, { error: { code: 'not_found', message: `unmocked relay route ${route}` } });
  });

  vi.stubGlobal('fetch', handler);
  return { requests, fetch: handler };
}

export function cleanupRelayFetchMock(): void {
  vi.unstubAllGlobals();
}
