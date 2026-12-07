/**
 * The Melodee transport, the server identity and the device-grant session.
 *
 * These are the three modules every page depends on, so they are tested against
 * a stand-in for the shell's loopback relay rather than a fake HTTP client: the
 * contract that matters here is exactly what the renderer puts on the wire
 * (paths, headers, bodies) and what it does with the answers.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { melodeeApi } from './api';
import {
  MelodeeApiError,
  melodeeGet,
  melodeeRequest,
  readRelaySessionState,
  streamUrlFor,
  syncSessionToRelay,
} from './http';
import {
  configureServer,
  getMaxPageSize,
  getServerBaseUrl,
  getStoredServerTrust,
  probeServer,
  SERVER_CHANGED_EVENT,
  setStoredServerBaseUrl,
} from './server';
import { signOutAndForgetServer } from './index';
import { MELODEE_ROUTES } from './routes';
import {
  DEVICE_CLIENT_ID,
  SESSION_CHANGED_EVENT,
  clearSession,
  getAccessToken,
  getChallenge,
  isAuthenticated,
  requireSignIn,
  resumeSignIn,
  signOut,
  startSignIn,
  stopPolling,
} from './session';

/* ------------------------------------------------------------------ *
 * A stand-in for the shell's relay.
 * ------------------------------------------------------------------ */

type Stub = (init?: RequestInit) => Response;

const relay = {
  session: [] as string[],
  holdsCredential: false,
  configure: [] as string[],
  api: [] as { path: string; method: string; body: unknown; headers: Record<string, string> }[],
};

