/**
 * Renderer-side Melodee bootstrap.
 *
 * `initMelodee()` is called once by the app shell. It keeps three things in step
 * for the whole session:
 *
 * - the **relay target**: the configured server URL is pushed into the Electron
 *   shell / dev-server relay and mirrored to `userData` so a restart re-points
 *   the relay before the first request;
 * - the **relay credential**: whenever the session changes, the bearer is handed
 *   to the relay (media requests from `<audio>` cannot send a header), and is
 *   withdrawn when the user signs out;
 * - the **pending sign-in**: a device code that survives a window reload keeps
 *   polling instead of issuing a second code.
 *
 * `signOutAndForgetServer()` is the one action that spans both stores; it lives
 * here, above them, because neither the session nor the server module may depend
 * on the other.
 *
 * Nothing here renders UI; see `components/MelodeeGate.tsx`.
 */

import { syncSessionToRelay } from './http';
import { clearLibraryDetailCache } from './libraryDetails';
import { clearTrackDetailCache } from './trackDetails';
import {
  clearSession,
  getAccessToken,
  isAuthenticated,
  onSessionChanged,
  resumeSignIn,
  revokeDeviceCredential,
} from './session';
import { clearServerSelection, getServerBaseUrl, probeServer, syncServerToRelay } from './server';

let started = false;

/** Wire the session and server state into the relay. Idempotent. */
export function initMelodee(): void {
  if (started) return;
  started = true;

  if (getServerBaseUrl()) void syncServerToRelay();
  void syncSessionToRelay();
  resumeSignIn();

  onSessionChanged(() => {
    // Track details carry per-account listener state, so a new credential must
    // not read another account's cached favorite/rating facts.
    clearTrackDetailCache();
    clearLibraryDetailCache();
    void syncSessionToRelay();
    // The capabilities document (paging, play policy) is authenticated, so it
    // becomes readable only once a grant exists. Best effort: the app works with
    // the defaults if this fails.
    if (isAuthenticated()) void probeServer();
  });
}

/**
 * Sign out of the configured server and forget which server it was.
 *
 * A credential belongs to one server, so signing out must return the app to
 * server selection rather than to a sign-in for the server being left: the
 * user may be switching accounts *or* hosts, and an automatic grant against
 * the old host would also be a credential they never asked for.
 *
 * Both local decisions are dropped before the revoke round trip, in one tick:
 * the gate reacts to each store separately, so an `await` between them would
 * leave a window where the credential is gone but the server is still selected —
 * exactly the state that starts a new device grant. The token to revoke is
 * captured first; the revoke itself only has to reach the relay, which still
 * holds the target, and a failure never keeps the user signed in.
 */
export async function signOutAndForgetServer(): Promise<{ revoked: boolean }> {
  const token = getAccessToken();
  clearServerSelection();
  clearSession();
  const revoked = token ? await revokeDeviceCredential(token) : false;
  return { revoked };
}
