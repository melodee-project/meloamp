/**
 * The renderer's single door to the Melodee API.
 *
 * Requests go to the same-origin loopback relay (`/relay/api/v1`), which
 * forwards them to the configured Melodee server with the bearer credential the
 * renderer handed over. That indirection is what makes three things possible at
 * once: the API stays same-origin (it answers no cross-origin request), audio can
 * be authenticated (an `<audio>` element cannot send headers), and no credential
 * ever appears in a URL.
 */

import api from '../api';

import { RELAY_API_BASE, RELAY_SESSION_PATH } from './relay';
import { getAccessToken, getExpiresAtMillis } from './session';
import type { WireApiError } from './wire';

/** The relay answers immediately; a slow answer means it is not there. */
const RELAY_TIMEOUT_MS = 5000;

/** A Melodee (or relay) failure with the server's machine-readable code. */
export class MelodeeApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'MelodeeApiError';
    this.code = code;
    this.status = status;
  }

  /** True when the caller should ask the user to sign in again. */
  get requiresSignIn(): boolean {
    return this.status === 401 || this.status === 403;
  }

  /** True when the relay itself could not reach the server. */
  get isRelayFailure(): boolean {
    return this.code.startsWith('relay_');
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** JSON body; omit for endpoints that take none. */
  body?: unknown;
  signal?: AbortSignal;
  /** Extra headers, e.g. an idempotency key. */
  headers?: Record<string, string>;
}

let relaySync: Promise<void> = Promise.resolve();

/**
 * Hand the current credential to the relay.
 *
 * Called after sign-in, at start-up and whenever the session changes, so media
 * requests issued by `<audio>` (which cannot carry a header) are authenticated.
 */
export function syncSessionToRelay(): Promise<void> {
  relaySync = relaySync.then(async () => {
    const token = getAccessToken();
    try {
      if (!token) {
        await api.request({ method: 'DELETE', url: RELAY_SESSION_PATH, baseURL: '', timeout: RELAY_TIMEOUT_MS });
        return;
      }
      const expiresAtMillis = getExpiresAtMillis();
      const response = await api.request<{ ok?: boolean }>({
        method: 'PUT',
        url: RELAY_SESSION_PATH,
        data: { accessToken: token, expiresAtMillis },
        baseURL: '',
        timeout: RELAY_TIMEOUT_MS,
      });
      if (response.status >= 400) {
        console.error(`[melodee] relay refused the session credential (${response.status})`);
      }
    } catch (error) {
      console.error('[melodee] could not reach the relay', error);
    }
  });
  return relaySync;
}

async function parseError(response: Response): Promise<MelodeeApiError> {
  let code = 'http_error';
  let message = `The Melodee server answered ${response.status}.`;
  try {
    const envelope = (await response.json()) as WireApiError;
    if (envelope?.error?.code) {
      code = envelope.error.code;
      message = envelope.error.message || message;
    }
  } catch {
    /* Not a JSON error envelope (a proxy page, a gateway body); keep the status. */
  }
  return new MelodeeApiError(code, message, response.status);
}

/** Issue one API request through the relay and decode the JSON response. */
export async function melodeeRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const token = getAccessToken();
  const headers: Record<string, string> = { accept: 'application/json', ...options.headers };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${RELAY_API_BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new MelodeeApiError('relay_unreachable', 'Could not reach the Melodee server.', 0);
  }

  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new MelodeeApiError('invalid_response', 'The Melodee server answered with a body that is not JSON.', response.status);
  }
}

export const melodeeGet = <T>(path: string, signal?: AbortSignal) => melodeeRequest<T>(path, { signal });
export const melodeePost = <T>(path: string, body?: unknown, signal?: AbortSignal, headers?: Record<string, string>) =>
  melodeeRequest<T>(path, { method: 'POST', body, signal, headers });
export const melodeePut = <T>(path: string, body?: unknown, signal?: AbortSignal) =>
  melodeeRequest<T>(path, { method: 'PUT', body, signal });
export const melodeeDelete = <T>(path: string, body?: unknown) => melodeeRequest<T>(path, { method: 'DELETE', body });

/**
 * Same-origin stream URL for a track.
 *
 * The relay injects the bearer credential, so the URL carries no secret and can
 * be handed to an `<audio>` element, MPRIS or a media key handler unchanged.
 */
export function streamUrlFor(trackId: string): string {
  return `${RELAY_API_BASE}/tracks/${encodeURIComponent(trackId)}/stream`;
}

/** Absolute artwork URL for a catalog artwork revision (public, cacheable). */
export function artworkUrlFor(artworkPath: string | null | undefined): string | null {
  if (!artworkPath) return null;
  // The API returns artwork paths that already include the /api/v1 prefix.
  if (artworkPath.startsWith('/api/v1/')) return `/relay${artworkPath}`;
  return artworkPath;
}
