// melodeeRelay.test.js - Loopback relay behaviour and target validation.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');

const express = require('express');

const {
  RELAY_API_BASE,
  RELAY_CONFIG_PATH,
  RELAY_SESSION_PATH,
  createMelodeeRelay,
  isCertificateError,
  isPrivateHost,
  isSafeMelodeeBaseUrl,
  summarizeCertificate,
} = require('./melodeeRelay');

// A throwaway self-signed certificate for `localhost`/`127.0.0.1`. It exists so
// the "untrusted certificate" path can be exercised without a network or a CA.
const TEST_CERTIFICATE = fs.readFileSync(path.join(__dirname, 'test/fixtures/self-signed-cert.pem'), 'utf8');
const TEST_PRIVATE_KEY = fs.readFileSync(path.join(__dirname, 'test/fixtures/self-signed-key.pem'), 'utf8');

/** Start a listener and return { origin, requests, close }. */
function startUpstream(onRequest) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const record = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      requests.push(record);
      onRequest(req, res, record);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        origin: `http://127.0.0.1:${server.address().port}`,
        requests,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

/** Start an HTTPS upstream whose certificate nothing trusts; returns { origin, requests, close }. */
function startSecureUpstream(onRequest) {
  const requests = [];
  const server = https.createServer({ cert: TEST_CERTIFICATE, key: TEST_PRIVATE_KEY }, (req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers });
      onRequest(req, res);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        origin: `https://127.0.0.1:${server.address().port}`,
        requests,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections();
            server.close(done);
          }),
      });
    });
  });
}

/** Start a shell-like server with the relay mounted; returns { origin, close }. */
function startShell(relay) {
  const app = express();
  app.use(relay);
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        origin: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

async function call(origin, path, options = {}) {
  const response = await fetch(`${origin}${path}`, options);
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, json: () => JSON.parse(text) };
}

test('base URL validation accepts HTTPS and private HTTP hosts', () => {
  assert.deepEqual(isSafeMelodeeBaseUrl('https://melodee.example'), { ok: true, baseUrl: 'https://melodee.example' });
  assert.deepEqual(isSafeMelodeeBaseUrl('  https://melodee.example:8443/  '), {
    ok: true,
    baseUrl: 'https://melodee.example:8443',
  });
  assert.deepEqual(isSafeMelodeeBaseUrl('http://melodee.localhost:8443'), {
    ok: true,
    baseUrl: 'http://melodee.localhost:8443',
  });
  assert.deepEqual(isSafeMelodeeBaseUrl('http://192.168.1.20:8080'), {
    ok: true,
    baseUrl: 'http://192.168.1.20:8080',
  });
});

test('base URL validation refuses unsafe hosts and payloads', () => {
  assert.deepEqual(isSafeMelodeeBaseUrl(''), { ok: false, reason: 'empty' });
  assert.equal(isSafeMelodeeBaseUrl('not a url').ok, false);
  assert.equal(isSafeMelodeeBaseUrl('ftp://melodee.example').reason, 'protocol');
  assert.equal(isSafeMelodeeBaseUrl('https://user:pass@melodee.example').reason, 'credentials');
  assert.equal(isSafeMelodeeBaseUrl('https://melodee.example/api').reason, 'path');
  assert.equal(isSafeMelodeeBaseUrl('https://melodee.example?x=1').reason, 'query');
  assert.equal(isSafeMelodeeBaseUrl('https://melodee.example#frag').reason, 'query');
  assert.equal(isSafeMelodeeBaseUrl('http://melodee.example').reason, 'insecure');
  ;
  assert.equal(isSafeMelodeeBaseUrl('http://8.8.8.8').reason, 'insecure');
});

test('private host classification covers homes and refuses metadata', () => {
  assert.equal(isPrivateHost('127.0.0.1'), true);
  assert.equal(isPrivateHost('localhost'), true);
  assert.equal(isPrivateHost('melodee.localhost'), true);
  assert.equal(isPrivateHost('nas.local'), true);
  assert.equal(isPrivateHost('10.20.30.40'), true);
  assert.equal(isPrivateHost('172.16.0.1'), true);
  assert.equal(isPrivateHost('172.32.0.1'), false);
  assert.equal(isPrivateHost('169.254.169.254'), false);
  assert.equal(isPrivateHost('1.1.1.1'), false);
  assert.equal(isPrivateHost('999.1.1.1'), false);
  assert.equal(isPrivateHost('fd12::1'), true);
});

