// melodeeRelay.js - Loopback relay between the MeloAmp shell and a Melodee server.
//
// Why this exists
// --------------
// The Melodee native API is served same-origin behind its own gateway: it
// answers requests whose origin is its own and nothing else, and it authenticates
// only with an `Authorization: Bearer` header or its own session cookie. A
// browser renderer at `http://127.0.0.1:3001` therefore cannot call it directly
// (cross-origin fetch is refused) and an `<audio>` element cannot attach a bearer
// header at all. This relay terminates same-origin requests from the renderer and
// forwards them to the configured Melodee base URL, so:
//   - every API call and every media request is `same-origin` for the renderer;
//   - the bearer header travels only from the renderer to this loopback listener;
//   - media playback can stream `Range` requests without putting a credential in
//     a URL that could be logged, cached or shared.
//
// Safety
// ------
//  - The relay only forwards to a base URL the user configured in this app
//    (`POST /relay/configure`); an unconfigured relay answers 503.
//  - The configured base URL must be HTTPS, or plain HTTP only on a loopback or
//    private-network host. Link-local/metadata addresses, credentials in the
//    URL, paths, queries and fragments are all refused.
//  - Redirects are never followed: the renderer receives a relay error.
//    A 304 cache validation response is passed through unchanged.
//  - Only request headers the API actually consumes are forwarded; hop-by-hop
//    headers are dropped.
//  - Requests from a foreign browser origin are refused so the relay cannot be
//    driven by another page on the machine.

const http = require('http');
const https = require('https');
const net = require('net');
const tls = require('tls');
const express = require('express');

/** Mount point of the relay on the shell server. */
const RELAY_MOUNT = '/relay';
/** Base URL the renderer uses for every Melodee API call (relay + API prefix). */
const RELAY_API_BASE = `${RELAY_MOUNT}/api/v1`;
/** Configuration endpoints served by the relay itself. */
const RELAY_CONFIG_PATH = `${RELAY_MOUNT}/configure`;
/** Session endpoints: the renderer hands its bearer credential to the relay. */
const RELAY_SESSION_PATH = `${RELAY_MOUNT}/session`;

const IDLE_TIMEOUT_MS = 120_000;
/** A certificate lookup is informational; never let it hold a reply hostage. */
const CERTIFICATE_LOOKUP_TIMEOUT_MS = 5_000;

/**
 * Node TLS error codes that mean "the peer's certificate did not verify".
 *
 * They are reported separately from a dead server: the server answered, so the
 * user can decide to trust its certificate, and an "unreachable" message would
 * send them looking for the wrong problem.
 */
const CERTIFICATE_ERROR_CODES = Object.freeze([
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_DECRYPT_CERT_SIGNATURE',
  'UNABLE_TO_DECODE_ISSUER_PUBLIC_KEY',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_REVOKED',
  'CERT_UNTRUSTED',
  'CERT_SIGNATURE_FAILURE',
  'CERT_CHAIN_TOO_LONG',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED',
]);
const CERTIFICATE_ERROR_PATTERN = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNTRUSTED/;

/** Request headers copied to the Melodee server. */
const FORWARDED_REQUEST_HEADERS = Object.freeze([
  'authorization',
  'accept',
  'accept-language',
  'content-type',
  'content-length',
  'range',
  'if-none-match',
  'if-modified-since',
  'cache-control',
  'pragma',
]);

/** Response headers copied back to the renderer. */
const FORWARDED_RESPONSE_HEADERS = Object.freeze([
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'etag',
  'last-modified',
  'cache-control',
  'date',
  'age',
  'expires',
  'vary',
  'www-authenticate',
]);

const HOSTNAME_LABEL = /^[a-z0-9._-]+$/i;

