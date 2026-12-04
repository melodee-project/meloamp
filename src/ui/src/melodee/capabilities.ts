/**
 * What `GET /api/v1/capabilities` answers — the contract discovery document.
 *
 * MeloAmp uses two facts from it: which schema the server speaks (`apiVersion`)
 * and how devices are supposed to authenticate (`authentication.deviceAuthorization`).
 * Field names and optionality follow `api/openapi/v1/openapi.json` exactly; the
 * server marks everything optional because a capability document is additive, so
 * nothing here may be assumed present except what the probe checks.
 */
export interface WireDeviceAuthorizationCapability {
  /** Whether this server implements the OAuth 2.0 Device Authorization Grant. */
  supported?: boolean;
  /** Grant endpoint, relay-relative (the relay rewrites it onto its own host). */
  deviceAuthorizationEndpoint?: string;
  tokenEndpoint?: string;
  /** Where the user types the code; the relay rewrites it to the real server. */
  verificationUri?: string;
  /** Supported scopes, e.g. `catalog.read`, `playback.report`. */
  scopes?: string[];
  /** Polling guidance in seconds. */
  intervalSeconds?: number;
  lifetimeSeconds?: number;
  userCodeFormat?: string;
}

export interface WireAuthenticationCapability {
  deviceAuthorization?: WireDeviceAuthorizationCapability;
}

export interface WireCapabilities {
  /** Schema family this server speaks, e.g. `"v1"`. */
  apiVersion?: string;
  authentication?: WireAuthenticationCapability;
  playback?: {
    gapless?: boolean;
    replayGain?: boolean;
  };
  search?: Record<string, unknown>;
  library?: {
    artistLookup?: boolean;
  };
  ingestion?: Record<string, unknown>;
  radio?: Record<string, unknown>;
}
