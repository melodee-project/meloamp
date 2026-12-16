/**
 * The renderer's single door to the Melodee API.
 *
 * Requests go to the same-origin loopback relay (`/relay/api/v1`), which
 * forwards them to the configured Melodee server. That one indirection is what
 * makes three things possible at once: the API stays same-origin (Melodee
 * answers no cross-origin request), audio can be authenticated (an `<audio>`
 * element cannot send headers), and no credential ever appears in a URL.
 *
 * Everything here is plain `fetch` — no axios, no legacy transport, no
 * `BaseController`-style retry — because there is exactly one thing to get
 * right: attach the bearer, honour the envelope, and fail into one error type.
 */

import { RELAY_API_BASE, RELAY_SESSION_PATH, type RelayCertificateInfo } from './relay';
import { isAbortError } from '../utils/errors';
import { getAccessToken, getExpiresAtMillis } from './session';
import type { WireApiError } from './wire';

/** The relay answers immediately; a slow answer means it is not there. */
const RELAY_TIMEOUT_MS = 5000;

/**
 * Refuse absurdly large JSON bodies. A paged Melodee response is a few
 * kilobytes; a runaway or misrouted response should fail rather than pin the
 * renderer's memory.
 */
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

/** A Melodee (or relay) failure with the server's machine-readable code. */
export class MelodeeApiError extends Error {
  readonly code: string;
  readonly status: number;
  /**
   * Certificate facts when the relay refused the server's TLS certificate.
   *
   * The failure is still an error; the facts exist so the setup screen can show
   * what the user would be trusting before they choose to.
   */
  readonly certificate: RelayCertificateInfo | null;

  constructor(code: string, message: string, status: number, certificate: RelayCertificateInfo | null = null) {
    super(message);
    this.name = 'MelodeeApiError';
    this.code = code;
    this.status = status;
    this.certificate = certificate;
  }

  /**
   * True when the caller should ask the user to sign in again.
   *
   * Only a 401 means the credential itself was refused. A 403 is a valid
   * credential without the account or scope for that endpoint, and signing the
   * user out over it produces a sign-in loop.
   */
  get requiresSignIn(): boolean {
    return this.status === 401;
  }

  /** True when the relay itself refused or could not reach the server. */
  get isRelayFailure(): boolean {
    return this.code.startsWith('relay_');
  }
}

export interface RequestOptions {
  /** Public share reads must not forward the signed-in account's credential. */
  anonymous?: boolean;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** JSON body; omit for endpoints that take none. */
  body?: unknown;
  signal?: AbortSignal;
  /** Extra headers, e.g. an idempotency key. */
  headers?: Record<string, string>;
}

let relaySync: Promise<void> = Promise.resolve();

/**
 * Hand the current credential to the relay, or withdraw it.
 *
 * Called after sign-in, at start-up and whenever the session changes, so media
 * requests issued by `<audio>` (which cannot carry a header) are authenticated.
 * Failures are logged, not thrown: the API calls themselves report a dead relay
 * with a precise code, and a relay that cannot be told about the credential is
 * not worth a second error.
 */
export function syncSessionToRelay(): Promise<void> {
  relaySync = relaySync.then(async () => {
    const token = getAccessToken();
    const init: RequestInit = { method: token ? 'PUT' : 'DELETE' };
    if (token) {
      init.headers = { 'content-type': 'application/json' };
      init.body = JSON.stringify({ accessToken: token, expiresAtMillis: getExpiresAtMillis() });
    }
    try {
      const response = await fetch(RELAY_SESSION_PATH, {
        ...init,
        signal: AbortSignal.timeout ? AbortSignal.timeout(RELAY_TIMEOUT_MS) : undefined,
      });
      if (!response.ok) {
        console.error(`[melodee] relay refused the session credential (${response.status})`);
      }
    } catch (error) {
      console.error('[melodee] could not reach the relay', error);
    }
  });
  return relaySync;
}

/** Which relay target the renderer expects; used by the setup screen. */
export async function readRelaySessionState(): Promise<{ hasCredential: boolean }> {
  try {
    const response = await fetch(RELAY_SESSION_PATH, { method: 'GET' });
    if (!response.ok) return { hasCredential: false };
    const body = (await response.json()) as { hasCredential?: boolean };
    return { hasCredential: Boolean(body?.hasCredential) };
  } catch {
    return { hasCredential: false };
  }
}

async function parseError(response: Response): Promise<MelodeeApiError> {
  let code = 'http_error';
  let message = `The Melodee server answered ${response.status}.`;
  let certificate: RelayCertificateInfo | null = null;
  try {
    const envelope = (await response.json()) as WireApiError;
    if (envelope?.error?.code) {
      code = envelope.error.code;
      message = envelope.error.message || message;
    }
    // Only the relay adds this, and only for a certificate that did not verify.
    const reported = (envelope?.error as { certificate?: unknown } | undefined)?.certificate;
    if (reported && typeof reported === 'object') certificate = reported as RelayCertificateInfo;
  } catch {
    /* Not a JSON error envelope (a proxy page, a gateway body); keep the status. */
  }
  return new MelodeeApiError(code, message, response.status, certificate);
}

/** Issue one API request through the relay and decode the JSON response. */
export async function melodeeRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const token = options.anonymous ? null : getAccessToken();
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
    if (isAbortError(error)) throw error;
    throw new MelodeeApiError('relay_unreachable', 'Could not reach the Melodee server.', 0);
  }

  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;

  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > MAX_RESPONSE_BYTES) {
    throw new MelodeeApiError('response_too_large', 'The Melodee server answered with an oversized body.', response.status);
  }
  const text = await response.text();
  if (text.length > MAX_RESPONSE_BYTES) {
    throw new MelodeeApiError('response_too_large', 'The Melodee server answered with an oversized body.', response.status);
  }
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new MelodeeApiError(
      'invalid_response',
      'The Melodee server answered with a body that is not JSON.',
      response.status,
    );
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

/**
 * Same-origin URL for an owner's current artwork.
 *
 * The native API serves `GET /api/v1/artworks/{owner_kind}/{owner_id}` for an
 * Artist, Release, Track or Playlist, so a card that knows only the entity id
 * can render a cover without an administrative inventory lookup.
 */
export function catalogArtworkUrl(
  ownerKind: 'artist' | 'release' | 'track' | 'playlist',
  ownerId: string,
): string {
  return `${RELAY_API_BASE}/artworks/${ownerKind}/${encodeURIComponent(ownerId)}`;
}

/**
 * Same-origin artwork URL.
 *
 * The contract hands out artwork as an API path (`/api/v1/artworks/{id}/{rev}/{size}`)
 * — re-pointed at the relay here so it stays same-origin and retains a stable
 * browser cache key. The relay supplies credentials for private artwork.
 */
export function artworkUrlFor(artworkPath: string | null | undefined): string | null {
  if (!artworkPath) return null;
  if (artworkPath.startsWith('/api/v1/')) return `/relay${artworkPath}`;
  return artworkPath;
}
