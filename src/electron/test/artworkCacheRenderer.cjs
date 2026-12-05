// A real Chromium cache client. The parent supplies an isolated profile and
// local fixture server; this never opens the user's MeloAmp profile or server.
const { app, BrowserWindow } = require('electron');

const origin = process.env.MELOAMP_CACHE_TEST_ORIGIN;
const profile = process.env.MELOAMP_CACHE_TEST_PROFILE;
app.setPath('userData', profile);
app.setPath('sessionData', profile);
const deadline = setTimeout(() => app.exit(2), 20_000);

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  await window.loadURL(origin);
  const result = await window.webContents.executeJavaScript(`(async () => {
    const reads = {};
    for (const kind of ['release', 'artist', 'track', 'playlist']) {
      const response = await fetch('/relay/api/v1/artworks/' + kind + '/cache-test');
      reads[kind] = {
        status: response.status,
        etag: response.headers.get('etag'),
        body: await response.text(),
      };
    }
    // Loading the fresh artwork as an <img> must also reuse the cached bytes.
    const image = new Image();
    image.src = '/relay/api/v1/artworks/release/cache-test';
    await image.decode();
    return { reads, imageWidth: image.naturalWidth };
  })()`);
  process.stdout.write('MELOAMP_CACHE_RESULT ' + JSON.stringify(result) + '\n');
  clearTimeout(deadline);
  window.destroy();
  // Graceful shutdown lets Chromium persist its HTTP cache for the next run.
  app.quit();
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
