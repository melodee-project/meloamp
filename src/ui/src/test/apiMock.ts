/**
 * Test transport helpers.
 *
 * Every application screen talks to the loopback relay through `fetch`
 * (`src/melodee/http.ts`); there is no axios compatibility transport left to
 * mock. These helpers install the relay stub under the historical names so a
 * test suite's setup/teardown stays uniform. Use `setupRelayFetchMock`
 * directly when a test needs per-route overrides or request assertions.
 */
import { cleanupRelayFetchMock, setupRelayFetchMock } from './relayFetchMock';

/** Install a signed-in relay that answers the native catalog and session routes. */
export function setupApiMock() {
  return setupRelayFetchMock();
}

/** Remove the relay stub installed by `setupApiMock()`. */
export function cleanupApiMock(): void {
  cleanupRelayFetchMock();
}
