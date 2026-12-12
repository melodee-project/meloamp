/**
 * What `GET /api/v1/capabilities` answers — the server's own descriptor.
 *
 * Field names, optionality and value domains are exactly the `Capabilities`
 * schema in `contracts/openapi/v1/openapi.json`. Everything is required by the
 * contract, but a capability document is additive, so the client still reads
 * each field defensively and never assumes a future server keeps a field.
 *
 * The document is behind the credential (`security: bearerAuth`/`cookieAuth`),
 * so MeloAmp reads it once a device grant exists and uses it for three
 * operational facts it must obey:
 *   - `maxPageSize` — page requests larger than this are rejected (400);
 *   - `playMinimumPlayedMs` / `playMinimumFractionBasisPoints` — the play policy
 *     that decides whether a `POST /plays` event is recorded at all, so the
 *     player can report on a boundary the server agrees with;
 *   - `authentication` — the mechanisms accepted for protected routes. A device
 *     grant yields a bearer, so `bearer` must be listed.
 *
 * Before a credential exists, `isMelodeeDiscovery` recognises the server from
 * the public `/auth/capabilities` document instead.
 *
 * Note what is *not* here: the device-flow parameters (user code, verification
 * URI, polling interval) come from `POST /auth/device/code` itself, and no
 * capability advertises them.
 */

/**
 * The contract marks the operational members required and leaves the
 * dynamic-playlist block optional; readers still check defensively, because a
 * document written by a future or non-Melodee proxy is exactly the case the
 * probe exists to survive.
 */
/** @schema Capabilities */
export interface WireCapabilities {
  /** Native API major version; the API this client speaks is `v1`. */
  apiVersion: string;
  /** Server software version (display only — never a compatibility claim). */
  serverVersion: string;
  /** Mechanisms accepted for protected routes, e.g. `["bearer", "cookie"]`. */
  authentication: string[];
  /** Largest `limit` the server accepts on a paged route. */
  maxPageSize: number;
  /** Whether `Range` requests on a stream are honoured. */
  rangeStreaming: boolean;
  /** Strong stream validator scheme, e.g. `sha256`. */
  streamValidator: string;
  /** Revision of the play policy in force. */
  playPolicyRevision: number;
  /** Minimum played duration a play event must reach to be recorded. */
  playMinimumPlayedMs: number;
  /** Minimum played fraction (basis points, 10000 = 100%) to be recorded. */
  playMinimumFractionBasisPoints: number;
  /** Dynamic-playlist limits, or null where the server does not support them. */
  dynamicPlaylists?: WireDynamicPlaylistCapabilities | null;
}

/** @schema DynamicPlaylistCapabilities */
export interface WireDynamicPlaylistCapabilities {
  definitionSchemaVersion: 'melodee-dynamic-playlist/1';
  evaluationTtlSeconds: number;
  maxPageSize: number;
  maxTracks: number;
  snapshotSchemaVersion: 'melodee-playlist-snapshot/1';
  supportedOrders: (
    | 'title_asc'
    | 'title_desc'
    | 'random'
    | 'play_count_desc'
    | 'last_played_desc'
    | 'rating_desc'
  )[];
}

/** The API family this client implements. */
export const SUPPORTED_API_VERSION = 'v1';

/**
 * Conservative bounds when a server omits the `dynamicPlaylists` block.
 *
 * The block is optional in the contract. A server that predates definitions
 * still accepts the legacy playlist routes, so the management screen uses these
 * limits only to keep a draft valid; every real write is still server-validated.
 */
export const DEFAULT_DYNAMIC_PLAYLIST_CAPABILITIES: WireDynamicPlaylistCapabilities = {
  definitionSchemaVersion: 'melodee-dynamic-playlist/1',
  snapshotSchemaVersion: 'melodee-playlist-snapshot/1',
  supportedOrders: [
    'title_asc',
    'title_desc',
    'random',
    'play_count_desc',
    'last_played_desc',
    'rating_desc',
  ],
  maxTracks: 250,
  maxPageSize: 100,
  evaluationTtlSeconds: 3600,
};

