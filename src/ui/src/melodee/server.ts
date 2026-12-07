/**
 * The Melodee server this MeloAmp instance is pointed at.
 *
 * The renderer never contacts the server directly: it uses the same-origin
 * loopback relay (`/relay/...`) served by the Electron shell (and by `vite dev`
 * with the same module). The relay only forwards to a base URL that has been
 * configured here, so switching servers is a single round trip — and the
 * server probe doubles as "is this really a Melodee server".
 *
 * The probe has two layers because the two useful documents sit on opposite
 * sides of the credential: `/auth/capabilities` is public and proves the server
 * is Melodee, while `/capabilities` (paging, play policy) requires the bearer
 * and therefore answers only after the device grant.
 */

import {
  DEFAULT_MAX_PAGE_SIZE,
  SUPPORTED_API_VERSION,
  isCompatibleCapabilities,
  isMelodeeDiscovery,
  maxPageSizeOf,
  type WireCapabilities,
} from './capabilities';
import { melodeeGet } from './http';
import { RELAY_CONFIGURE_PATH, type RelayCertificateInfo } from './relay';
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
export type { RelayCertificateInfo };

/** localStorage key holding the Melodee base URL. */
export const SERVER_URL_STORAGE_KEY = 'melodee.serverUrl';
/**
 * localStorage key holding the user's per-server decision to accept a
 * certificate that does not verify.
 *
 * The relay persists the same fact, but the renderer pushes both on start-up:
 * `vite dev` keeps the relay in memory, so without this the decision would be
 * forgotten on every dev-server restart.
 */
export const SERVER_TRUST_STORAGE_KEY = 'melodee.allowUntrustedCertificate';
/** Broadcast when the configured server changes, so mounted views can follow. */
export const SERVER_CHANGED_EVENT = 'meloamp:server-changed';

export type ServerProbeFailure =
  | 'not-configured'
  | 'invalid-url'
  | 'unreachable'
  | 'certificate'
  | 'not-melodee'
  | 'unsupported-api-version'
  | 'unauthorized';

/**
 * The outcome of probing a server.
 *
 * `capabilities` is null while MeloAmp is not signed in yet: the server is
 * reachable and identified, but the authenticated descriptor is still behind
 * the credential the device flow is about to issue.
 */
export type ServerProbe =
  | { ok: true; capabilities: WireCapabilities | null }
  | { ok: false; reason: ServerProbeFailure; certificate?: RelayCertificateInfo };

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

