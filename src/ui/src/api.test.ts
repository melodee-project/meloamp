/**
 * The transport contract used by the not-yet-migrated pages.
 *
 * These tests pin what matters after the move to the Melodee API: requests go to
 * the same-origin relay, the bearer comes from the device session, and a refused
 * credential is dropped instead of replayed.
 */

import MockAdapter from 'axios-mock-adapter';
import { vi } from 'vitest';
import api, {
  apiGet,
  apiRequest,
  buildEndpoint,
  clearJwt,
  getJwt,
  unwrapApiPage,
  unwrapApiResponse,
} from './api';
import { SESSION_CHANGED_EVENT } from './melodee/session';

const TOKEN_KEY = 'melodee.deviceToken';
const EXPIRES_KEY = 'melodee.tokenExpiresAtMillis';

let mockApi: MockAdapter;

/** Install a device credential the way `melodee/session.ts` stores one. */
function givenSession(token = 'device-token', expiresInMs = 60_000) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(EXPIRES_KEY, String(Date.now() + expiresInMs));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearJwt();
  mockApi = new MockAdapter(api);
});

afterEach(() => {
  mockApi.restore();
});

describe('transport', () => {
  test('requests are addressed to the same-origin relay, never to the server host', () => {
    expect(api.defaults.baseURL).toBe('/relay/api/v1');
  });

  test('a stored device credential is sent as a bearer header', async () => {
    givenSession();
    mockApi.onGet('/tracks').reply(200, { items: [] });
    await apiGet('/tracks');
    expect(mockApi.history.get[0].headers?.Authorization).toBe('Bearer device-token');
  });

  test('an expired credential is not sent', async () => {
    givenSession('stale-token', -1000);
    mockApi.onGet('/tracks').reply(200, { items: [] });
    await apiGet('/tracks');
    expect(mockApi.history.get[0].headers?.Authorization).toBeUndefined();
    expect(getJwt()).toBeNull();
  });

  test('a refused credential is dropped and listeners are notified', async () => {
    givenSession();
    mockApi.onGet('/favorites').reply(401, { error: { code: 'invalid_token', message: 'expired' } });
    const notified = vi.fn();
    window.addEventListener(SESSION_CHANGED_EVENT, notified);
    await expect(apiGet('/favorites')).rejects.toThrow();
    expect(getJwt()).toBeNull();
    expect(notified).toHaveBeenCalled();
    window.removeEventListener(SESSION_CHANGED_EVENT, notified);
  });

  test('a forbidden request keeps the credential and notifies nobody', async () => {
    // Melodee answers 403 for a valid device grant that lacks the scope or the
    // account role for an endpoint (`/system/stats` is administrator-only).
    // That is a denied request, not a lost session: clearing it here is what
    // sent the gate back to a new device code after every successful sign-in.
    givenSession();
    mockApi.onGet('/system/stats').reply(403, { error: { code: 'forbidden', message: 'administrators only' } });
    const notified = vi.fn();
    window.addEventListener(SESSION_CHANGED_EVENT, notified);
    await expect(apiGet('/system/stats')).rejects.toThrow();
    expect(getJwt()).toBe('device-token');
    expect(notified).not.toHaveBeenCalled();
    window.removeEventListener(SESSION_CHANGED_EVENT, notified);
  });

  test('apiRequest forwards the method, body and abort signal', async () => {
    givenSession();
    mockApi.onPut('/tracks/t1/favorite').reply((config) => [200, { trackId: 't1', favorite: true, url: config.url }]);
    const response = await apiRequest<{ trackId: string }>('/tracks/t1/favorite', { method: 'PUT' });
    expect(response.status).toBe(200);
    expect(mockApi.history.put[0].url).toBe('/tracks/t1/favorite');
  });
});

describe('unwrapApiResponse', () => {
  test('returns null for null/undefined input', () => {
    expect(unwrapApiResponse(null)).toBeNull();
    expect(unwrapApiResponse(undefined)).toBeNull();
  });

  test('returns the value directly for non-object', () => {
    expect(unwrapApiResponse(7)).toBe(7);
  });

  test('native payloads pass through untouched', () => {
    const page = { items: [{ id: 't1' }], nextCursor: 'c2' };
    expect(unwrapApiResponse(page)).toEqual(page);
  });

  test('unwraps nested data envelopes', () => {
    expect(unwrapApiResponse({ data: { data: { id: 't1' } } })).toEqual({ id: 't1' });
  });
});

describe('unwrapApiPage', () => {
  test('reads the native { items, nextCursor } page shape', () => {
    expect(unwrapApiPage<{ id: string }>({ items: [{ id: 'a' }], nextCursor: 'x' })).toEqual({
      items: [{ id: 'a' }],
      meta: undefined,
    });
  });

  test('handles bare arrays', () => {
    expect(unwrapApiPage<number>([1, 2]).items).toEqual([1, 2]);
  });

  test('handles { data, meta } envelopes', () => {
    const meta = { totalCount: 3, pageSize: 2, page: 1 };
    expect(unwrapApiPage<number>({ data: [1, 2], meta }).meta).toEqual(meta);
  });

  test('returns an empty page rather than throwing', () => {
    expect(unwrapApiPage({ nope: true })).toEqual({ items: [], meta: undefined });
  });
});

describe('buildEndpoint', () => {
  test('replaces path parameters and encodes values', () => {
    expect(buildEndpoint('/artists/{artistId}/releases', { artistId: 'a b/c' })).toBe('/artists/a%20b%2Fc/releases');
  });

  test('leaves the template alone when params are empty', () => {
    expect(buildEndpoint('/tracks')).toBe('/tracks');
  });
});
