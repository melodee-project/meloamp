/**
 * MeloAmp's Melodee session: the OAuth 2.0 device authorization grant.
 *
 * Melodee has no passwords in the app: a native client asks the server for a
 * user code, shows it, and opens the server's own sign-in page in the system
 * browser. The user signs in there (passkey, magic link, …) and approves the
 * code; this module polls the token endpoint and keeps the resulting bearer
 * credential. MeloAmp never sees or stores credentials, and it can only ask for
 * the scopes the user is shown and can refuse.
 *
 * The device credential is not refreshable, so expiry is surfaced as a new
 * sign-in prompt rather than a silent renewal.
 */

import { MELODEE_ROUTES } from './routes';
import { RELAY_API_BASE } from './relay';
import type { WireDeviceCode, WireDeviceToken, WireApiError } from './wire';

/** Registered public client id (`MELODEE_DEVICE_CLIENT_IDS` on the server). */
export const DEVICE_CLIENT_ID: string = import.meta.env.VITE_MELODEE_CLIENT_ID ?? 'meloamp';

/** Scopes MeloAmp needs to browse, play, favourite, rate and keep playlists. */
export const DEVICE_SCOPES: readonly string[] = Object.freeze([
  'catalog.read',
  'catalog.favorite.write',
  'playback.report',
  'listener.read',
  'listener.write',
]);

export const SESSION_CHANGED_EVENT = 'meloamp:auth-changed';

const TOKEN_KEY = 'melodee.deviceToken';
const EXPIRES_KEY = 'melodee.tokenExpiresAtMillis';
const SCOPES_KEY = 'melodee.tokenScopes';
/** The OAuth 2.0 Device Authorization Grant, spelled out by the server. */
export const DEVICE_GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code';
const CHALLENGE_KEY = 'melodee.signInChallenge';
const DEVICE_CODE_KEY = 'melodee.signInDeviceCode';

/** Poll interval floor, matching the server's own minimum. */
const MIN_POLL_INTERVAL_SECONDS = 2;
/** Ask the user to sign in again shortly before the credential actually expires. */
const EXPIRY_WARNING_MS = 24 * 60 * 60 * 1000;

export type SessionPhase = 'signed-out' | 'sign-in-pending' | 'signed-in';

export interface SignInChallenge {
  userCode: string;
  verificationUri: string;
  expiresAtMillis: number;
  intervalSeconds: number;
}

export type PollOutcome =
  | { status: 'approved' }
  | { status: 'denied' }
  | { status: 'expired' }
  | { status: 'cancelled' }
  | { status: 'error'; code: string; message: string };

let pollAbort: AbortController | null = null;
let currentChallenge: SignInChallenge | null = null;
let lastOutcome: PollOutcome | null = null;

function readStorage(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(storage: Storage, key: string, value: string | null): void {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    /* Private browsing: the session lives in memory only. */
  }
}

function notify(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
}

export function getAccessToken(): string | null {
  const token = readStorage(localStorage, TOKEN_KEY);
  if (!token) return null;
  const expiresAt = Number(readStorage(localStorage, EXPIRES_KEY) ?? '0');
  if (expiresAt && expiresAt <= Date.now()) return null;
  return token;
}

export function getExpiresAtMillis(): number | null {
  const value = Number(readStorage(localStorage, EXPIRES_KEY) ?? '0');
  return value > 0 ? value : null;
}

export function getGrantedScopes(): string[] {
  try {
    const parsed = JSON.parse(readStorage(localStorage, SCOPES_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((scope): scope is string => typeof scope === 'string') : [];
  } catch {
    return [];
  }
}

export function isAuthenticated(): boolean {
  return getAccessToken() !== null;
}

/** True when the credential expires within a day (or has already expired). */
export function isExpiringSoon(): boolean {
  const expiresAt = getExpiresAtMillis();
  return expiresAt !== null && expiresAt - Date.now() <= EXPIRY_WARNING_MS;
}

export function getChallenge(): SignInChallenge | null {
  if (currentChallenge) return currentChallenge;
  const stored = readStorage(sessionStorage, CHALLENGE_KEY);
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored) as SignInChallenge;
    if (typeof parsed.userCode !== 'string' || typeof parsed.verificationUri !== 'string') return null;
    if (parsed.expiresAtMillis <= Date.now()) {
      writeStorage(sessionStorage, CHALLENGE_KEY, null);
      return null;
    }
    currentChallenge = parsed;
    return parsed;
  } catch {
    return null;
  }
}