test('the relay exposes the API base the renderer uses', () => {
  assert.equal(RELAY_API_BASE, '/relay/api/v1');
  assert.equal(RELAY_CONFIG_PATH, '/relay/configure');
});

test('an unconfigured relay answers with the API error envelope', async () => {
  const relay = createMelodeeRelay({ load: () => null, save: () => {} });
  const shell = await startShell(relay);
  try {
    const response = await call(shell.origin, `${RELAY_API_BASE}/tracks`);
    assert.equal(response.status, 503);
    assert.equal(response.json().error.code, 'relay_not_configured');
  } finally {
    await shell.close();
  }
});

test('configuration persists the validated target and drives forwarding', async () => {
  const upstream = await startUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json', 'x-upstream': 'yes' });
    res.end(JSON.stringify({ ok: true }));
  });
  let stored = null;
  const relay = createMelodeeRelay({ load: () => stored, save: (value) => { stored = value; } });
  const shell = await startShell(relay);
  try {
    const configured = await call(shell.origin, RELAY_CONFIG_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baseUrl: `${upstream.origin}/` }),
    });
    assert.equal(configured.status, 200);
    assert.equal(configured.json().baseUrl, upstream.origin);
    assert.equal(stored, upstream.origin);

    const readBack = await call(shell.origin, RELAY_CONFIG_PATH);
    assert.equal(readBack.json().baseUrl, upstream.origin);

    const tracks = await call(shell.origin, `${RELAY_API_BASE}/tracks?limit=5`, {
      headers: { authorization: 'Bearer device-token', range: 'bytes=0-99' },
    });
    assert.equal(tracks.status, 200);
    // Only allowlisted headers reach the server, and the API path is preserved.
    const [request] = upstream.requests;
    assert.equal(request.url, '/api/v1/tracks?limit=5');
    assert.equal(request.headers.authorization, 'Bearer device-token');
    assert.equal(request.headers.range, 'bytes=0-99');
    assert.equal(request.headers.host, new URL(upstream.origin).host);
    // Upstream-only headers are not reflected back to the renderer.
    assert.equal(tracks.headers.get('x-upstream'), null);

    // A rejected target leaves the previous one in place.
    const rejected = await call(shell.origin, RELAY_CONFIG_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baseUrl: 'http://169.254.169.254' }),
    });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.json().error.code, 'relay_invalid_base_url');
    const stillGood = await call(shell.origin, RELAY_CONFIG_PATH);
    assert.equal(stillGood.json().baseUrl, upstream.origin);
  } finally {
    await shell.close();
    await upstream.close();
  }
});

test('the relay streams ranges, forwards JSON bodies and reports unreachable servers', async () => {
  const upstream = await startUpstream((req, res, record) => {
    if (record.url.includes('/stream')) {
      const payload = Buffer.alloc(1000, 7);
      const range = /bytes=(\d+)-(\d+)/.exec(record.headers.range ?? '');
      const start = range ? Number(range[1]) : 0;
      const end = range ? Number(range[2]) : payload.length - 1;
      const slice = payload.subarray(start, end + 1);
      res.writeHead(206, {
        'content-type': 'audio/flac',
        'content-range': `bytes ${start}-${end}/${payload.length}`,
        'content-length': String(slice.length),
        'accept-ranges': 'bytes',
      });
      res.end(slice);
      return;
    }
    res.writeHead(201, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ received: JSON.parse(record.body || 'null') }));
  });
  const relay = createMelodeeRelay({ load: () => upstream.origin, save: () => {} });
  const shell = await startShell(relay);
  try {
    const stream = await fetch(`${shell.origin}${RELAY_API_BASE}/tracks/abc/stream`, {
      headers: { range: 'bytes=10-19' },
    });
    assert.equal(stream.status, 206);
    assert.equal(stream.headers.get('content-range'), 'bytes 10-19/1000');
    assert.equal(stream.headers.get('content-type'), 'audio/flac');
    assert.equal((await stream.arrayBuffer()).byteLength, 10);

    const post = await call(shell.origin, `${RELAY_API_BASE}/plays`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer t' },
      body: JSON.stringify({ eventId: 'e1', trackId: 't1', playedMs: 1000, completion: 'completed' }),
    });
    assert.equal(post.status, 201);
    assert.deepEqual(post.json().received, { eventId: 'e1', trackId: 't1', playedMs: 1000, completion: 'completed' });
  } finally {
    await shell.close();
    await upstream.close();
  }

  // With the upstream gone, the renderer gets a relay error, not a crash.
  const unreachable = createMelodeeRelay({ load: () => upstream.origin, save: () => {} });
  const shellTwo = await startShell(unreachable);
  try {
    const response = await call(shellTwo.origin, `${RELAY_API_BASE}/tracks`);
    assert.equal(response.status, 502);
    assert.equal(response.json().error.code, 'relay_unreachable');
  } finally {
    await shellTwo.close();
  }
});

