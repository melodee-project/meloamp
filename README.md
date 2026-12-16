<p align="center">
  <img src="docs/assets/readme/logo.png" alt="MeloAmp" width="160">
</p>

<h1 align="center">MeloAmp</h1>

<p align="center">
  <strong>A desktop client for your self-hosted Melodee music library.</strong><br>
  Browse Releases and Artists, play Tracks, build playlists, and keep your listening history in a fast, native-feeling Electron app.
</p>

<p align="center">
  <a href="https://github.com/melodee-project/meloamp/releases"><img src="https://img.shields.io/github/v/release/melodee-project/meloamp?style=flat-square&label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/melodee-project/meloamp?style=flat-square" alt="MIT License"></a>
  <a href="#requirements"><img src="https://img.shields.io/badge/node-%3E%3D22.12-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22.12 or newer"></a>
  <a href="#requirements"><img src="https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-4c566a?style=flat-square" alt="Linux, Windows, and macOS"></a>
  <a href="src/ui/package.json"><img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19"></a>
  <a href="src/electron/package.json"><img src="https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 45"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#requirements">Requirements</a> ·
  <a href="#install">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#development">Development</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#limitations">Limitations</a>
</p>

<p align="center">
  <img src="docs/assets/readme/demo.gif" alt="MeloAmp Dashboard, Releases, Release detail, and My Library screens" width="100%">
</p>

<p align="center"><sub>Dashboard → Releases → Release detail → My Library, captured from the real UI against a local synthetic Melodee catalog.</sub></p>

## What is MeloAmp?