export function getLastOutcome(): PollOutcome | null {
  return lastOutcome;
}

export function getPhase(): SessionPhase {
  if (isAuthenticated()) return 'signed-in';
  return getChallenge() ? 'sign-in-pending' : 'signed-out';
}

export function onSessionChanged(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(SESSION_CHANGED_EVENT, listener);
  return () => window.removeEventListener(SESSION_CHANGED_EVENT, listener);
}

/**
 * Revoke a device credential at the server.
 *
 * A device credential lives for 30 days and Melodee has no interactive session
 * to end, so forgetting it locally would leave a live credential the user cannot
 * see. `DELETE /auth/automation-tokens/self` acts on the presenting credential —
 * the one `/auth/*` call (besides `principal`) a device bearer may make. A 404
 * counts as revoked: the credential is gone either way. A credential the server
 * cannot be told about is still dropped locally by the caller.
 */
export async function revokeDeviceCredential(token: string): Promise<boolean> {
  try {
    const response = await fetch(`${RELAY_API_BASE}${MELODEE_ROUTES.automationCredentialSelf()}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
    });
    return response.ok || response.status === 404;
  } catch {
    return false;
  }
}

/**
 * Sign out: revoke the credential at the server, then forget it.
 *
 * Failure to reach the server never strands the user: the local credential is
 * dropped regardless.
 */
export async function signOut(): Promise<{ revoked: boolean }> {
  const token = getAccessToken();
  const revoked = token ? await revokeDeviceCredential(token) : false;
  clearSession();
  return { revoked };
}

/** Forget the local credential without contacting the server. */
export function clearSession(): void {
  stopPolling();
  currentChallenge = null;
  lastOutcome = null;
  writeStorage(localStorage, TOKEN_KEY, null);
  writeStorage(localStorage, EXPIRES_KEY, null);
  writeStorage(localStorage, SCOPES_KEY, null);
  notify();
}

/** Cancel a pending sign-in (the user closed the dialog or changed server). */
export function stopPolling(): void {
  pollAbort?.abort();
  pollAbort = null;
  currentChallenge = null;
  writeStorage(sessionStorage, CHALLENGE_KEY, null);
  writeStorage(sessionStorage, DEVICE_CODE_KEY, null);
}

async function postJson<T>(path: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<{ status: number; data: T | null; error: WireApiError | null }> {
  const response = await fetch(`${RELAY_API_BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const text = await response.text();
  // The API answers 204 and proxy errors with bodies that are not JSON at all.
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  const envelope = parsed && typeof parsed === 'object' && 'error' in parsed ? (parsed as WireApiError) : null;
  return { status: response.status, data: envelope ? null : (parsed as T), error: envelope };
}

/**
 * Request a user code and start polling for approval.
 *
 * Calling this again while a code is pending replaces it.
 */
/**
 * Ensure a sign-in attempt is in flight, starting one only if needed.
 *
 * Returns the pending challenge while the user still has to enter a code, and
 * null once a usable credential exists.
 */
export async function requireSignIn(): Promise<SignInChallenge | null> {
  if (isAuthenticated()) return null;
  const pending = getChallenge();
  if (pending) return pending;
  return startSignIn();
}

export async function startSignIn(): Promise<SignInChallenge> {
  stopPolling();
  const controller = new AbortController();
  pollAbort = controller;
  const response = await postJson<WireDeviceCode>(
    MELODEE_ROUTES.deviceCode(),
    { clientId: DEVICE_CLIENT_ID, scopes: [...DEVICE_SCOPES] },
    controller.signal,
  );

  if (response.status !== 200 || !response.data?.deviceCode) {
    pollAbort = null;
    const message = response.error?.error?.message ?? 'The Melodee server did not issue a sign-in code.';
    throw new Error(message);
  }
  const interval = Math.max(MIN_POLL_INTERVAL_SECONDS, response.data.interval || MIN_POLL_INTERVAL_SECONDS);
  currentChallenge = {
    userCode: response.data.userCode,
    verificationUri: response.data.verificationUri,
    expiresAtMillis: Date.now() + response.data.expiresIn * 1000,
    intervalSeconds: interval,
  };
  lastOutcome = null;
  writeStorage(sessionStorage, CHALLENGE_KEY, JSON.stringify(currentChallenge));
  // The device code lives in session storage only: it is short-lived, and this
  // lets a reload of the window resume polling instead of issuing a second code.
  writeStorage(sessionStorage, DEVICE_CODE_KEY, response.data.deviceCode);
  notify();
  void pollUntilSettled(controller.signal, response.data.deviceCode, interval);
  return currentChallenge;
}

/**
 * Resume polling after a window reload when a sign-in was still pending.
 *
 * @returns the resumed challenge, or null when nothing is pending.
 */
export function resumeSignIn(): SignInChallenge | null {
  const challenge = getChallenge();
  const deviceCode = readStorage(sessionStorage, DEVICE_CODE_KEY);
  if (!challenge || !deviceCode || pollAbort) return challenge;
  const controller = new AbortController();
  pollAbort = controller;
  void pollUntilSettled(controller.signal, deviceCode, challenge.intervalSeconds);
  return challenge;
}

function storeToken(token: WireDeviceToken): void {
  writeStorage(localStorage, TOKEN_KEY, token.accessToken);
  writeStorage(localStorage, EXPIRES_KEY, String(Date.now() + token.expiresIn * 1000));
  writeStorage(localStorage, SCOPES_KEY, JSON.stringify(token.scopes ?? []));
}

async function pollUntilSettled(
  signal: AbortSignal,
  deviceCode: string,
  startIntervalSeconds: number,
): Promise<PollOutcome> {
  let intervalSeconds = Math.max(MIN_POLL_INTERVAL_SECONDS, startIntervalSeconds);
  const body = { clientId: DEVICE_CLIENT_ID, deviceCode };

  for (;;) {
    if (signal.aborted) return settle({ status: 'cancelled' });
    const challenge = currentChallenge;
    if (challenge && challenge.expiresAtMillis <= Date.now()) return settle({ status: 'expired' });

    await sleep(intervalSeconds * 1000, signal);
    if (signal.aborted) return settle({ status: 'cancelled' });

    let response: Awaited<ReturnType<typeof postJson<WireDeviceToken>>>;
    try {
      response = await postJson<WireDeviceToken>(MELODEE_ROUTES.deviceToken(), body, signal);
    } catch (error) {
      if (signal.aborted) return settle({ status: 'cancelled' });
      // Network trouble is not fatal: keep polling until the code expires.
      void error;
      continue;
    }

    if (response.status === 200 && response.data?.accessToken) {
      storeToken(response.data);
      currentChallenge = null;
      writeStorage(sessionStorage, CHALLENGE_KEY, null);
      lastOutcome = { status: 'approved' };
      notify();
      return lastOutcome;
    }

    const code = response.error?.error?.code ?? '';
    if (code === 'authorization_pending') continue;
    if (code === 'slow_down') {
      intervalSeconds += 5;
      continue;
    }
    if (code === 'expired_token') return settle({ status: 'expired' });
    if (code === 'access_denied') return settle({ status: 'denied' });
    return settle({
      status: 'error',
      code: code || 'unknown',
      message: response.error?.error?.message ?? 'Sign-in could not be completed.',
    });
  }
}

function settle(outcome: PollOutcome): PollOutcome {
  lastOutcome = outcome;
  if (outcome.status !== 'cancelled') {
    currentChallenge = null;
    writeStorage(sessionStorage, CHALLENGE_KEY, null);
    writeStorage(sessionStorage, DEVICE_CODE_KEY, null);
  }
  notify();
  return outcome;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (!signal) return;
    if (signal.aborted) {
      clearTimeout(timer);
      resolve();
      return;
    }
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}
