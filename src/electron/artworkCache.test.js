// Run separately with `yarn test:cache`: unlike the pure Node tests, this
// launches the installed Electron runtime and needs its system libraries.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { createMelodeeRelay } = require('./melodeeRelay');

async function listen(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function readFromElectron(origin, profile) {
  const env = { ...process.env, MELOAMP_CACHE_TEST_ORIGIN: origin, MELOAMP_CACHE_TEST_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const args = process.platform === 'linux' ? ['--ozone-platform=headless', '--disable-gpu'] : [];
  args.push(path.join(__dirname, 'test/artworkCacheRenderer.cjs'));
  const child = spawn(require('electron'), args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const deadline = setTimeout(() => child.kill('SIGKILL'), 25_000);
  try {
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`Electron cache client exited ${code}: ${stderr}`));
      });
    });
    const result = stdout.split('\n').find((line) => line.startsWith('MELOAMP_CACHE_RESULT '));
    assert.ok(result, `Electron did not report a cache result: ${stdout}`);
    return JSON.parse(result.slice('MELOAMP_CACHE_RESULT '.length));
  } finally {
    clearTimeout(deadline);
  }
}

test('Electron persists fresh artwork and revalidates stale artwork through the relay', { timeout: 90_000 }, async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'meloamp-artwork-cache-'));
  const requests = [];
  let version = 1;
  const upstream = await listen((req, res) => {
    const kind = req.url.split('/')[4];
    const etag = `"artwork-${version}"`;
    const unchanged = kind !== 'playlist' && req.headers['if-none-match'] === etag;
    requests.push({ kind, status: unchanged ? 304 : 200, validator: req.headers['if-none-match'] });
    res.writeHead(unchanged ? 304 : 200, {
      etag,
      'cache-control': kind === 'release' ? 'public, max-age=300'
        : kind === 'playlist' ? 'private, no-store' : 'public, max-age=0, must-revalidate',
      ...(!unchanged ? { 'content-type': 'image/svg+xml' } : {}),
    });
    res.end(unchanged ? undefined
      : `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><title>Artwork ${version}</title></svg>`);
  });
  const shellApp = express();
  shellApp.use(createMelodeeRelay({ load: () => upstream.origin, save: () => {} }));
  shellApp.get('/', (req, res) => res.type('html').send('<!doctype html><title>Artwork cache test</title>'));
  const shell = await listen(shellApp);
  try {
    const cold = await readFromElectron(shell.origin, profile);
    const restarted = await readFromElectron(shell.origin, profile);
    version = 2;
    const updated = await readFromElectron(shell.origin, profile);

    for (const run of [cold, restarted, updated]) {
      assert.equal(run.imageWidth, 1, 'the cached artwork must still decode as an image');
      for (const read of Object.values(run.reads)) {
        assert.equal(read.status, 200, 'Chromium must combine 304 with its cached response body');
        assert.match(read.body, /<svg/);
      }
    }
    assert.equal(restarted.reads.artist.body, cold.reads.artist.body);
    assert.equal(restarted.reads.track.body, cold.reads.track.body);
    assert.equal(updated.reads.artist.etag, '"artwork-2"');
    assert.match(updated.reads.artist.body, /Artwork 2/);
    assert.match(updated.reads.track.body, /Artwork 2/);
    assert.equal(updated.reads.release.etag, '"artwork-1"', 'fresh cached artwork honors its max-age');

    const forKind = (kind) => requests.filter((request) => request.kind === kind);
    assert.equal(forKind('release').length, 1, 'fresh artwork makes no request, even after two app restarts');
    for (const kind of ['artist', 'track']) {
      assert.deepEqual(forKind(kind).map((request) => request.status), [200, 304, 200]);
      assert.equal(forKind(kind)[1].validator, '"artwork-1"');
      assert.equal(forKind(kind)[2].validator, '"artwork-1"');
    }
    assert.deepEqual(forKind('playlist').map((request) => request.status), [200, 200, 200]);
    assert.ok(forKind('playlist').every((request) => request.validator === undefined), 'no-store must be respected');
  } finally {
    await shell.close();
    await upstream.close();
    await fs.rm(profile, { recursive: true, force: true });
  }
});
