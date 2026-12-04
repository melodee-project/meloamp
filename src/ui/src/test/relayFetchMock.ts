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

/** A Melodee device-code response; the long interval keeps tests from polling. */
export const RELAY_DEVICE_CODE = {
  deviceCode: 'device-code-for-tests',
  userCode: 'WQRS-4DP2',
  verificationUri: 'https://melodee.example.test/device',
  verificationUriComplete: 'https://melodee.example.test/device?user_code=WQRS-4DP2',
  expiresIn: 600,
  interval: 3600,
};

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

function pathOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.pathname;
  return String((input as Request).url ?? '');
}

/** Answer relay traffic; returns the number of requests served for assertions. */
export function setupRelayFetchMock(overrides: Record<string, (init?: RequestInit) => Response> = {}) {
  const requests: { path: string; method: string; body: unknown }[] = [];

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
    requests.push({ path, method, body: parsedBody });

    const route = `${method} ${path}`;
    if (overrides[route]) return overrides[route]!(init);

    if (path.endsWith('/capabilities')) {
      return jsonResponse(200, {
        apiVersion: 'v1',
        authentication: {
          deviceAuthorization: {
            supported: true,
            clientId: 'meloamp',
            verificationUriComplete: true,
            scopes: ['catalog.read'],
          },
        },
      });
    }
    if (path.endsWith('/auth/device/code') && method === 'POST') return jsonResponse(200, RELAY_DEVICE_CODE);
    if (path.endsWith('/auth/device/token') && method === 'POST') {
      // Melodee reports a still-pending grant as an OAuth error body on 200.
      return jsonResponse(200, {
        error: { code: 'authorization_pending', message: 'The user has not entered the code yet.' },
      });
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