/** Whether the user chose to accept this server's unverifiable certificate. */
export function getStoredServerTrust(): boolean {
  try {
    return localStorage.getItem(SERVER_TRUST_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setStoredServerTrust(allowUntrustedCertificate: boolean): void {
  try {
    if (allowUntrustedCertificate) localStorage.setItem(SERVER_TRUST_STORAGE_KEY, 'true');
    else localStorage.removeItem(SERVER_TRUST_STORAGE_KEY);
  } catch {
    /* Storage is unavailable; the relay keeps the decision for this run. */
  }
  window.dispatchEvent(new Event(SERVER_CHANGED_EVENT));
}

/** Subscribe to server changes. Returns an unsubscribe function. */
export function onServerChanged(listener: () => void): () => void {
  window.addEventListener(SERVER_CHANGED_EVENT, listener);
  return () => window.removeEventListener(SERVER_CHANGED_EVENT, listener);
}

/**
 * Forget the configured server, returning the app to server selection.
 *
 * A device credential belongs to exactly one server, so signing out drops both:
 * leaving the address behind would send the next sign-in straight back to the
 * server the user just left, with no way to choose a different one. The
 * certificate decision is forgotten with it — that decision was made for the
 * server being left, and a fresh sign-in must not inherit it.
 *
 * The relay keeps its own copy of the target until the next `configureServer`.
 * That is deliberate: the sign-out revoke call still has to reach the server it
 * is revoking against, and with no stored URL the app issues no other request.
 */
export function clearServerSelection(): void {
  try {
    localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    localStorage.removeItem(SERVER_TRUST_STORAGE_KEY);
  } catch {
    /* Storage is unavailable (private mode); the relay holds the target for this run. */
  }
  lastCapabilities = null;
  window.dispatchEvent(new Event(SERVER_CHANGED_EVENT));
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

/**
 * Push the configured base URL (and its certificate decision) into the relay.
 *
 * Idempotent, safe at startup.
 */
export async function pushServerToRelay(baseUrl: string, allowUntrustedCertificate = false): Promise<boolean> {
  const { status } = await relayRequest(RELAY_CONFIGURE_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ baseUrl, allowUntrustedCertificate }),
  });
  return status === 200;
}

export interface ConfigureServerOptions {
  /**
   * Accept a certificate that does not verify for this server.
   *
   * Only ever set from an explicit user decision on the setup screen; changing
   * the server address discards it.
   */
  allowUntrustedCertificate?: boolean;
}

/**
 * Point MeloAmp at a Melodee server.
 *
 * @param rawBaseUrl user-entered base URL, e.g. `https://melodee.example`
 */
export async function configureServer(
  rawBaseUrl: string,
  options: ConfigureServerOptions = {},
): Promise<ServerProbe> {
  const candidate = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!looksLikeServerUrl(candidate)) return { ok: false, reason: 'invalid-url' };
  const stored = `${candidate}/`;
  // Re-configuring the same server must not silently revoke a trust decision the
  // user already made; a different server never inherits it.
  const allowUntrustedCertificate =
    options.allowUntrustedCertificate ?? (stored === getServerBaseUrl() && getStoredServerTrust());
  let accepted: boolean;
  try {
    accepted = await pushServerToRelay(stored, allowUntrustedCertificate);
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
  if (!accepted) return { ok: false, reason: 'invalid-url' };
  setStoredServerTrust(allowUntrustedCertificate);
  setStoredServerBaseUrl(stored);
  return probeServer();
}

/** Classify a relay/API failure into the reason the setup screen explains. */
function probeFailure(error: unknown): Extract<ServerProbe, { ok: false }> {
  const failure = error as
    | { code?: string; status?: number; certificate?: RelayCertificateInfo | null }
    | null
    | undefined;
  if (failure?.code === 'relay_tls_untrusted') {
    return { ok: false, reason: 'certificate', certificate: failure.certificate ?? undefined };
  }
  const status = failure?.status ?? 0;
  if (status === 0 || failure?.code === 'relay_unreachable') return { ok: false, reason: 'unreachable' };
  if (status === 401 || status === 403) return { ok: false, reason: 'unauthorized' };
  return { ok: false, reason: 'not-melodee' };
}

/**
 * Ask the configured server who it is, and — when signed in — what it supports.
 *
 * The public discovery document answers "Melodee or not". The capabilities
 * document is authenticated, so a 401 there is the normal pre-sign-in answer and
 * is reported as a reachable server rather than a failure.
 */
export async function probeServer(): Promise<ServerProbe> {
  if (!getServerBaseUrl()) return { ok: false, reason: 'not-configured' };

  try {
    const discovery = await melodeeGet<unknown>(MELODEE_ROUTES.authCapabilities());
    if (!isMelodeeDiscovery(discovery)) return { ok: false, reason: 'not-melodee' };
  } catch (error) {
    return probeFailure(error);
  }

  try {
    const capabilities = await melodeeGet<WireCapabilities>(MELODEE_ROUTES.capabilities());
    if (typeof capabilities?.apiVersion !== 'string') return { ok: false, reason: 'not-melodee' };
    if (capabilities.apiVersion !== SUPPORTED_API_VERSION || !isCompatibleCapabilities(capabilities)) {
      return { ok: false, reason: 'unsupported-api-version' };
    }
    lastCapabilities = capabilities;
    return { ok: true, capabilities };
  } catch (error) {
    const failure = probeFailure(error);
    // Without a credential the server correctly refuses the authenticated
    // document; that is the state the device flow exists to fix.
    if (failure.reason === 'unauthorized') {
      lastCapabilities = null;
      return { ok: true, capabilities: null };
    }
    return failure;
  }
}

/**
 * Best-effort sync of the stored server settings into the relay.
 *
 * `vite dev` keeps the relay target in memory, so every fresh dev server needs
 * the app to push its stored URL before the first API call. The certificate
 * decision is part of that state, or a trusted self-signed server would be
 * rejected again after every restart.
 */
export async function syncServerToRelay(): Promise<void> {
  const baseUrl = getServerBaseUrl();
  if (!baseUrl) return;
  const expectedTrust = getStoredServerTrust();
  try {
    const current = await relayRequest<{ baseUrl?: string | null; allowUntrustedCertificate?: boolean }>(
      RELAY_CONFIGURE_PATH,
      { method: 'GET' },
    );
    const sameTarget = current.status === 200 && current.data?.baseUrl === baseUrl.replace(/\/+$/, '');
    const sameTrust = Boolean(current.data?.allowUntrustedCertificate) === expectedTrust;
    if (sameTarget && sameTrust) return;
    await pushServerToRelay(baseUrl, expectedTrust);
  } catch {
    /* The relay is not reachable (tests, static preview); API calls will report it. */
  }
}

export { DEFAULT_MAX_PAGE_SIZE };
