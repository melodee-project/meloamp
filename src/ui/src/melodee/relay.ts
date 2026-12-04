/**
 * The loopback relay's address and control surface.
 *
 * MeloAmp's renderer never sends a cross-origin request or a credential to a
 * Melodee server directly. Everything — API traffic and the two control calls
 * that keep the relay pointed at the right server with the right bearer — goes
 * to the relay the Electron main process (or, in development, the Vite plugin)
 * binds to 127.0.0.1. Same-origin, so there are no CORS preflights and no
 * `Origin` header to trip a Melodee 403.
 *
 * The relay refuses any target other than the URL last handed to it by
 * `configureServer` and never logs bearer tokens or media query strings.
 */

/** The relay's route prefix. */
export const RELAY_BASE = '/relay';

/** Where API requests are sent instead of the Melodee host. */
export const RELAY_API_BASE = `${RELAY_BASE}/api/v1`;

/** `POST` a new target base URL; the relay validates and forgets the old bearer. */
export const RELAY_CONFIGURE_PATH = `${RELAY_BASE}/configure`;

/** `PUT` the device bearer for header-less media requests, `DELETE` to withdraw it. */
export const RELAY_SESSION_PATH = `${RELAY_BASE}/session`;

/**
 * The certificate facts the relay reports when a server's TLS certificate does
 * not verify.
 *
 * Melodee is self-hosted, so a development or home server often presents a
 * certificate signed by a CA only that machine knows. The relay still refuses it
 * by default; these facts are what the setup screen shows so the user can decide
 * whether to trust that particular server.
 */
export interface RelayCertificateInfo {
  /** Distinguished name summary, e.g. `melodee.localhost`. */
  subject: string;
  /** Issuer summary, e.g. `Melodee Development CA`. */
  issuer: string;
  validFrom: string | null;
  validTo: string | null;
  /** SHA-256 fingerprint as Node formats it (`AA:BB:…`). */
  fingerprintSha256: string | null;
  selfSigned: boolean;
}

/** Map a Melodee route template (`/auth/device/code`) onto the relay path. */
export function buildRelayApiPath(path: string): string {
  const template = path.startsWith('/') ? path : `/${path}`;
  return `${RELAY_API_BASE}${template}`;
}
