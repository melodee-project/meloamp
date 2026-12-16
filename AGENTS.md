# AGENTS.md

## Architecture

Two-package monorepo with no shared workspace config:
- `src/ui/` — React 19 + MUI 9 + Zustand app built with Vite (the entire frontend)
- `src/electron/` — Electron main process shell that serves the React build via a local Express server on port 3001

Every API and media request goes through a **same-origin loopback relay**
(`/relay/api/v1/...`), implemented by `src/electron/melodeeRelay.js` in the
desktop shell and the Vite dev plugin in `src/ui/vite.config.ts`. The renderer
never contacts Melodee directly: the relay holds the server target, attaches the
bearer, and rewrites `/relay/api/v1` to the configured server's `/api/v1`. That
is what lets `<audio>` requests be authenticated by the relay rather than the
page. See `src/ui/src/melodee/README.md` for the full connection-layer contract.

Sign-in is the **OAuth 2.0 Device Authorization Grant** (RFC 8628):
`src/ui/src/melodee/session.ts` runs `POST /auth/device/code` and polls
`/auth/device/token`; `MelodeeGate.tsx` renders Server → Sign in → Ready and
`MelodeeSetupPage.tsx` changes the server or signs out. The bearer is obtained
only through this grant; the client never handles a primary credential.

Build flow: `src/ui` builds to `src/ui/build/` (Vite) → rsynced to `src/electron/build/` → Electron serves it. There is no hot-reload bridge between the Vite dev server and Electron by default.

## Commands

**UI dev server (fastest feedback loop, Vite):**
```sh
cd src/ui && yarn install && yarn start            # http://localhost:3000
VITE_MELODEE_SERVER_URL=https://host:4000 yarn start  # pre-fills the server the relay points at
```

The dev server mounts the loopback relay from `src/electron/melodeeRelay.js`, so install the Electron dependencies too (`cd src/electron && yarn install`) if you want the relay mounted in the dev loop.

**Run Electron desktop app:**
```sh
cd src/ui && yarn install && yarn build
cd src/electron && yarn install && yarn start       # serves from src/electron/build
```

**Run tests and quality gates:**
```sh
cd src/ui && yarn test run                            # single run (Vitest)
cd src/ui && yarn test                                # watch mode
cd src/ui && yarn test:coverage                       # single run + thresholds
cd src/ui && yarn typecheck && yarn lint              # tsc + eslint (zero warnings)
cd src/electron && yarn test                          # node --test helpers/strings
```

**Run all pre-push checks (from the repo root):**
```sh
python3 scripts/do-prechecks.py          # everything (tests + production build)
python3 scripts/do-prechecks.py --fast   # skip tests/build for a quick pass
python3 scripts/do-prechecks.py --audit  # include `yarn npm audit` (network)
```

**Production Linux build:**
```sh
./scripts/build-linux.sh                             # AppImage + tar.gz → src/electron/dist/
CLEAN=1 ./scripts/build-linux.sh                    # full clean
SKIP_PACKAGE=1 ./scripts/build-linux.sh            # build + sync UI, no Electron packaging
```

## Package Manager

Use **yarn** 4.x (root `package.json` uses `packageManager`) with **Node >= 22.12** (Vite 8 / Vitest 5 / Electron 45).
Root `.yarnrc.yml` sets `enableScripts: true` because Electron's postinstall downloads its binary.
Keep installs lockfile-based and deterministic with immutable lockfile installs.
Do not use npm in `src/ui/` or `src/electron/` — mixing lockfiles breaks CI.

Recommended setup:
```sh
corepack enable
corepack prepare yarn@4.14.1 --activate
```

## Testing

- Framework: **Vitest** + React Testing Library (jsdom, Vite transform)
- Transport mocking: **`src/ui/src/test/relayFetchMock.ts`** stubs the loopback relay's `fetch`; `setupApiMock()` / `cleanupApiMock()` in `src/ui/src/test/apiMock.ts` are thin wrappers around it. There is no axios compatibility transport. Use per-route overrides (`setupRelayFetchMock({ 'GET /tracks/track-1': ... })`) to assert queries/bodies/methods.
- Fixtures: `src/ui/src/test/melodeeFixtures.ts`. Wire fixtures are typed as the `Wire*` types, so a fixture cannot drift from the vendored contract unnoticed.
- **Contract guard:** `src/ui/src/melodee/contract.test.ts` checks every `@schema`-annotated `Wire*` type against `contracts/openapi/v1/openapi.json` and verifies the artifact's SHA-256 and version against `contracts/openapi/v1/PROVENANCE.json`. Never hand-edit the vendored spec; re-vendor both files from Melodee on a contract bump.
- Use `settle()`/`findBy*` so in-flight requests finish before a test ends; pending `setState` leaks into the next test otherwise
- Coverage thresholds in `src/ui/vite.config.ts` are a ratchet (global + queueStore/settings/storage/registry/utils). Raise them when you add tests; never lower them to make a build pass
- Always call `setupApiMock()` / `cleanupApiMock()` in beforeEach/afterEach when mocking API
- `setupTests.ts` registers `@testing-library/jest-dom/vitest`, mocks matchMedia/ResizeObserver/IntersectionObserver, and clears storage between tests. Use `vi.*` (not `jest.*`), and `vi.hoisted` for mock-factory variables

## Key Conventions

