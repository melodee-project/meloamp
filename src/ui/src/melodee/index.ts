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
 * Nothing here renders UI; see `components/MelodeeGate.tsx`.
 */

import { syncSessionToRelay } from './http';
import { isAuthenticated, onSessionChanged, resumeSignIn } from './session';
import { getServerBaseUrl, probeServer, syncServerToRelay } from './server';

let started = false;

/** Wire the session and server state into the relay. Idempotent. */
export function initMelodee(): void {
  if (started) return;
  started = true;

  if (getServerBaseUrl()) void syncServerToRelay();
  void syncSessionToRelay();
  resumeSignIn();

  onSessionChanged(() => {
    void syncSessionToRelay();
    // The capabilities document (paging, play policy) is authenticated, so it
    // becomes readable only once a grant exists. Best effort: the app works with
    // the defaults if this fails.
    if (isAuthenticated()) void probeServer();
  });
}