/** The dynamic-playlist limits a capabilities document advertises, or defaults. */
export function dynamicPlaylistCapabilitiesOf(
  capabilities: WireCapabilities | undefined | null,
): WireDynamicPlaylistCapabilities {
  return capabilities?.dynamicPlaylists ?? DEFAULT_DYNAMIC_PLAYLIST_CAPABILITIES;
}

/**
 * `GET /api/v1/auth/capabilities` — the one public Melodee document.
 *
 * The contract's `AuthCapabilities` schema (openapi 1.3.0). MeloAmp only needs
 * it to answer "is this a Melodee server?" before a credential exists, so the
 * method objects are kept loose: a server that adds a sign-in method must not
 * stop looking like Melodee.
 */
export interface WireAuthCapabilities {
  magicLink?: { enabled?: boolean };
  recovery?: { enabled?: boolean };
  passkey?: { enabled?: boolean; rpId?: string; origin?: string };
  google?: { enabled?: boolean; browserReturnUrl?: string | null };
  browserSessions?: boolean;
  bootstrap?: 'uninitialized' | 'pending' | 'complete' | 'unknown';
}

/**
 * Whether a body is Melodee's public authentication discovery document.
 *
 * Deliberately structure-based rather than an exact schema match: this is the
 * gate that keeps MeloAmp from talking to whatever happens to answer on the
 * address the user typed, and a slightly older or newer Melodee must still pass.
 */
export function isMelodeeDiscovery(body: unknown): body is WireAuthCapabilities {
  if (!body || typeof body !== 'object') return false;
  const record = body as Record<string, unknown>;
  if (typeof record.bootstrap !== 'string') return false;
  return ['magicLink', 'recovery', 'passkey', 'google'].some(
    (method) => record[method] !== null && typeof record[method] === 'object',
  );
}

/** The authentication mechanism a MeloAmp device credential uses. */
export const REQUIRED_AUTHENTICATION_METHOD = 'bearer';

/** Fallback page size when the server does not report one. */
export const DEFAULT_MAX_PAGE_SIZE = 25;

/** Whether a capabilities document describes a server this app can talk to. */
export function isCompatibleCapabilities(capabilities: WireCapabilities | undefined | null): boolean {
  if (!capabilities || typeof capabilities.apiVersion !== 'string') return false;
  if (capabilities.apiVersion !== SUPPORTED_API_VERSION) return false;
  const methods = Array.isArray(capabilities.authentication) ? capabilities.authentication : undefined;
  // An absent list means an older or foreign document; the probe stays compatible
  // rather than locking the user out, and the first real call reports the truth.
  return methods === undefined || methods.includes(REQUIRED_AUTHENTICATION_METHOD);
}

/** Largest page size the server will accept. */
export function maxPageSizeOf(capabilities: WireCapabilities | undefined | null): number {
  const max = capabilities?.maxPageSize;
  return typeof max === 'number' && max > 0 ? max : DEFAULT_MAX_PAGE_SIZE;
}

/**
 * Whether a listen is long enough for the server's play policy to record it.
 *
 * Only an optimisation: the server qualifies every event itself, and an event
 * below the minimum is a successful request that records nothing.
 */
export function qualifiesAsPlay(
  capabilities: WireCapabilities | undefined | null,
  playedMs: number,
  totalMs: number | null,
): boolean {
  const minimumPlayedMs = capabilities?.playMinimumPlayedMs;
  if (typeof minimumPlayedMs !== 'number') return true;
  if (playedMs < minimumPlayedMs) return false;
  const basisPoints = capabilities?.playMinimumFractionBasisPoints;
  if (typeof basisPoints !== 'number' || basisPoints <= 0 || !totalMs) return true;
  return playedMs / totalMs >= basisPoints / 10_000;
}