- State: Zustand stores (e.g., `src/ui/src/queueStore.ts`). Do not introduce Redux or Context-based state management.
- Settings: `src/settings.ts` is the **only** write path for `userSettings` (`updateUserSettings` merges). Never write the key directly — four subsystems (theme/language/playback/equalizer) share it.
- i18n: All user-visible strings must go through `react-i18next` (`t()` calls), including native Electron surfaces (`src/electron/strings.js`). Locales in `src/ui/src/locales/` (9 languages). `en.json` must contain every key used in code; other locales fall back to English and must not contain orphan keys. `scripts/check.py i18n` enforces this.
- Theming: MUI `createTheme` in `src/ui/src/themes/`. `themes/registry.ts` is the single theme registry (ids, categories, defaults, high-contrast); do not re-declare theme maps. No hard-coded colours outside theme definitions.
- API: every screen calls **`src/ui/src/melodee/api.ts`** with paths from `routes.ts` and wire types from `wire.ts`. Use `useApiEffect` for cancellable detail effects and `useMelodeeCursorList` for paged lists. Screens must not import `axios`, raw `fetch`, or a compatibility transport — `contract.test.ts` enforces this. Add a `@schema`-annotated `Wire*` interface and a route entry for every new endpoint, then register it in `contract.test.ts`.
- Dependency updates: bump direct deps to latest; pin newly patched transitives via `resolutions` in the owning package. Never add a resolution that downgrades a package.
- Stream URLs: queue entries store relay URLs (`/relay/api/v1/tracks/{id}/stream`) or raw server URLs; the relay injects the bearer at request time. Never persist a credential or put one in a URL. `src/ui/src/utils/streamUrl.ts` keeps imported/exported playlists and public-share playback credential-free.
- IPC channels: Electron↔renderer communication uses `meloamp-` prefixed channels. Add new inbound channels to `INBOUND_CHANNELS` in `preload.js`; `scripts/check.py repo` verifies main/preload stay in sync.
- Main-process helpers: keep pure logic in `src/electron/helpers.js` and translations in `strings.js` so they can be unit-tested with `node --test` (no display server).

## Electron Gotchas

- MPRIS (Linux media integration) requires D-Bus session bus; automatically disabled if `$DBUS_SESSION_BUS_ADDRESS` is unset.
- DevTools are disabled in packaged builds. Re-enable with `MELOAMP_DEBUG_CONSOLE=1`.
- Auto-updater only runs in packaged builds (`app.isPackaged`).
- Express 5 is used in `main.js`; route wildcards use `{*splat}` syntax, not `*`.
- The static server binds `127.0.0.1` but the window loads `http://localhost:<port>` (Melodee CORS allows `localhost:3000/3001/8080`; keep `SHELL_PORT_CANDIDATES` in `helpers.js` in sync). It sends a strict CSP; keep new network origins in mind if you add APIs.
- The relay is mounted before the SPA catch-all so `/relay/...` never falls through to `index.html`. The configured Melodee base URL lives in `src/ui/src/melodee/server.ts` (`melodee.serverUrl` in storage) and is edited through `MelodeeGate.tsx` / `MelodeeSetupPage.tsx`; the relay refuses non-loopback plain-HTTP targets, metadata addresses, credentials in URLs and cross-origin requests.
- macOS builds use hardened runtime + `resources/entitlements.mac.plist`; signing/notarization needs `CSC_*`/`APPLE_*` env vars. Without them, CI publishes unsigned artifacts.
- Fedora AppImage may need `--gtk-version=3` flag.

## Versioning and releases

MeloAmp uses [Calendar Versioning](https://calver.org/) as `YYYY.M.PATCH`, the
Melodee ecosystem's application track (ADR-0016): the release date in
America/Chicago, an unpadded month, and a patch sequence that starts at zero
each month. A release candidate appends `-rc.N`. Git tags are `v<version>`
(for example `v2026.12.0`).

The root `VERSION` is the authority. `src/ui/package.json` and
`src/electron/package.json` must carry the same value, and `CHANGELOG.md` must
keep an `[Unreleased]` section plus a section for the current version.

```sh
python3 scripts/versioning.py --next      # print the next CalVer
python3 scripts/versioning.py 2026.12.0   # update VERSION and both manifests
python3 scripts/versioning.py --check     # verify consistency (also in the repo gate)
```

Release prep sets the version and moves the `[Unreleased]` entries under a new
`## [<version>] - YYYY-MM-DD` heading in the same change. Do not tag or publish
a release without maintainer approval.

Electron Builder builds only the host architecture when targets are named on
the command line. Pass `--x64`/`--arm64` explicitly; CI builds Linux and
Windows x64 and macOS x64 + arm64.

A release is complete only when the tag workflow's `release` job succeeds and
`gh release view v<version> --json assets` lists:

- Linux: `*.AppImage`, `*.tar.gz`, `latest-linux.yml`
- Windows: `*-setup.exe`, `*-portable.exe`, `*.zip`, `latest.yml`
- macOS: x64 and arm64 `*.dmg`/`*.zip`, `latest-mac.yml`
- `builder-debug.yml`

After a manual upload, verify the release assets' sizes and digests and confirm
`latest-mac.yml` lists both architectures.

## CI

GitHub Actions workflow: `.github/workflows/build.yml`
- Flow: static checks (prechecks --fast) → test → build-ui (Vite) → build-linux / build-windows (x64) and build-macos (x64 + arm64) in parallel → release on tags
- CI uses Node 22; `yarn install --immutable` must stay clean (lockfiles are committed)
- On a `v*` tag, the static job verifies the tag equals `VERSION` and `scripts/versioning.py --check` passes; `-rc.N` tags are marked prerelease
- UI build is Vite; warnings do not fail the build, lint/typecheck gates do
