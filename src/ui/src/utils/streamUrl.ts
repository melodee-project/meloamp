/**
 * Stream references.
 *
 * A Melodee track carries **no** stream URL: the contract derives the path from
 * the track id (`GET /api/v1/tracks/{id}/stream`). Because that endpoint
 * authenticates with an `Authorization` header — which an `<audio>` element
 * cannot send — the reference the renderer uses is the same-origin relay path,
 * and the shell attaches the credential when it proxies the request.
 *
 * The consequence this file exists to enforce: **no credential ever appears in a
 * stream URL**, so nothing sensitive is persisted with the queue, written to an
 * M3U export, left in browser history or visible in a server access log.
 */

import { RELAY_API_BASE } from '../melodee/relay';
import { MELODEE_ROUTES } from '../melodee/routes';

/** The relay-served stream reference for a track (contains no credential). */
export function buildStreamUrl(trackId: string | number | null | undefined): string {
  if (trackId === null || trackId === undefined || trackId === '') return '';
  return `${RELAY_API_BASE}${MELODEE_ROUTES.trackStream(String(trackId))}`;
}

/**
 * The relay-served stream reference for one entry of a public share.
 *
 * Public share media lives under its own contract path; the token in it is the
 * share's own public token, not the listener's credential.
 */
export function buildPublicShareStreamUrl(shareToken: string, trackId: string): string {
  return `${RELAY_API_BASE}${MELODEE_ROUTES.publicShareStream(shareToken, trackId)}`;
}

/** Query parameters that are auth material, whatever they are called. */
const AUTH_PARAMETER = /^(jwt|token|access_token|apiKey|auth|password)$/i;

/**
 * Strip auth material from a stored stream URL.
 *
 * Kept for the upgrade path: a queue persisted by an older MeloAmp may contain a
 * stream URL with a credential in it, and that must not survive into the current
 * session's storage. Melodee stream references never carry one, so applying this
 * to a current reference is a no-op.
 *
 * The form of the input is preserved: a relative reference stays relative, so
 * the queue keeps working if the app is served from another origin, and
 * something that is not a URL at all is returned unmangled apart from any auth
 * parameter in it.
 */
export function stripStreamAuth(url: string | undefined | null): string {
  if (!url) return '';
  const absolute = /^https?:\/\//i.test(url);
  if (!absolute && !url.startsWith('/')) return url.replace(/[?&](jwt|token|access_token|apiKey|auth|password)=[^&#]*/gi, '');
  try {
    const parsed = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1');
    for (const name of [...parsed.searchParams.keys()]) {
      if (AUTH_PARAMETER.test(name)) parsed.searchParams.delete(name);
    }
    return absolute ? parsed.toString() : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return url.replace(/[?&](jwt|token|access_token|apiKey|auth|password)=[^&#]*/gi, '');
  }
}