function json(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

const DEVICE_CODE = {
  deviceCode: 'device-code-1',
  userCode: 'WQRS-4DP2',
  verificationUri: 'https://melodee.example.test/device',
  verificationUriComplete: 'https://melodee.example.test/device?user_code=WQRS-4DP2',
  expiresIn: 600,
  interval: 2,
};

const TOKEN = {
  accessToken: 'bearer-abc',
  tokenType: 'Bearer',
  expiresIn: 30 * 24 * 60 * 60,
  scope: 'catalog:read history:write',
};

function jsonResponse(body: unknown): Response {
  return { ...json(200, body), headers: new Headers({ 'content-type': 'application/json' }) } as Response;
}

function installRelay(stubs: Record<string, Stub> = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(typeof input === 'string' ? input : (input as Request).url).replace(/^https?:\/\/[^/]+/, '');
    const method = String(init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    const headers = (init?.headers ?? {}) as Record<string, string>;

    if (path === '/relay/session') {
      relay.session.push(`${method} ${body ? JSON.stringify(body) : ''}`);
      if (method === 'PUT') relay.holdsCredential = true;
      if (method === 'DELETE') relay.holdsCredential = false;
      return json(200, { ok: true, hasCredential: relay.holdsCredential });
    }
    if (path === '/relay/configure') {
      relay.configure.push(`${method} ${body ? JSON.stringify(body) : ''}`);
      return json(200, { ok: true, baseUrl: 'https://melodee.example.test' });
    }
    if (!path.startsWith('/relay/api/v1')) return json(404, { error: { code: 'not_found', message: path } });

    relay.api.push({ path, method, body, headers });
    const route = `${method} ${path.slice('/relay/api/v1'.length)}`;
    if (stubs[route]) return stubs[route]!(init);

    if (route === 'POST /auth/device/code') return jsonResponse(DEVICE_CODE);
    if (route === 'GET /auth/capabilities') return jsonResponse(DISCOVERY);
    if (route === 'POST /auth/device/token') {
      return jsonResponse({ error: { code: 'authorization_pending', message: 'The user has not entered the code yet.' } });
    }
    return json(404, { error: { code: 'not_found', message: `unstubbed ${route}` } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const CAPABILITIES = {
  apiVersion: 'v1',
  serverVersion: '1.4.0',
  authentication: ['cookie', 'bearer'],
  maxPageSize: 500,
  rangeStreaming: true,
  streamValidator: 'sha256',
  playPolicyRevision: 2,
  playMinimumPlayedMs: 30_000,
  playMinimumFractionBasisPoints: 5_000,
};

/** The public discovery document every probe reads before a credential exists. */
const DISCOVERY = {
  magicLink: { enabled: true },
  recovery: { enabled: true },
  passkey: { enabled: true, rpId: 'melodee.example.test' },
  google: { enabled: false, browserReturnUrl: null },
  browserSessions: true,
  bootstrap: 'complete',
};

/** Let queued timers and their promise continuations run. */
async function tick(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  relay.session = [];
  relay.holdsCredential = false;
  relay.configure = [];
  relay.api = [];
  vi.useFakeTimers();
});

afterEach(() => {
  stopPolling();
  clearSession();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ *
 * Transport
 * ------------------------------------------------------------------ */

describe('melodeeRequest', () => {
  it('addresses the relay and attaches the device bearer', async () => {
    installRelay({ 'GET /tracks/t1': () => jsonResponse({ id: 't1', title: 'Anthem', favorite: false }) });
    localStorage.setItem('melodee.deviceToken', 'bearer-abc');
    localStorage.setItem('melodee.tokenExpiresAtMillis', String(Date.now() + 60_000));

    await expect(melodeeGet('/tracks/t1')).resolves.toMatchObject({ id: 't1' });
    expect(relay.api.at(-1)).toMatchObject({
      path: '/relay/api/v1/tracks/t1',
      method: 'GET',
      headers: { authorization: 'Bearer bearer-abc' },
    });
  });

  it('sends no credential when signed out', async () => {
    installRelay({ 'GET /capabilities': () => jsonResponse(CAPABILITIES) });
    await melodeeGet('/capabilities');
    expect(relay.api.at(-1)!.headers.authorization).toBeUndefined();
  });

  it('surfaces the server error code and status', async () => {
    installRelay({
      'GET /tracks/nope': () => json(404, { error: { code: 'track_not_found', message: 'No such track.' } }),
    });
    const error = await melodeeGet('/tracks/nope').catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(MelodeeApiError);
    expect(error).toMatchObject({ code: 'track_not_found', status: 404, requiresSignIn: false });
  });

  it('marks a 401 as requiring sign-in', async () => {
    installRelay({ 'GET /me': () => json(401, { error: { code: 'unauthorized', message: 'Expired.' } }) });
    const error = (await melodeeGet('/me').catch((cause: unknown) => cause)) as MelodeeApiError;
    expect(error.requiresSignIn).toBe(true);
    expect(error.isRelayFailure).toBe(false);
  });

  it('does not ask for a new sign-in when the credential is only forbidden', async () => {
    // `/system/stats` is administrator-only: the same credential is accepted by
    // `/auth/principal` and refused here, so this is authorization, not a dead
    // grant. Treating it as sign-in-again is what looped the device flow.
    installRelay({ 'GET /system/stats': () => json(403, { error: { code: 'forbidden', message: 'administrators only' } }) });
    const error = (await melodeeGet('/system/stats').catch((cause: unknown) => cause)) as MelodeeApiError;
    expect(error.status).toBe(403);
    expect(error.requiresSignIn).toBe(false);
  });

  it('labels relay failures so the UI can blame the right thing', async () => {
    installRelay({ 'GET /tracks/t1': () => json(502, { error: { code: 'relay_upstream_unreachable', message: 'down' } }) });
    const error = (await melodeeGet('/tracks/t1').catch((cause: unknown) => cause)) as MelodeeApiError;
    expect(error.isRelayFailure).toBe(true);
    expect(error.requiresSignIn).toBe(false);
  });

  it('refuses a response larger than its cap', async () => {
    installRelay({
      'GET /tracks/t1': () =>
        ({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () => 'x'.repeat(9 * 1024 * 1024),
        }) as unknown as Response,
    });
    await expect(melodeeGet('/tracks/t1')).rejects.toMatchObject({ code: 'response_too_large' });
  });

  it('sends no body for a body-less request and reads 204 as no content', async () => {
    installRelay({
      'PUT /tracks/t1/dislike': (init) => {
        expect(init?.body).toBeUndefined();
        return { ok: true, status: 204, headers: new Headers(), text: async () => '' } as Response;
      },
    });
    await expect(melodeeRequest(MELODEE_ROUTES.dislike('t1'), { method: 'PUT' })).resolves.toBeUndefined();
  });
});

describe('session synchronisation with the relay', () => {
  it('hands the credential to the relay so media requests are authenticated', async () => {
    installRelay();
    localStorage.setItem('melodee.deviceToken', 'bearer-abc');
    localStorage.setItem('melodee.tokenExpiresAtMillis', String(Date.now() + 60_000));
    await syncSessionToRelay();
    const [line] = relay.session;
    expect(line).toMatch(/^PUT /);
    expect(JSON.parse(line!.slice(4))).toMatchObject({ accessToken: 'bearer-abc' });
  });

  it('withdraws the credential on the relay when signed out', async () => {
    installRelay();
    await syncSessionToRelay();
    expect(relay.session).toEqual(['DELETE ']);
  });

  it('reports the relay’s own state, which is the only view of the held credential', async () => {
    installRelay();
    localStorage.setItem('melodee.deviceToken', 'bearer-abc');
    localStorage.setItem('melodee.tokenExpiresAtMillis', String(Date.now() + 60_000));
    await syncSessionToRelay();
    await expect(readRelaySessionState()).resolves.toEqual({ hasCredential: true });
    localStorage.clear(); // signed out again
    await syncSessionToRelay();
    await expect(readRelaySessionState()).resolves.toEqual({ hasCredential: false });
  });

  it('builds media references that carry no credential', () => {
    expect(streamUrlFor('t1')).toBe('/relay/api/v1/tracks/t1/stream');
  });
});

/* ------------------------------------------------------------------ *
 * Server identity
 * ------------------------------------------------------------------ */

describe('configureServer', () => {
  it('rejects a value that is not a server URL', async () => {
    installRelay();
    await expect(configureServer('not a url')).resolves.toEqual({ ok: false, reason: 'invalid-url' });
    expect(relay.configure).toEqual([]);
  });

  it('rejects a URL with credentials in it', async () => {
    installRelay();
    await expect(configureServer('https://user:pass@melodee.example.test')).resolves.toEqual({
      ok: false,
      reason: 'invalid-url',
    });
  });

  it('configures the relay, probes the server and remembers it', async () => {
    installRelay({ 'GET /capabilities': () => jsonResponse(CAPABILITIES) });
    const result = await configureServer('https://melodee.example.test/');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.capabilities?.serverVersion).toBe('1.4.0');
    expect(getServerBaseUrl()).toBe('https://melodee.example.test/');
    expect(getMaxPageSize()).toBe(500);
    expect(relay.configure[0]).toBe('POST {"baseUrl":"https://melodee.example.test/","allowUntrustedCertificate":false}');
  });

  it('treats the authenticated capabilities document as sign-in pending, not unreachable', async () => {
    installRelay({
      'GET /capabilities': () => json(401, { error: { code: 'unauthenticated', message: 'A bearer token is required.' } }),
    });
    setStoredServerBaseUrl('https://melodee.example.test/');
    await expect(probeServer()).resolves.toEqual({ ok: true, capabilities: null });
  });

  it('refuses an address whose public document is not Melodee’s', async () => {
    installRelay({ 'GET /auth/capabilities': () => jsonResponse({ hello: 'world' }) });
    setStoredServerBaseUrl('https://melodee.example.test/');
    await expect(probeServer()).resolves.toEqual({ ok: false, reason: 'not-melodee' });
  });

  it('reports an untrusted certificate with the facts the user can inspect', async () => {
    const certificate = {
      subject: 'melodee.example.test',
      issuer: 'Melodee Development CA',
      validFrom: 'Dec 2 03:33:19 2026 GMT',
      validTo: 'Jan 3 03:33:19 2028 GMT',
      fingerprintSha256: 'AA:BB:CC',
      selfSigned: false,
    };
    installRelay({
      'GET /auth/capabilities': () =>
        json(502, { error: { code: 'relay_tls_untrusted', message: 'certificate', certificate } }),
    });
    setStoredServerBaseUrl('https://melodee.example.test/');
    await expect(probeServer()).resolves.toEqual({ ok: false, reason: 'certificate', certificate });
  });

  it('sends a per-server certificate decision to the relay and remembers it', async () => {
    installRelay({ 'GET /capabilities': () => jsonResponse(CAPABILITIES) });
    const result = await configureServer('https://melodee.example.test/', { allowUntrustedCertificate: true });
    expect(result.ok).toBe(true);
    expect(relay.configure.at(-1)).toBe(
      'POST {"baseUrl":"https://melodee.example.test/","allowUntrustedCertificate":true}',
    );
    expect(getStoredServerTrust()).toBe(true);
  });

  it('reports a server that is not Melodee', async () => {
    installRelay({ 'GET /capabilities': () => json(404, { error: { code: 'not_found', message: 'nope' } }) });
    await expect(probeServerAfterConfigure()).resolves.toBe('not-melodee');
  });

  it('reports a different API family instead of speaking to it', async () => {
    installRelay({ 'GET /capabilities': () => jsonResponse({ ...CAPABILITIES, apiVersion: 'v2' }) });
    await expect(probeServerAfterConfigure()).resolves.toBe('unsupported-api-version');
  });

  it('reports an unreachable server distinctly from a wrong one', async () => {
    installRelay({ 'GET /capabilities': () => Promise.reject(new TypeError('fetch failed')) as never });
    await expect(probeServerAfterConfigure()).resolves.toBe('unreachable');
  });
});

async function probeServerAfterConfigure(): Promise<string> {
  setStoredServerBaseUrl('https://melodee.example.test/');
  const probe = await probeServer();
  return probe.ok ? 'ok' : probe.reason;
}

/* ------------------------------------------------------------------ *
 * The device authorization grant
 * ------------------------------------------------------------------ */

describe('startSignIn', () => {
  it('requests a code, shows the challenge and polls for approval', async () => {
    installRelay({
      'POST /auth/device/token': (init) =>
        String(init?.body ?? '').includes('device-code-1') && relay.api.length > 2
          ? jsonResponse(TOKEN)
          : json(200, { error: { code: 'authorization_pending', message: 'waiting' } }),
    });

    const challenge = await startSignIn();
    expect(challenge.userCode).toBe('WQRS-4DP2');
    expect(challenge.verificationUri).toBe('https://melodee.example.test/device');
    expect(getChallenge()).toEqual(challenge);

    // The device grant is anonymous: neither call carries a bearer.
    const codeRequest = relay.api.find((call) => call.path.endsWith('/auth/device/code'));
    expect(codeRequest?.body).toMatchObject({ clientId: DEVICE_CLIENT_ID, scopes: expect.arrayContaining(['catalog.read']) });
    expect(codeRequest?.headers.authorization).toBeUndefined();

    await tick(2_000);
    expect(getAccessToken()).toBeNull();

    await tick(2_000);
    expect(getAccessToken()).toBe('bearer-abc');
    expect(isAuthenticated()).toBe(true);
    expect(getChallenge()).toBeNull();
  });

  it('honours a slow_down by widening the polling interval', async () => {
    let calls = 0;
    installRelay({
      'POST /auth/device/token': () => {
        calls += 1;
        if (calls === 1) return json(400, { error: { code: 'slow_down', message: 'Slow down.' } });
        return jsonResponse(TOKEN);
      },
    });
    await startSignIn();
    await tick(2_000);
    expect(calls).toBe(1);
    // The interval widened, so the next attempt is later than the original.
    await tick(3_000);
    expect(calls).toBe(1);
    await tick(4_000);
    expect(calls).toBe(2);
    expect(getAccessToken()).toBe('bearer-abc');
  });

  it('keeps polling while the network is broken', async () => {
    let attempts = 0;
    const fetchMock = installRelay();
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.includes('/auth/device/token')) {
        attempts += 1;
        throw new TypeError('fetch failed');
      }
      return base(input, init);
    });

    await startSignIn();
    await tick(2_000);
    await tick(2_000);
    expect(attempts).toBe(2);
    expect(getChallenge()).not.toBeNull();
  });

  it('settles when the user denies the sign-in', async () => {
    installRelay({
      'POST /auth/device/token': () => json(400, { error: { code: 'access_denied', message: 'Denied.' } }),
    });
    await startSignIn();
    await tick(2_000);
    expect(isAuthenticated()).toBe(false);
    expect(getChallenge()).toBeNull();
  });

  it('expires the challenge and stops polling', async () => {
    installRelay();
    await startSignIn();
    await tick(600_000);
    expect(isAuthenticated()).toBe(false);
    expect(getChallenge()).toBeNull();
  });

  it('keeps a pending challenge in session storage so a reload can resume it', async () => {
    installRelay();
    await startSignIn();
    expect(JSON.parse(sessionStorage.getItem('melodee.signInChallenge') ?? 'null')).toMatchObject({
      userCode: 'WQRS-4DP2',
    });
    expect(sessionStorage.getItem('melodee.signInDeviceCode')).toBe('device-code-1');
  });

  it('resumes polling for a stored challenge without asking for a second code', async () => {
    installRelay({ 'POST /auth/device/token': () => jsonResponse(TOKEN) });
    sessionStorage.setItem(
      'melodee.signInChallenge',
      JSON.stringify({
        userCode: 'WQRS-4DP2',
        verificationUri: 'https://melodee.example.test/device',
        expiresAtMillis: Date.now() + 300_000,
        intervalSeconds: 2,
      }),
    );
    sessionStorage.setItem('melodee.signInDeviceCode', 'device-code-1');

    expect(resumeSignIn()).toMatchObject({ userCode: 'WQRS-4DP2' });
    await tick(2_000);
    expect(getAccessToken()).toBe('bearer-abc');
    expect(relay.api.filter((call) => call.path.endsWith('/auth/device/code'))).toEqual([]);
    expect(relay.api.at(-1)?.body).toMatchObject({ deviceCode: 'device-code-1' });
  });

  it('requireSignIn is a no-op while signed in', async () => {
    installRelay();
    localStorage.setItem('melodee.deviceToken', 'bearer-abc');
    localStorage.setItem('melodee.tokenExpiresAtMillis', String(Date.now() + 60_000));
    await expect(requireSignIn()).resolves.toBeNull();
    expect(relay.api.filter((call) => call.path.endsWith('/auth/device/code'))).toEqual([]);
  });

  it('notifies listeners when the session changes', async () => {
    installRelay({ 'POST /auth/device/token': () => jsonResponse(TOKEN) });
    const changes: string[] = [];
    const listener = () => changes.push(getAccessToken() ?? 'none');
    window.addEventListener(SESSION_CHANGED_EVENT, listener);
    await startSignIn();
    await tick(2_000);
    window.removeEventListener(SESSION_CHANGED_EVENT, listener);
    expect(changes).toContain('bearer-abc');
  });
});

describe('signOut', () => {
  it('revokes the credential at the server and forgets it', async () => {
    installRelay({ 'DELETE /auth/automation-tokens/self': () => json(200, { revoked: true }) });
    localStorage.setItem('melodee.deviceToken', 'bearer-abc');
    localStorage.setItem('melodee.tokenExpiresAtMillis', String(Date.now() + 60_000));

    await expect(signOut()).resolves.toEqual({ revoked: true });
    expect(relay.api.at(-1)).toMatchObject({
      path: '/relay/api/v1/auth/automation-tokens/self',
      method: 'DELETE',
      headers: { authorization: 'Bearer bearer-abc' },
    });
    expect(getAccessToken()).toBeNull();
    expect(isAuthenticated()).toBe(false);
  });

  it('counts an already-gone credential as revoked', async () => {
    installRelay({ 'DELETE /auth/automation-tokens/self': () => json(404, { error: { code: 'not_found', message: 'gone' } }) });
    localStorage.setItem('melodee.deviceToken', 'bearer-abc');
    localStorage.setItem('melodee.tokenExpiresAtMillis', String(Date.now() + 60_000));
    await expect(signOut()).resolves.toEqual({ revoked: true });
    expect(isAuthenticated()).toBe(false);
  });

  it('still signs the user out when the server cannot be reached', async () => {
    installRelay({
      'DELETE /auth/automation-tokens/self': () => Promise.reject(new TypeError('fetch failed')) as never,
    });
    localStorage.setItem('melodee.deviceToken', 'bearer-abc');
    localStorage.setItem('melodee.tokenExpiresAtMillis', String(Date.now() + 60_000));
    await expect(signOut()).resolves.toEqual({ revoked: false });
    expect(isAuthenticated()).toBe(false);
  });

  it('drops an expired credential without calling the server', async () => {
    installRelay();
    localStorage.setItem('melodee.deviceToken', 'bearer-abc');
    localStorage.setItem('melodee.tokenExpiresAtMillis', String(Date.now() - 1));
    await expect(signOut()).resolves.toEqual({ revoked: false });
    expect(relay.api).toEqual([]);
  });
});

describe('signOutAndForgetServer', () => {
  const configure = (trusted = false) => {
    localStorage.setItem('melodee.serverUrl', 'https://melodee.example.test/');
    if (trusted) localStorage.setItem('melodee.allowUntrustedCertificate', 'true');
    localStorage.setItem('melodee.deviceToken', 'bearer-abc');
    localStorage.setItem('melodee.tokenExpiresAtMillis', String(Date.now() + 60_000));
  };

  it('forgets the credential, the server and the trust decision made for it', async () => {
    installRelay({ 'DELETE /auth/automation-tokens/self': () => json(200, { revoked: true }) });
    configure(true);
    const seenServers: string[] = [];
    const listener = () => seenServers.push(getServerBaseUrl() ?? 'none');
    window.addEventListener(SERVER_CHANGED_EVENT, listener);

    await expect(signOutAndForgetServer()).resolves.toEqual({ revoked: true });
    window.removeEventListener(SERVER_CHANGED_EVENT, listener);

    expect(getServerBaseUrl()).toBeNull();
    expect(getStoredServerTrust()).toBe(false);
    expect(isAuthenticated()).toBe(false);
    // The revoke still reached the server the credential was issued for: the
    // token is captured before the local state is dropped, and the relay keeps
    // the target the user just left long enough to answer.
    expect(relay.api.at(-1)).toMatchObject({
      path: '/relay/api/v1/auth/automation-tokens/self',
      method: 'DELETE',
      headers: { authorization: 'Bearer bearer-abc' },
    });
    // One notification, and it answers "no server selected" so the gate cannot
    // start a fresh device grant for the address being left.
    expect(seenServers).toEqual(['none']);
  });

  it('returns to server selection even when the server cannot be reached', async () => {
    installRelay({
      'DELETE /auth/automation-tokens/self': () => Promise.reject(new TypeError('fetch failed')) as never,
    });
    configure();

    await expect(signOutAndForgetServer()).resolves.toEqual({ revoked: false });
    expect(getServerBaseUrl()).toBeNull();
    expect(isAuthenticated()).toBe(false);
  });
});

describe('melodeeApi surface', () => {
  it('reports a play with an idempotency key the caller can reuse', async () => {
    installRelay({ 'POST /plays': () => jsonResponse({ eventId: 'event-1', qualification: 'accepted', recorded: true }) });
    const result = await melodeeApi.reportPlay({
      trackId: 't1',
      playedMs: 42_000,
      completion: 'completed',
      eventId: 'event-1',
    });
    expect(result).toEqual({ eventId: 'event-1', qualification: 'accepted', recorded: true });
    expect(relay.api.at(-1)!.body).toMatchObject({ eventId: 'event-1', trackId: 't1', playedMs: 42_000, completion: 'completed' });
  });

  it('dislikes with PUT, because dislike is stored state', async () => {
    installRelay({ 'PUT /tracks/t1/dislike': () => json(204, null) });
    await melodeeApi.setDislike('t1');
    expect(relay.api.at(-1)).toMatchObject({ path: '/relay/api/v1/tracks/t1/dislike', method: 'PUT' });
  });

  it('sends the optimistic revision with a playlist update', async () => {
    installRelay({ 'PUT /playlists/p1': () => jsonResponse({ id: 'p1', revision: 4 }) });
    await melodeeApi.updatePlaylist('p1', 3, { title: 'New title' });
    expect(relay.api.at(-1)!.body).toMatchObject({ revision: 3, title: 'New title' });
  });
});