test('cached artwork revalidation preserves 304, validators and cache policy', async () => {
  const artwork = Buffer.from('cached artwork');
  const etag = '"sha256:artwork"';
  const lastModified = 'Sat, 05 Dec 2026 12:00:00 GMT';
  const date = new Date().toUTCString();
  const expires = new Date(Date.now() + 300_000).toUTCString();
  const upstream = await startUpstream((req, res) => {
    const unchanged = req.headers['if-none-match'] === etag;
    res.writeHead(unchanged ? 304 : 200, {
      etag,
      'last-modified': lastModified,
      'cache-control': 'public, max-age=300',
      date,
      age: '60',
      expires,
      vary: 'Accept',
      ...(!unchanged ? { 'content-type': 'image/jpeg', 'content-length': artwork.length } : {}),
    });
    res.end(unchanged ? undefined : artwork);
  });
  const relay = createMelodeeRelay({ load: () => upstream.origin, save: () => {} });
  const shell = await startShell(relay);
  try {
    for (const owner of ['release', 'artist', 'track', 'playlist']) {
      const path = `${RELAY_API_BASE}/artworks/${owner}/owner-id`;
      const initial = await call(shell.origin, path);
      assert.equal(initial.status, 200);
      assert.equal(initial.text, artwork.toString());
      assert.equal(initial.headers.get('content-type'), 'image/jpeg');

      const revalidated = await call(shell.origin, path, {
        headers: {
          'if-none-match': etag,
          'if-modified-since': lastModified,
          'cache-control': 'no-cache',
          pragma: 'no-cache',
        },
      });
      assert.equal(revalidated.status, 304, `${owner} cache hit must not become a gateway error`);
      assert.equal(revalidated.text, '');
      assert.equal(revalidated.headers.get('etag'), etag);
      assert.equal(revalidated.headers.get('last-modified'), lastModified);
      assert.equal(revalidated.headers.get('cache-control'), 'public, max-age=300');
      assert.equal(revalidated.headers.get('date'), date);
      assert.equal(revalidated.headers.get('age'), '60');
      assert.equal(revalidated.headers.get('expires'), expires);
      assert.equal(revalidated.headers.get('vary'), 'Accept');
      const request = upstream.requests.at(-1);
      assert.equal(request.headers['if-none-match'], etag);
      assert.equal(request.headers['if-modified-since'], lastModified);
      assert.equal(request.headers['cache-control'], 'no-cache');
      assert.equal(request.headers.pragma, 'no-cache');
    }
  } finally {
    await shell.close();
    await upstream.close();
  }
});

test('redirects from the server are never followed', async () => {
  const upstream = await startUpstream((req, res) => {
    res.writeHead(302, { location: 'https://elsewhere.example/api/v1/tracks' });
    res.end();
  });
  const relay = createMelodeeRelay({ load: () => upstream.origin, save: () => {} });
  const shell = await startShell(relay);
  try {
    const response = await call(shell.origin, `${RELAY_API_BASE}/tracks`);
    assert.equal(response.status, 502);
    assert.equal(response.json().error.code, 'relay_redirect');
  } finally {
    await shell.close();
    await upstream.close();
  }
});