MeloAmp is a desktop client for [Melodee](https://melodee.org), a self-hosted music server. It talks to Melodee's native `/api/v1` contract through a loopback relay, so the renderer never makes cross-origin requests and never puts a credential in a stream URL.

It is a client, not a server: you need a running Melodee instance with your music already ingested. There is no offline mode, local-file playback, or bundled catalog.

MeloAmp is built with **React 19**, **MUI 9**, **TypeScript**, **Vite 8**, **Zustand**, and **Electron 45**. Linux, Windows, and macOS packages are produced with Electron Builder; the Linux AppImage/tar.gz path is also available as a local script.

## Features

**Browse and discover**
- Dashboard with instance-wide catalog totals, pinned Artists and Releases, recent Artists/Releases, and your playlists.
- Release, Artist, Track, and Genre browsers with cursor-paged lists.
- Release pages with track positions and per-Track durations.
- Search, advanced MQL search, curated charts, recommendations, and history.
- Artist, Release, and Track detail pages with listener controls for favorite, rating, dislike, and pin.

**Library and playback**
- Persistent queue with add-next, add-last, reorder, remove, shuffle, and repeat.
- Full-screen player with seek, volume, queue, media-session metadata, and an optional 6-band equalizer.
- My Library with **Play Statistics** (plays, hours, unique Artists/Releases) and **My Statistics** (liked, disliked, pinned, and rated counts, most-played Artists/Releases, and playlist totals).
- Static, dynamic, and smart playlists; M3U import/export; add-to-playlist from cards.
- Qualified play reporting to the server, with the account's listening history shown in History.
- Public share links with expiry, revocation, and scoped recipient playback.

**Desktop integration**
- System tray, media keys, and MPRIS on Linux when a D-Bus session bus is available.
- Auto-updater in packaged builds.
- Persistent artwork caching that honors the server's cache headers.
- Explicit per-server trust for self-signed certificates, with subject/issuer/fingerprint shown before trust.
- 18 locally stored themes, light/dark mode, high contrast, font scaling, and 9 UI locales.

## Requirements

- A **Melodee server** that publishes the native `/api/v1` contract and supports the OAuth 2.0 device authorization grant. The server must be reachable from the machine running MeloAmp.
- **Node.js 22.12+** and **Yarn 4.14.1** when building from source. The repository pins Yarn via `packageManager`; do not use npm in `src/ui` or `src/electron`.
- **rsync** for `scripts/build-linux.sh` (Linux/macOS).
- Optional: a D-Bus session bus for MPRIS, FUSE for running an AppImage, and Electron's system libraries for `yarn test:cache`.

The client is not offline-first and does not scan local folders. It displays what the Melodee server exposes.

## Install

### Packages and releases

Check the [GitHub Releases page](https://github.com/melodee-project/meloamp/releases/latest) for attached Linux, Windows, or macOS artifacts. If a release does not include a package for your platform, use the source build below.

The release workflow is configured to produce:

| Platform | Architecture | Formats |
| --- | --- | --- |
| Linux | x64 | AppImage, `tar.gz` |
| Windows | x64 | NSIS installer, portable, `zip` |
| macOS | x64 and arm64 | DMG, `zip` |

The workflow builds each platform on its native runner; a `v*` tag that matches the root `VERSION` publishes the artifacts to a GitHub Release. The latest release may lag `main`. The documented local packaging path is Linux.

### Versioning

Releases use [Calendar Versioning](https://calver.org/) as `YYYY.M.PATCH` (an unpadded month, with the patch sequence resetting to zero each month), the same application track as the other Melodee applications. Release candidates append `-rc.N` and are published as prereleases. Tags are `v<version>` (for example `v2026.12.0`).

The root [`VERSION`](VERSION) file is authoritative. `src/ui/package.json` and `src/electron/package.json` must match it, and `CHANGELOG.md` records each release. From the repository root:

```sh
python3 scripts/versioning.py --check   # verify VERSION, manifests and CHANGELOG
python3 scripts/versioning.py --next    # print the next CalVer
```

See [AGENTS.md](AGENTS.md#versioning-and-releases) for the release procedure and the artifact checklist.

### Build from source

```sh
git clone https://github.com/melodee-project/meloamp.git
cd meloamp
corepack enable
corepack prepare yarn@4.14.1 --activate

# Two independent packages, two lockfiles.
(cd src/ui && yarn install)
(cd src/electron && yarn install)
```

Then build the UI and start the Electron shell as shown in [Run the Electron shell](#run-the-electron-shell), or produce a Linux package with [`scripts/build-linux.sh`](scripts/build-linux.sh). See [Build and package](#build-and-package) for the full packaging commands.

## Quick start

1. Start the app (or the UI dev server, below).
2. Enter your Melodee server address, for example `https://music.example.net`. The app normalizes it to the server's `/api/v1` base.
3. Approve the short device code on the server's own sign-in page.
4. If the server presents a self-signed certificate, compare the subject, issuer, and SHA-256 fingerprint shown by MeloAmp with the server's certificate. Trust it only if they match.
5. Browse to a Release and press play.

MeloAmp never asks for a password. The credential is obtained through the device flow and handed to the loopback relay; it is not placed in media URLs.

### Fast UI loop

```sh
cd src/ui
yarn install
yarn start
```

Open [http://localhost:3000](http://localhost:3000). The app opens the Melodee server screen on first run; no API base URL environment variable is required.

The dev server mounts the loopback relay from `src/electron/melodeeRelay.js`, so install the Electron dependencies too (`cd src/electron && yarn install`) if you want the relay mounted in the dev loop.

### Run the Electron shell

The Electron shell serves a prebuilt UI from `src/electron/build` on `http://localhost:3001` (with `3000` and `8080` as fallbacks when occupied). Build the UI, sync it, then start Electron:

```sh
# Linux/macOS: build UI, sync, install Electron deps, skip packaging
SKIP_PACKAGE=1 ./scripts/build-linux.sh
cd src/electron
yarn start
```

On Linux/macOS, or if you prefer explicit commands:

```sh
cd src/ui
yarn install
yarn build
rsync -a --delete build/ ../electron/build/

cd ../electron
yarn install
yarn start
```

On Windows, use Git Bash/WSL for `rsync`, or copy `src/ui/build` to `src/electron/build` with Explorer before starting Electron.

## Development

### Repository layout

```text
src/
  ui/       React 19 + MUI 9 + Zustand frontend (Vite; tests with Vitest)
  electron/ Electron main process, preload, relay, and Electron Builder config
scripts/    build scripts, versioning.py, and the quality gates
contracts/  vendored Melodee OpenAPI artifact
design/     engineering notes, requirements, and roadmap
VERSION     CalVer release version (authoritative)
AGENTS.md   contributor conventions and architecture rules
```

There is no shared workspace root. Install and lock each package independently.

### Common commands

From `src/ui`:

```sh
yarn start            # Vite dev server on :3000
yarn build            # production build in src/ui/build
yarn test             # Vitest watch mode
yarn test run         # single test run
yarn test:coverage    # single run + coverage thresholds
yarn typecheck        # tsc --noEmit
yarn lint             # ESLint, zero warnings
```

From `src/electron`:

```sh
yarn test             # node --test helpers, relay, and strings
yarn test:cache       # Electron runtime artwork-cache test (needs system libs)
yarn lint             # node --check for the main-process files
```

From the repository root:

```sh
python3 scripts/do-prechecks.py          # whitespace, repo, i18n, Electron, typecheck, lint, tests, build
python3 scripts/do-prechecks.py --fast   # skip tests and production build
python3 scripts/do-prechecks.py --audit  # include dependency audits (network)
python3 scripts/check.py --list          # list individual gates
```

Coverage thresholds are a ratchet in [src/ui/vite.config.ts](src/ui/vite.config.ts); raise them when adding tests, never lower them. The i18n gate requires every referenced key in `src/ui/src/locales/en.json`; other locales fall back to English and must not contain orphan keys.

### Build and package

Linux packaging is driven by [scripts/build-linux.sh](scripts/build-linux.sh):

```sh
./scripts/build-linux.sh                 # AppImage + tar.gz -> src/electron/dist/
CLEAN=1 ./scripts/build-linux.sh        # clean dist/build first
SKIP_PACKAGE=1 ./scripts/build-linux.sh # build + sync Electron assets, no packaging
```

Cross-platform Electron Builder commands, from `src/electron` (run each on its target OS):

```sh
yarn electron-builder --linux AppImage tar.gz --x64 --publish never
yarn electron-builder --win nsis portable zip --x64 --publish never
yarn electron-builder --mac dmg zip --x64 --arm64 --publish never
```

Pass the architecture flags explicitly: when targets are named on the command line, Electron Builder builds only the host architecture unless `--x64`/`--arm64` is given, even if `build.*.target.arch` lists more than one. CI builds Linux and Windows x64, and macOS x64 and arm64.

Code signing and notarization use the standard Electron Builder environment variables (`CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`). Without those secrets, both local and CI packages are unsigned and the operating system may warn on first launch.

### CI

The GitHub Actions workflow is [.github/workflows/build.yml](.github/workflows/build.yml). It runs static gates and the dependency audit, UI tests with coverage, a Vite build, and Linux/Windows/macOS package jobs. The macOS job builds both x64 and arm64. A `v*` tag must match the root `VERSION` and have a matching CHANGELOG section; the static job enforces both before the release job publishes every artifact. Prerelease tags ending in `-rc.N` are published as prereleases. See the [Actions tab](https://github.com/melodee-project/meloamp/actions/workflows/build.yml) for the current run status.

### Dependency and test notes

- Install with `yarn install --immutable` when you want CI-style lockfile enforcement.
- The UI uses Vitest + React Testing Library with helpers in `src/ui/src/test/`. Call `setupApiMock()`/`cleanupApiMock()` around mocked API tests and let in-flight requests settle.
- The Electron relay and pure helpers are tested with Node's test runner; `yarn test:cache` covers artwork caching against an isolated fixture server.
- Security-sensitive dependency pins live in each package's `resolutions`. The committed Yarn patches in each package's `.yarn/patches` directory adapt `node-gyp` and `@electron/asar` to the patched `tar`/`glob` releases; keep them when refreshing dependencies.

## Architecture

MeloAmp keeps all network traffic same-origin:

```mermaid
flowchart LR
  Renderer["React renderer<br/>(src/ui)"] -->|"/relay/api/v1/*"| Relay["Loopback relay<br/>(src/electron/melodeeRelay.js<br/>or Vite dev plugin)"]
  Relay -->|"HTTPS + bearer"| Melodee["Melodee server<br/>/api/v1"]
  Melodee -->|"audio + metadata"| Relay
  Relay -->|"same-origin response"| Renderer
```

- **Renderer:** the entire UI in `src/ui`; it never contacts Melodee directly.
- **Relay:** runs in the Electron main process and in `vite dev`; forwards only to the configured server, injects the stored bearer for header-less media requests, and refuses cross-origin or unsafe targets.
- **Build flow:** `src/ui` builds to `src/ui/build`; the Linux script syncs it to `src/electron/build`; the Express shell serves it from `localhost:<port>`.
- **Sign-in:** OAuth 2.0 Device Authorization Grant. The device code is polled, the resulting bearer is stored locally and handed to the relay, and sign-out revokes it.
- **Artwork:** relayed through the same origin, cached by Chromium using the server's `ETag`/`Last-Modified`/`Cache-Control` headers.

More detail: [src/ui/src/melodee/README.md](src/ui/src/melodee/README.md).

## Configuration and data

- **Server:** entered in the app and stored as `melodee.serverUrl` in local storage. Changing it clears the per-server certificate trust decision.
- **Credential:** `melodee.deviceToken` and `melodee.tokenExpiresAtMillis`; the relay also keeps the bearer for media requests. The token never appears in a URL.
- **Settings:** theme, language, playback preferences, equalizer gains, and the dashboard catalog-stats visibility switch use the single merge-based writer in `src/ui/src/settings.ts`.
- **Themes and equalizer presets:** stored locally in the app.
- **Packaged-app diagnostics:** set `MELOAMP_DEBUG_CONSOLE=1` to enable DevTools in a packaged build.
- **Optional device client id:** `VITE_MELODEE_CLIENT_ID` overrides the default `meloamp` client id at build time.

## Screenshots

### Release detail

![MeloAmp Release detail with Track list, durations, and favorite, rating, dislike, and pin controls](docs/assets/readme/release-detail.png)

### My Library

![MeloAmp My Library with Play Statistics and My Statistics cards](docs/assets/readme/my-library.png)

The captures above use a local synthetic catalog with fictional Artists and Releases; no personal data or production server is shown.

## Limitations

MeloAmp deliberately exposes only what the Melodee native API supports:

- **No offline mode or local-file playback.** A reachable Melodee server is required.
- **No music-request workflow, external artist lookup, remote playback-backend API, server-hosted theme packs, or equalizer-preset API.** Those screens explain the limitation or use local functionality.
- **My Library's Artist/Release filter tabs currently show a notice.** Favorite, rating, dislike, and pin controls are available on the corresponding Artist, Release, and Track detail pages.
- **Account administration and playlist artwork** are managed in Melodee's web administration interface; device sign-ins do not bypass interactive authorization requirements.
- **Charts depend on server-curated data.** An empty chart list is a server-content issue, not a client error.
- **Release/Track totals and Track positions** are read from the server summary fields; a server that omits them shows no invented zero values.
- **The latest GitHub release may lag `main`.** Build from source for unreleased changes.

## Troubleshooting

- **Node/Yarn mismatch:** use Node 22.12+ and Yarn 4.14.1 (`corepack prepare yarn@4.14.1 --activate`).
- **Port conflicts:** Vite uses `3000`; the Electron shell tries `3001`, `3000`, then `8080`.
- **Server unreachable:** confirm the URL and that the server is running. The probe reads the public `/auth/capabilities` document before sign-in.
- **Certificate not trusted:** compare the subject, issuer, validity, and SHA-256 fingerprint on the setup screen with the server certificate. Trust only if they match; changing the server address clears the decision.
- **MPRIS unavailable:** it needs a D-Bus session bus (`DBUS_SESSION_BUS_ADDRESS`). It is disabled when the bus is absent.
- **Fedora AppImage:** try `--gtk-version=3` if the AppImage fails to start.
- **Immutable install fails after dependency changes:** run `yarn install` in the affected package and commit the updated lockfile.
- **Prechecks fail on i18n:** add the key to `src/ui/src/locales/en.json`; other locales fall back to English.
- **Prechecks fail on hardcoded UI text:** route the string through `t()`.

## Contributing

1. Fork the repository and create a focused branch.
2. Keep the existing architecture: Zustand for app state, the single settings writer, `react-i18next` for user-visible strings, and the native API client in `src/ui/src/melodee/`.
3. Run `python3 scripts/do-prechecks.py` before opening a pull request.
4. Update tests and the relevant documentation when behavior changes.

Read [AGENTS.md](AGENTS.md) for the full conventions, including i18n, settings, IPC, theming, and dependency rules. The [design](design/) directory contains engineering notes and the [roadmap](design/ROADMAP.md); roadmap items are plans, not shipped commitments.

For security-sensitive reports, email [info@melodee.org](mailto:info@melodee.org) rather than opening a public issue.

## License

MIT. See [LICENSE](LICENSE).

## Contact

[info@melodee.org](mailto:info@melodee.org) · [GitHub Issues](https://github.com/melodee-project/meloamp/issues)
