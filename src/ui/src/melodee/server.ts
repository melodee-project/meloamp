/**
 * The Melodee server this MeloAmp instance is pointed at.
 *
 * The renderer never contacts the server directly: it uses the same-origin
 * loopback relay (`/relay/...`) served by the Electron shell (and by `vite dev`
 * with the same module). The relay only forwards to a base URL that has been
 * configured here, so switching servers is a single round trip.
 */

import api from '../api';

import type { WireCapabilities } from './capabilities';
import { RELAY_CONFIGURE_PATH } from './relay';
import { MELODEE_ROUTES } from './routes';

// One definition of the relay's address, shared with the axios transport.
export {
  RELAY_API_BASE,
  RELAY_BASE,
  RELAY_CONFIGURE_PATH as RELAY_CONFIG_PATH,
  RELAY_CONFIGURE_PATH,
  RELAY_SESSION_PATH,
} from './relay';

/** localStorage key holding the Melodee base URL. */
export const SERVER_URL_STORAGE_KEY = 'melodee.serverUrl';
/** Broadcast when the configured server changes, so mounted views can follow. */
export const SERVER_CHANGED_EVENT = 'meloamp:server-changed';

export type ServerProbe =
  | { ok: true; capabilities: WireCapabilities }
  | { ok: false; reason: 'not-configured' | 'invalid-url' | 'unreachable' | 'not-melodee' | 'unauthorized' };

export function getServerBaseUrl(): string | null {
  try {
    const stored = localStorage.getItem(SERVER_URL_STORAGE_KEY);
    return stored && stored.trim() ? stored.trim() : null;
  } catch {
    return null;
  }
}

export function setStoredServerBaseUrl(baseUrl: string | null): void {
  try {
    if (baseUrl) localStorage.setItem(SERVER_URL_STORAGE_KEY, baseUrl);
    else localStorage.removeItem(SERVER_URL_STORAGE_KEY);
  } catch {
    /* Storage is unavailable (private mode); the relay still holds the target. */
  }
  window.dispatchEvent(new Event(SERVER_CHANGED_EVENT));
}

/** Subscribe to server changes. Returns an unsubscribe function. */
export function onServerChanged(listener: () => void): () => void {
  window.addEventListener(SERVER_CHANGED_EVENT, listener);
  return () => window.removeEventListener(SERVER_CHANGED_EVENT, listener);
}

/** Mirror of the relay's own base URL policy, so the UI can explain rejection. */
export function looksLikeServerUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    if (url.username || url.password) return false;
    return url.pathname === '/' || url.pathname === '';
  } catch {
    return false;
  }
}

/** Push the configured base URL into the relay (idempotent, safe at startup). */
export async function pushServerToRelay(baseUrl: string): Promise<boolean> {
  const response = await api.post(
    RELAY_CONFIGURE_PATH,
    { baseUrl },
    { baseURL: '', headers: { 'content-type': 'application/json' }, timeout: 10_000, validateStatus: () => true },
  );
  return response.status === 200;
}

/**
 * Point MeloAmp at a Melodee server.
 *
 * @param rawBaseUrl user-entered base URL, e.g. `https://melodee.example`
 */
export async function configureServer(rawBaseUrl: string): Promise<ServerProbe> {
  const candidate = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!looksLikeServerUrl(candidate)) return { ok: false, reason: 'invalid-url' };
  const stored = `${candidate}/`;
  let accepted: boolean;
  try {
    accepted = await pushServerToRelay(stored);
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
  if (!accepted) return { ok: false, reason: 'invalid-url' };
  setStoredServerBaseUrl(stored);
  return probeServer();
}

/** Ask the relay for the server's capabilities through the API base. */
export async function probeServer(): Promise<ServerProbe> {
  if (!getServerBaseUrl()) return { ok: false, reason: 'not-configured' };
  try {
    const response = await api.get<WireCapabilities>(MELODEE_ROUTES.capabilities(), {
      timeout: 10_000,
      validateStatus: () => true,
    });
    if (response.status === 401 || response.status === 403) return { ok: false, reason: 'unauthorized' };

    const body = response.data;
    // Any Melodee server reports the schema family it speaks. `authentication`
    // is an object keyed by method (deviceAuthorization), never an array.
    const looksLikeMelodee =
      response.status === 200 &&
      typeof body === 'object' &&
      body !== null &&
      typeof body.apiVersion === 'string';
    return looksLikeMelodee ? { ok: true, capabilities: body } : { ok: false, reason: 'not-melodee' };
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
}

/**
 * Best-effort sync of the stored base URL into the relay.
 *
 * `vite dev` keeps the relay target in memory, so every fresh dev server needs
 * the app to push its stored URL before the first API call.
 */
export async function syncServerToRelay(): Promise<void> {
  const baseUrl = getServerBaseUrl();
  if (!baseUrl) return;
  try {
    const current = await api.get<{ baseUrl?: string | null }>(RELAY_CONFIGURE_PATH, {
      baseURL: '',
      timeout: 5_000,
      validateStatus: () => true,
    });
    if (current.status === 200 && current.data?.baseUrl === baseUrl.replace(/\/+$/, '')) return;
    await pushServerToRelay(baseUrl);
  } catch {
    /* The relay is not reachable (tests, static preview); API calls will report it. */
  }
}