test('the credential handed to the relay authenticates header-less media requests', async () => {
  const upstream = await startUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'audio/flac' });
    res.end('audio');
  });
  const saved = [];
  const relay = createMelodeeRelay({
    load: () => upstream.origin,
    save: () => {},
    loadToken: () => null,
    saveToken: (token) => saved.push(token),
  });
  const shell = await startShell(relay);
  try {
    const handoff = await call(shell.origin, RELAY_SESSION_PATH, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'device-token' }),
    });
    assert.equal(handoff.status, 200);
    assert.deepEqual(saved, [{ accessToken: 'device-token', expiresAtMillis: null }]);

    // An <audio> element sends no Authorization header; the relay injects it.
    const media = await fetch(`${shell.origin}${RELAY_API_BASE}/tracks/t1/stream`);
    assert.equal(media.status, 200);
    assert.equal(upstream.requests[0].headers.authorization, 'Bearer device-token');

    // An explicit header from the renderer still wins.
    await call(shell.origin, `${RELAY_API_BASE}/tracks`, { headers: { authorization: 'Bearer explicit' } });
    assert.equal(upstream.requests[1].headers.authorization, 'Bearer explicit');

    const cleared = await call(shell.origin, RELAY_SESSION_PATH, { method: 'DELETE' });
    assert.equal(cleared.status, 200);
    assert.equal(saved[1], null);
    await fetch(`${shell.origin}${RELAY_API_BASE}/tracks/t1/stream`);
    assert.equal(upstream.requests[2].headers.authorization, undefined);

    const rejected = await call(shell.origin, RELAY_SESSION_PATH, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.json().error.code, 'relay_invalid_token');

    const originRejected = await fetch(shell.origin + RELAY_SESSION_PATH, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify({ accessToken: 'stolen' }),
    });
    assert.equal(originRejected.status, 403);
  } finally {
    await shell.close();
    await upstream.close();
  }
});

test('GET /relay/session reports whether the relay holds a credential', async () => {
  const relay = createMelodeeRelay({ load: () => 'https://melodee.example', save: () => {} });
  const shell = await startShell(relay);
  try {
    const before = await call(shell.origin, RELAY_SESSION_PATH);
    assert.equal(before.status, 200);
    assert.deepEqual(before.json(), { ok: true, hasCredential: false });

    const handoff = await call(shell.origin, RELAY_SESSION_PATH, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'device-token' }),
    });
    assert.equal(handoff.status, 200);

    const after = await call(shell.origin, RELAY_SESSION_PATH);
    assert.equal(after.status, 200);
    assert.deepEqual(after.json(), { ok: true, hasCredential: true });

    const cleared = await call(shell.origin, RELAY_SESSION_PATH, { method: 'DELETE' });
    assert.equal(cleared.status, 200);
    const afterClear = await call(shell.origin, RELAY_SESSION_PATH);
    assert.equal(afterClear.status, 200);
    assert.deepEqual(afterClear.json(), { ok: true, hasCredential: false });
  } finally {
    await shell.close();
  }
});

test('public share metadata and media never receive the private account credential', async () => {
  const upstream = await startUpstream((req, res) => { res.writeHead(200); res.end('{}'); });
  const shell = await startShell(createMelodeeRelay({ load: () => upstream.origin, save: () => {}, loadToken: () => 'private-token' }));
  try {
    await call(shell.origin, `${RELAY_API_BASE}/public/shares/public-token`, { headers: { authorization: 'Bearer explicit-private-token' } });
    await call(shell.origin, `${RELAY_API_BASE}/public/shares/public-token/tracks/t1/stream`);
    assert.equal(upstream.requests.length, 2);
    assert.equal(upstream.requests[0].headers.authorization, undefined);
    assert.equal(upstream.requests[1].headers.authorization, undefined);
  } finally { await shell.close(); await upstream.close(); }
});

test('a persisted token is restored into new relays', async () => {
  const upstream = await startUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
  });
  const relay = createMelodeeRelay({
    load: () => upstream.origin,
    save: () => {},
    loadToken: () => ({ accessToken: 'persisted-token', expiresAtMillis: Date.now() + 60_000 }),
    saveToken: () => {},
  });
  const shell = await startShell(relay);
  try {
    await fetch(`${shell.origin}${RELAY_API_BASE}/tracks`);
    assert.equal(upstream.requests[0].headers.authorization, 'Bearer persisted-token');
  } finally {
    await shell.close();
    await upstream.close();
  }
});

test('an expired persisted credential is not injected', async () => {
  const upstream = await startUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
  });
  const relay = createMelodeeRelay({
    load: () => upstream.origin,
    save: () => {},
    loadToken: () => ({ accessToken: 'stale-token', expiresAtMillis: Date.now() - 1000 }),
    saveToken: () => {},
  });
  const shell = await startShell(relay);
  try {
    await fetch(`${shell.origin}${RELAY_API_BASE}/tracks`);
    assert.equal(upstream.requests[0].headers.authorization, undefined);
  } finally {
    await shell.close();
    await upstream.close();
  }
});

