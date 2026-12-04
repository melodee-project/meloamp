/**
 * The gate's certificate decision.
 *
 * A self-hosted server can answer with a certificate nothing trusts. The gate
 * must say so (and why), refuse to treat it as "unreachable", and only continue
 * once the user explicitly trusts that server's certificate.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '../test/testUtils';
import MelodeeGate from './MelodeeGate';
import { MOCK_AUTH_CAPABILITIES, MOCK_CAPABILITIES } from '../test/melodeeFixtures';
import { cleanupRelayFetchMock, relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { clearSession, stopPolling } from '../melodee/session';

const CERTIFICATE = {
  subject: 'melodee.example.test',
  issuer: 'Melodee Development CA',
  validFrom: 'Dec 2 03:33:19 2026 GMT',
  validTo: 'Jan 3 03:33:19 2028 GMT',
  fingerprintSha256: 'AA:BB:CC:DD',
  selfSigned: false,
};

describe('MelodeeGate certificate trust', () => {
  let trusted = false;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    trusted = false;
    setupRelayFetchMock({
      'POST /configure': (init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { baseUrl?: string; allowUntrustedCertificate?: boolean };
        trusted = body.allowUntrustedCertificate === true;
        return relayJson(200, { baseUrl: body.baseUrl, allowUntrustedCertificate: trusted });
      },
      'GET /auth/capabilities': () =>
        trusted
          ? relayJson(200, MOCK_AUTH_CAPABILITIES)
          : relayJson(502, { error: { code: 'relay_tls_untrusted', message: 'untrusted', certificate: CERTIFICATE } }),
      'GET /capabilities': () => relayJson(200, MOCK_CAPABILITIES),
    });
  });

  afterEach(async () => {
    stopPolling();
    clearSession();
    // The session store's own listener hands the (now absent) credential to the
    // relay asynchronously; let it run while the relay stub is still installed.
    await new Promise((resolve) => setTimeout(resolve, 0));
    cleanupRelayFetchMock();
  });

  it('explains an untrusted certificate and continues after the user trusts it', async () => {
    render(
      <MelodeeGate>
        <div>library</div>
      </MelodeeGate>,
    );

    fireEvent.change(await screen.findByLabelText(/server address/i), {
      target: { value: 'https://melodee.example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: /connect/i }));

    expect(await screen.findByText(/certificate is not trusted/i)).toBeInTheDocument();
    expect(screen.getByText(/melodee development ca/i)).toBeInTheDocument();
    expect(screen.getByText('AA:BB:CC:DD')).toBeInTheDocument();
    expect(screen.queryByText(/could not reach/i)).not.toBeInTheDocument();
    expect(screen.queryByText('library')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /trust this certificate/i }));

    // The device flow starts once the relay accepts the certificate.
    expect(await screen.findByText('WQRS-4DP2')).toBeInTheDocument();
  });
});