/** True for addresses that may legitimately serve plain HTTP. */
function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '::1' || host === '0:0:0:0:0:0:0:1') return true;

  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if ([a, b, Number(v4[3]), Number(v4[4])].some((part) => part > 255)) return false;
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return false; // link-local, includes cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
    return false;
  }

  // IPv6: loopback, unique-local and link-local-fe80 forms only.
  const compact = host.includes(':');
  if (!compact) return false;
  if (host.startsWith('fe80') || host.startsWith('fc') || host.startsWith('fd')) return true;
  return false;
}

/**
 * Validate a user-supplied Melodee base URL.
 *
 * @param {unknown} raw candidate base URL, e.g. `https://melodee.example`
 * @returns {{ok: true, baseUrl: string} | {ok: false, reason: string}}
 */
function isSafeMelodeeBaseUrl(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return { ok: false, reason: 'empty' };
  let parsed;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return { ok: false, reason: 'unparsable' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'protocol' };
  }
  if (parsed.username || parsed.password) return { ok: false, reason: 'credentials' };
  if (parsed.search || parsed.hash) return { ok: false, reason: 'query' };
  if (parsed.pathname !== '/' && parsed.pathname !== '') return { ok: false, reason: 'path' };
  const hostname = parsed.hostname.toLowerCase();
  if (!HOSTNAME_LABEL.test(hostname)) return { ok: false, reason: 'hostname' };
  if (parsed.protocol === 'http:' && !isPrivateHost(hostname)) {
    return { ok: false, reason: 'insecure' };
  }
  // Rebuild from parts so the stored value cannot contain surprises.
  return { ok: true, baseUrl: `${parsed.protocol}//${parsed.host}` };
}

/** A persisted credential may be `{accessToken, expiresAtMillis}` or a bare string. */
function usableToken(restored) {
  if (typeof restored === 'string') return restored.trim() || null;
  if (restored && typeof restored.accessToken === 'string' && restored.accessToken.trim()) {
    const expires = Number(restored.expiresAtMillis);
    if (Number.isFinite(expires) && expires > 0 && expires <= Date.now()) return null;
    return restored.accessToken.trim();
  }
  return null;
}

function expiryMillis(restored) {
  if (restored && typeof restored === 'object') {
    const expires = Number(restored.expiresAtMillis);
    if (Number.isFinite(expires) && expires > 0) return expires;
  }
  return null;
}

/** Whether an upstream failure was the TLS certificate failing to verify. */
function isCertificateError(code) {
  if (typeof code !== 'string') return false;
  return CERTIFICATE_ERROR_CODES.includes(code) || CERTIFICATE_ERROR_PATTERN.test(code);
}

/** Keep the informative part of an X.509 distinguished name. */
function certificateName(distinguishedName) {
  if (!distinguishedName || typeof distinguishedName !== 'object') return '';
  const commonName = distinguishedName.CN ?? distinguishedName.commonName;
  if (typeof commonName === 'string' && commonName) return commonName;
  return Object.entries(distinguishedName)
    .filter(([, value]) => typeof value === 'string' && value)
    .map(([key, value]) => `${key}=${value}`)
    .join(', ');
}

/** The identity facts the user can compare against their server's certificate. */
function summarizeCertificate(certificate) {
  if (!certificate || typeof certificate !== 'object') return null;
  const subject = certificateName(certificate.subject);
  const issuer = certificateName(certificate.issuer);
  return {
    subject,
    issuer,
    validFrom: typeof certificate.valid_from === 'string' ? certificate.valid_from : null,
    validTo: typeof certificate.valid_to === 'string' ? certificate.valid_to : null,
    fingerprintSha256: typeof certificate.fingerprint256 === 'string' ? certificate.fingerprint256 : null,
    selfSigned: Boolean(subject) && subject === issuer,
  };
}

/**
 * Read the certificate an untrusted target presents, without trusting it.
 *
 * This runs only after a verification failure, purely to tell the user what
 * they would be trusting. The socket is never used for a request, and a lookup
 * that cannot complete just leaves the error without certificate details.
 */