test('a foreign browser origin cannot drive the relay', async () => {
  const relay = createMelodeeRelay({ load: () => 'https://melodee.example', save: () => {} });
  const shell = await startShell(relay);
  try {
    const apiCall = await fetch(`${shell.origin}${RELAY_API_BASE}/tracks`, {
      headers: { origin: 'https://evil.example' },
      redirect: 'manual',
    });
    assert.equal(apiCall.status, 403);
    const configCall = await fetch(shell.origin + RELAY_CONFIG_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify({ baseUrl: 'https://evil.example' }),
    });
    assert.equal(configCall.status, 403);
  } finally {
    await shell.close();
  }
});

test('certificate summaries name the issuer and flag self-signed certificates', () => {
  assert.deepEqual(
    summarizeCertificate({
      subject: { CN: 'melodee.localhost' },
      issuer: { CN: 'Melodee Development CA' },
      valid_from: 'Dec 2 2026',
      valid_to: 'Jan 3 2028',
      fingerprint256: 'AA:BB',
    }),
    {
      subject: 'melodee.localhost',
      issuer: 'Melodee Development CA',
      validFrom: 'Dec 2 2026',
      validTo: 'Jan 3 2028',
      fingerprintSha256: 'AA:BB',
      selfSigned: false,
    },
  );
  assert.equal(summarizeCertificate({ subject: { CN: 'same' }, issuer: { CN: 'same' } }).selfSigned, true);
  assert.equal(summarizeCertificate(null), null);
});

test('TLS certificate failures are recognised, transport failures are not', () => {
  assert.equal(isCertificateError('SELF_SIGNED_CERT_IN_CHAIN'), true);
  assert.equal(isCertificateError('DEPTH_ZERO_SELF_SIGNED_CERT'), true);
  assert.equal(isCertificateError('ERR_TLS_CERT_ALTNAME_INVALID'), true);
  assert.equal(isCertificateError('ECONNREFUSED'), false);
  assert.equal(isCertificateError('ECONNRESET'), false);
  assert.equal(isCertificateError(undefined), false);
});

test('an untrusted certificate is reported with its details and accepted only on request', async () => {
  const upstream = await startSecureUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ path: req.url }));
  });
  const saved = [];
  const relay = createMelodeeRelay({
    load: () => upstream.origin,
    save: (baseUrl) => saved.push(['baseUrl', baseUrl]),
    saveTrust: (allow) => saved.push(['trust', allow]),
  });
  const shell = await startShell(relay);
  try {
    const refused = await call(shell.origin, `${RELAY_API_BASE}/capabilities`);
    assert.equal(refused.status, 502);
    const error = refused.json().error;
    assert.equal(error.code, 'relay_tls_untrusted');
    assert.equal(error.certificate.subject, 'localhost');
    assert.equal(error.certificate.issuer, 'localhost');
    assert.equal(error.certificate.selfSigned, true);
    assert.match(error.certificate.fingerprintSha256, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    assert.equal(upstream.requests.length, 0, 'the request must not reach the server');

    const configured = await call(shell.origin, RELAY_CONFIG_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baseUrl: upstream.origin, allowUntrustedCertificate: true }),
    });
    assert.equal(configured.status, 200);
    assert.equal(configured.json().allowUntrustedCertificate, true);
    assert.deepEqual(saved, [
      ['baseUrl', upstream.origin],
      ['trust', true],
    ]);

    const accepted = await call(shell.origin, `${RELAY_API_BASE}/capabilities`);
    assert.equal(accepted.status, 200);
    assert.deepEqual(accepted.json(), { path: '/api/v1/capabilities' });
    assert.equal(upstream.requests[0].url, '/api/v1/capabilities');
  } finally {
    await shell.close();
    await upstream.close();
  }
});

test('a restored trust decision keeps working and a changed server drops it', async () => {
  const upstream = await startSecureUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
  });
  const relay = createMelodeeRelay({
    load: () => upstream.origin,
    save: () => {},
    loadTrust: () => true,
    saveTrust: () => {},
  });
  const shell = await startShell(relay);
  try {
    const restored = await call(shell.origin, `${RELAY_API_BASE}/tracks`);
    assert.equal(restored.status, 200);
    assert.equal((await call(shell.origin, RELAY_CONFIG_PATH)).json().allowUntrustedCertificate, true);

    const changed = await call(shell.origin, RELAY_CONFIG_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baseUrl: 'https://other.example' }),
    });
    assert.equal(changed.json().allowUntrustedCertificate, false);
    assert.equal((await call(shell.origin, RELAY_CONFIG_PATH)).json().allowUntrustedCertificate, false);
  } finally {
    await shell.close();
    await upstream.close();
  }
});
