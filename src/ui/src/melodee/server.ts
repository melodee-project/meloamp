/**
 * The Melodee server this MeloAmp instance is pointed at.
 *
 * The renderer never contacts the server directly: it uses the same-origin
 * loopback relay (`/relay/...`) served by the Electron shell (and by `vite dev`
 * with the same module). The relay only forwards to a base URL that has been
 * configured here, so switching servers is a single round trip — and the
 * capabilities probe doubles as "is this really a Melodee server".
 */

import {
  DEFAULT_MAX_PAGE_SIZE,
  SUPPORTED_API_VERSION,
  isCompatibleCapabilities,
  maxPageSizeOf,
  type WireCapabilities,
} from './capabilities';
import { melodeeGet } from './http';
import { RELAY_CONFIGURE_PATH } from './relay';
import { MELODEE_ROUTES } from './routes';

// One definition of the relay's address, shared with every caller.
export {
  RELAY_API_BASE,
  RELAY_BASE,
  RELAY_CONFIGURE_PATH as RELAY_CONFIG_PATH,
  RELAY_CONFIGURE_PATH,
  RELAY_SESSION_PATH,
} from './relay';
export { SUPPORTED_API_VERSION };
export type { WireCapabilities };

/** localStorage key holding the Melodee base URL. */
export const SERVER_URL_STORAGE_KEY = 'melodee.serverUrl';
/** Broadcast when the configured server changes, so mounted views can follow. */
export const SERVER_CHANGED_EVENT = 'meloamp:server-changed';

export type ServerProbeFailure =
  | 'not-configured'
  | 'invalid-url'
  | 'unreachable'
  | 'not-melodee'
  | 'unsupported-api-version'
  | 'unauthorized';

export type ServerProbe = { ok: true; capabilities: WireCapabilities } | { ok: false; reason: ServerProbeFailure };

/** The last capabilities document read from the configured server, if any. */
let lastCapabilities: WireCapabilities | null = null;

export function getCapabilities(): WireCapabilities | null {
  return lastCapabilities;
}

/** Largest page size the configured server accepts (25 until it says otherwise). */
export function getMaxPageSize(): number {
  return maxPageSizeOf(lastCapabilities);
}

/**
 * The play policy the server applies to `POST /plays`.
 *
 * The player uses it to decide when a listen is worth reporting; the server
 * always has the final say, so this is an optimisation, never a claim.
 */
export function getPlayPolicy(): { minimumPlayedMs: number; minimumFractionBasisPoints: number } | null {
  const caps = lastCapabilities;
  if (!caps || typeof caps.playMinimumPlayedMs !== 'number') return null;
  return {
    minimumPlayedMs: caps.playMinimumPlayedMs,
    minimumFractionBasisPoints: caps.playMinimumFractionBasisPoints ?? 0,
  };
}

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
  lastCapabilities = null;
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

async function relayRequest<T>(path: string, init: RequestInit): Promise<{ status: number; data: T | null }> {
  const response = await fetch(path, init);
  // The relay answers some control routes with no body at all, and a proxy can
  // answer with HTML, so a non-JSON body is a null payload rather than a crash.
  const text = await response.text().catch(() => '');
  try {
    return { status: response.status, data: text ? (JSON.parse(text) as T) : null };
  } catch {
    return { status: response.status, data: null };
  }
}

/** Push the configured base URL into the relay (idempotent, safe at startup). */
export async function pushServerToRelay(baseUrl: string): Promise<boolean> {
  const { status } = await relayRequest(RELAY_CONFIGURE_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ baseUrl }),
  });
  return status === 200;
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

/** Ask the relay for the server's capabilities and check the API family. */
export async function probeServer(): Promise<ServerProbe> {
  if (!getServerBaseUrl()) return { ok: false, reason: 'not-configured' };
  try {
    const capabilities = await melodeeGet<WireCapabilities>(MELODEE_ROUTES.capabilities());
    if (typeof capabilities?.apiVersion !== 'string') return { ok: false, reason: 'not-melodee' };
    if (capabilities.apiVersion !== SUPPORTED_API_VERSION) return { ok: false, reason: 'unsupported-api-version' };
    if (!isCompatibleCapabilities(capabilities)) return { ok: false, reason: 'unsupported-api-version' };
    lastCapabilities = capabilities;
    return { ok: true, capabilities };
  } catch (error) {
    const status = (error as { status?: number }).status ?? 0;
    if (status === 401 || status === 403) return { ok: false, reason: 'unauthorized' };
    if (status === 0) return { ok: false, reason: 'unreachable' };
    return { ok: false, reason: 'not-melodee' };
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
    const current = await relayRequest<{ baseUrl?: string | null }>(RELAY_CONFIGURE_PATH, { method: 'GET' });
    if (current.status === 200 && current.data?.baseUrl === baseUrl.replace(/\/+$/, '')) return;
    await pushServerToRelay(baseUrl);
  } catch {
    /* The relay is not reachable (tests, static preview); API calls will report it. */
  }
}

export { DEFAULT_MAX_PAGE_SIZE };