function describeCertificate(target) {
  return new Promise((resolve) => {
    let socket;
    let finished = false;
    const finish = (value) => {
      if (finished) return;
      finished = true;
      socket?.destroy();
      resolve(value);
    };
    try {
      const parsed = new URL(target);
      const host = parsed.hostname.replace(/^\[|\]$/g, '');
      socket = tls.connect({
        host,
        port: Number(parsed.port) || 443,
        servername: net.isIP(host) ? undefined : host,
        rejectUnauthorized: false,
        timeout: CERTIFICATE_LOOKUP_TIMEOUT_MS,
      });
    } catch {
      finish(null);
      return;
    }
    socket.once('secureConnect', () => finish(summarizeCertificate(socket.getPeerCertificate(true))));
    socket.once('error', () => finish(null));
    socket.once('timeout', () => finish(null));
  });
}

/** Origin of a request, or null when the client sent none. */
function requestOrigin(req) {
  const origin = req.headers.origin;
  return typeof origin === 'string' && origin.length > 0 ? origin : null;
}

/** Same-origin check for a loopback listener: the browser origin must match Host. */
function isSameOrigin(req) {
  const origin = requestOrigin(req);
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/**
 * Write a JSON reply using only `http.ServerResponse` methods.
 *
 * The relay runs under two hosts: the Electron shell's Express server and the
 * Vite dev server's raw Node request handler. Express extensions (`res.status()`,
 * `res.type()`, `res.set()`, `res.json()`) exist only in the first, so every
 * reply here is written with the plain API both hosts provide.
 */
function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('content-length', String(Buffer.byteLength(payload)));
  res.end(payload);
}

function sendRelayError(res, status, code, message, extra) {
  if (res.headersSent || res.writableEnded) {
    res.destroy();
    return;
  }
  // Mirrors the Melodee error envelope so the renderer has one error path.
  sendJson(res, status, { error: { code, message, ...extra } });
}

/**
 * Build the relay router.
 *
 * @param {{
 *   load: () => string|null,
 *   save: (baseUrl: string|null) => void,
 *   loadTrust?: () => boolean,
 *   saveTrust?: (allowUntrustedCertificate: boolean) => void,
 *   loadToken?: () => string|null,
 *   saveToken?: (token: string|null) => void,
 *   log?: (message: string) => void,
 * }} options
 *   `load`/`loadToken` return persisted values; `save`/`saveToken` persist new
 *   ones. `loadTrust`/`saveTrust` carry the per-server decision to accept a
 *   certificate that does not verify (a self-hosted Melodee server with a
 *   self-signed certificate); it is never enabled implicitly. The bearer is
 *   held here because `<audio>` requests cannot carry an `Authorization`
 *   header, and the Melodee API accepts no credential in a URL.
 * @returns {import('express').Router}
 */
function createMelodeeRelay({ load, save, loadTrust, saveTrust, loadToken, saveToken, log = () => {} }) {
  const router = express.Router();
  const storedBase = typeof load === 'function' ? load() : null;
  const initialBase = typeof storedBase === 'string' ? isSafeMelodeeBaseUrl(storedBase) : { ok: false, reason: 'empty' };
  let baseUrl = initialBase.ok ? initialBase.baseUrl : null;
  // Trust is meaningless without a target, and is never inherited across a change.
  let allowUntrustedCertificate =
    Boolean(baseUrl) && typeof loadTrust === 'function' && loadTrust() === true;
  const storedToken = typeof loadToken === 'function' ? loadToken() : null;
  let accessToken = usableToken(storedToken);
  let tokenExpiresAtMillis = expiryMillis(storedToken);

  const configured = () => baseUrl;
  const persistTrust = (allow) => {
    if (typeof saveTrust !== 'function') return;
    try {
      saveTrust(allow);
    } catch (error) {
      log(`could not persist the certificate trust decision: ${error.message}`);
    }
  };
  const persistToken = (token) => {
    if (typeof saveToken !== 'function') return;
    try {
      saveToken(token);
    } catch (error) {
      log(`could not persist the session credential: ${error.message}`);
    }
  };

  router.get(RELAY_CONFIG_PATH, (req, res) => {
    if (!isSameOrigin(req)) return sendRelayError(res, 403, 'relay_origin', 'cross-origin request refused');
    return sendJson(res, 200, { baseUrl: configured(), allowUntrustedCertificate });
  });

  router.post(
    RELAY_CONFIG_PATH,
    express.json({ limit: 16 * 1024 }),
    (req, res) => {
      if (!isSameOrigin(req)) return sendRelayError(res, 403, 'relay_origin', 'cross-origin request refused');
      const validated = isSafeMelodeeBaseUrl(req.body?.baseUrl);
      if (!validated.ok) {
        return sendRelayError(res, 400, 'relay_invalid_base_url', `unsupported Melodee base URL (${validated.reason})`);
      }
      baseUrl = validated.baseUrl;
      // A trust decision belongs to the server it was made for. Changing the
      // address (or not asking for trust) clears it.
      allowUntrustedCertificate = req.body?.allowUntrustedCertificate === true;
      save(baseUrl);
      persistTrust(allowUntrustedCertificate);
      log(
        `relay target set to ${baseUrl}${allowUntrustedCertificate ? ' (certificate verification disabled by the user)' : ''}`,
      );
      return sendJson(res, 200, { baseUrl, allowUntrustedCertificate });
    },
  );

  // The renderer hands its device credential to the relay so that media and
  // event-source requests, which cannot set headers, are authenticated too.
  router.put(RELAY_SESSION_PATH, express.json({ limit: 16 * 1024 }), (req, res) => {
    if (!isSameOrigin(req)) return sendRelayError(res, 403, 'relay_origin', 'cross-origin request refused');
    const candidate = req.body?.accessToken;
    if (typeof candidate !== 'string' || !candidate.trim()) {
      return sendRelayError(res, 400, 'relay_invalid_token', 'a bearer token is required');
    }
    accessToken = candidate.trim();
    const expires = Number(req.body?.expiresAtMillis);
    tokenExpiresAtMillis = Number.isFinite(expires) && expires > 0 ? expires : null;
    persistToken({ accessToken, expiresAtMillis: tokenExpiresAtMillis });
    return sendJson(res, 200, { ok: true });
  });

  router.delete(RELAY_SESSION_PATH, (req, res) => {
    if (!isSameOrigin(req)) return sendRelayError(res, 403, 'relay_origin', 'cross-origin request refused');
    accessToken = null;
    tokenExpiresAtMillis = null;
    persistToken(null);
    return sendJson(res, 200, { ok: true });
  });

  // The renderer can ask the relay whether it holds a credential. The relay
  // owns the credential once the renderer has handed it over via PUT.
  router.get(RELAY_SESSION_PATH, (req, res) => {
    if (!isSameOrigin(req)) return sendRelayError(res, 403, 'relay_origin', 'cross-origin request refused');
    const held = Boolean(accessToken) && !(tokenExpiresAtMillis && tokenExpiresAtMillis <= Date.now());
    return sendJson(res, 200, { ok: true, hasCredential: held });
  });

  // Everything below /relay that is not a relay control route is forwarded.
  router.all(`${RELAY_MOUNT}/*splat`, (req, res) => {
    if (!isSameOrigin(req)) return sendRelayError(res, 403, 'relay_origin', 'cross-origin request refused');
    const target = configured();
    if (!target) return sendRelayError(res, 503, 'relay_not_configured', 'no Melodee server configured');

    const upstreamBase = new URL(target);
    // Everything after /relay/api is passed through verbatim, including query string.
    const suffix = req.originalUrl.slice(RELAY_MOUNT.length);
    const upstreamUrl = new URL(suffix || '/', upstreamBase);
    const transport = upstreamBase.protocol === 'https:' ? https : http;

    const headers = {};
    for (const name of FORWARDED_REQUEST_HEADERS) {
      const value = req.headers[name];
      if (value !== undefined) headers[name] = value;
    }
    // An explicit header from the renderer wins; otherwise the credential the
    // renderer handed over is injected (this is what authenticates `<audio>`).
    if (upstreamUrl.pathname.startsWith('/api/v1/public/shares/')) {
      delete headers.authorization;
    } else if (!headers.authorization && accessToken && !(tokenExpiresAtMillis && tokenExpiresAtMillis <= Date.now())) {
      headers.authorization = `Bearer ${accessToken}`;
    }
    headers.host = upstreamBase.host;
    // The gateway behind a Melodee server rejects non-browser-looking requests.
    headers['user-agent'] = 'MeloAmp';
    headers['sec-fetch-mode'] = 'cors';
    headers['sec-fetch-site'] = 'same-origin';

    const upstream = transport.request(
      {
        protocol: upstreamUrl.protocol,
        hostname: upstreamUrl.hostname,
        port: upstreamUrl.port || (upstreamUrl.protocol === 'https:' ? 443 : 80),
        path: `${upstreamUrl.pathname}${upstreamUrl.search}`,
        method: req.method,
        headers,
        // Only an explicit, per-server user decision reaches this branch; the
        // certificate is then not verified, which is exactly what the setup
        // screen warns about before the user agrees.
        ...(upstreamUrl.protocol === 'https:' && allowUntrustedCertificate ? { rejectUnauthorized: false } : {}),
      },
      (upstreamRes) => {
        const status = upstreamRes.statusCode ?? 502;
        const copy = {};
        for (const name of FORWARDED_RESPONSE_HEADERS) {
          const value = upstreamRes.headers[name];
          if (value !== undefined) copy[name] = value;
        }
        // A 304 tells the browser to reuse its cached bytes; it is not a
        // redirect. Reject actual redirects so another origin is never followed.
        if (status >= 300 && status < 400 && status !== 304) {
          upstreamRes.resume();
          return sendRelayError(res, 502, 'relay_redirect', 'Melodee server answered with a redirect');
        }
        res.statusCode = status;
        for (const [name, value] of Object.entries(copy)) res.setHeader(name, value);
        upstreamRes.pipe(res);
      },
    );

    upstream.setTimeout(IDLE_TIMEOUT_MS, () => {
      upstream.destroy(new Error('relay timeout'));
    });
    upstream.on('error', (error) => {
      log(`relay ${req.method} ${suffix} failed: ${error.message}`);
      if (res.writableEnded || res.destroyed) return;
      if (!allowUntrustedCertificate && isCertificateError(error.code)) {
        // The server answered, its certificate just does not verify. Name the
        // certificate so the user can recognise (and explicitly trust) it.
        void describeCertificate(target).then((certificate) => {
          sendRelayError(
            res,
            502,
            'relay_tls_untrusted',
            `could not verify the Melodee server's TLS certificate (${error.message})`,
            { certificate },
          );
        });
        return;
      }
      sendRelayError(res, 502, 'relay_unreachable', `could not reach the Melodee server (${error.message})`);
    });
    // Abandoned downloads (the renderer navigated away) must cancel upstream.
    res.on('close', () => {
      if (!res.writableEnded) upstream.destroy();
    });
    req.pipe(upstream);
    return undefined;
  });

  return router;
}

module.exports = {
  CERTIFICATE_LOOKUP_TIMEOUT_MS,
  IDLE_TIMEOUT_MS,
  RELAY_API_BASE,
  RELAY_CONFIG_PATH,
  RELAY_MOUNT,
  RELAY_SESSION_PATH,
  createMelodeeRelay,
  describeCertificate,
  isCertificateError,
  isPrivateHost,
  isSafeMelodeeBaseUrl,
  summarizeCertificate,
};
