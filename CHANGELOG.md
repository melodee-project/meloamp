# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project uses [Calendar Versioning](https://calver.org/) as
`YYYY.M.PATCH` (unpadded month, with the patch sequence starting at zero each
month). Releases before `2026.12.0` keep their Semantic Versioning numbers.

## [Unreleased]

### Changed
- **Abort detection and error messages follow the fetch transport.** The
  axios-era `isCanceledError` (which recognised `ERR_CANCELED` /
  `CanceledError`) is replaced by `isAbortError` (a DOMException named
  `AbortError`), `getErrorStatus` is removed, and `getErrorMessage` reads the
  message off `Error` instances such as `MelodeeApiError` instead of
  axios-shaped `error.response.data` envelopes.
- **The loopback relay now answers `GET /relay/session`.** The renderer's
  `readRelaySessionState()` expects this route; previously the request fell
  through to the Melodee server, so the relay's held credential could never
  be observed. The relay now returns `{ ok: true, hasCredential }`, false
  when no token is held or the token has expired.
- **The Vite config loads the relay module lazily.** `vite build` and the test
  runner no longer require the Electron dependency tree (express) just to
  load the config; the dev server logs a warning and skips the relay if
  `src/electron` dependencies are missing. The README and AGENTS.md now say
  to install the Electron dependencies for the dev loop.

### Removed
- **The unused axios dependencies.** `axios` and `axios-mock-adapter` are
  removed from `src/ui` (dependencies and devDependencies) along with their
  lockfile entries.

### Fixed
- **The release workflow builds both macOS architectures.** Passing explicit
  `--mac dmg zip` targets made electron-builder build only the runner's native
  architecture (arm64 on the current `macos-latest` image), so `v2026.12.0`
  initially lacked the x64 DMG/ZIP declared by `build.mac.target.arch`. The
  macOS job now requests `--x64 --arm64`; the missing Intel packages were
  built and attached to that release, and `latest-mac.yml` lists both
  architectures.

## [2026.12.0] - 2026-12-12

### Added
- **Smart Playlists now use Melodee's bounded dynamic definitions.** The page
  creates personal definitions with an explicit `resultPolicy` and an
  `Idempotency-Key`, lists scope/active/policy state, previews an unsaved MQL
  draft through `/playlists/preview`, edits definitions, activates or retires
  them, and exposes the revision-guarded community-rating consent. Playback uses
  bounded `/playlists/{id}/evaluations` sessions with cursor paging,
  re-evaluation, cancellation and frozen snapshot export. Legacy null-policy
  playlists open from their embedded result and are guided to add a policy when
  the server answers `409 result_policy_required`.
- **Artist pages show verified Artist Relationships.** The artist detail view
  reads `GET /artists/{id}/relationships` in parallel with the artist and renders
  related artists with the server label (or a localized type), active/ended year
  ranges, notes and a retired badge. Retired artists are inert; a `404`, an empty
  list or an error leaves the artist header and releases intact.
- **Settings offers portable listener-state portability.** A Data Portability
  dialog downloads `GET /user-state/export`, accepts a portable state file,
  shows the import preview (matched, added, conflicts, unresolved and missing
  counts), requires explicit confirmation before applying bounded batches (or
  queueing `apply-job` for large plans), and lists/searches/resolves unresolved
  legacy references.

### Changed
- **MeloAmp now uses calendar versioning.** Releases use CalVer
  `YYYY.M.PATCH` (unpadded month, patch sequence starting at zero each month),
  the same application track as Melodee's Admin UI, Auth UI, CLI and Android
  app. The root `VERSION` is the authority; both package manifests must match
  it, `scripts/versioning.py --check` verifies agreement, and git tags are
  `v<version>`. This release is `2026.12.0`; earlier releases keep their
  Semantic Versioning numbers.
- **The vendored OpenAPI contract is Melodee 1.7.0.** `openapi.json` is now
  byte-for-byte the upstream artifact, with a vendored `PROVENANCE.json` and a
  contract test that fails if the bytes, version or digest drift. Literal route
  templates now win over parameterized ones, so `/tracks/random` resolves to the
  real endpoint instead of `/tracks/{track_id}`.
- **Wire models match 1.7.0 exactly.** Removed the hand-added
  `Release.trackCount`, `Release.totalDurationMs`, `Release.favorite`,
  `Track.trackNumber` and `TrackRef.durationMs`. A Release detail now derives
  its count from its memberships and its favorite state from `listenerState`;
  unknown summary totals stay hidden instead of rendering `0 tracks` or `#0`.
- **Release details resolve durations and Track listener state through one
  bounded helper.** Missing Track durations and per-Track favorite/rating come
  from `trackDetailsFor` (max six concurrent, abort-aware, session-cached)
  instead of an unbounded per-release `Promise.all`; a failed detail leaves only
  that row's duration and listener state unknown.
- **Tracks sorting follows the 1.7.0 contract.** The control offers Title,
  Artist, Release and Year and sends `title | artist | release | year`; `album`,
  `duration`, `genre` and `track_number` are no longer sent.
- **My Library Rated and Top Rated Tracks use `/ratings/tracks`.** The native
  rating list replaces the MQL workaround, preserves each row's rating on the
  song card, and keeps bounded Artist/Release enrichment; Disliked Tracks still
  use MQL because Melodee publishes no dislikes list.
- **Retired compatibility surface removed.** Deleted the unused axios transport
  (`src/api.ts`), `usePaginatedList`, their tests, and the four info-only stub
  pages/routes/nav entries; `test/apiMock.ts` is now a relay-only wrapper.
  `AGENTS.md` and `melodee/README.md` document the relay, device grant and typed
  native API instead of the retired flows.

### Fixed
- **Release detail track rows show the caller's real favorite and rating.** A
  Release membership publishes only `{id, title}`; the release's nested
  `listenerState` describes the Release, not its Tracks, so every row rendered
  as unliked and unrated even where the caller had liked or rated the Track.
  Each row now takes its favorite/rating/dislike from the same bounded,
  session-cached `GET /tracks/{id}` read that already supplied its duration.
- **My Library song rows show their Release year.** The Track lists and their
  memberships publish no Release year, so every card rendered `[----]` even
  though the Release link resolved. The year now comes from a bounded,
  session-cached `GET /releases/{id}` read in `trackDetails.ts`; a failed read
  keeps the unknown-year placeholder instead of failing the list.
- **Smart playlists no longer claim "0 tracks" on the Playlists page.** A
  dynamic playlist is stored entries-free, and `entryCount` counts stored
  entries only, so every dynamic card rendered `0 tracks` even though
  evaluation returns tracks. Cards now carry the contract's playlist kind and
  show **Smart playlist** for dynamic playlists instead of a track total they
  cannot know before playback; a static card with no duration no longer renders
  a dangling `|`.
- **Playlist songs show their Release cover instead of Melodee's "Not Found"
  placeholder.** Playlist detail, dynamic-evaluation and legacy-evaluation rows
  publish only a bare Track summary, so every card and every queued song
  addressed `/artworks/track/{id}`; Melodee registers cover art on the Release
  and answered with its built-in placeholder for essentially every Track. Each
  playlist row now resolves its primary Artist and canonical Release through the
  existing bounded, session-cached `GET /tracks/{id}` read, so the playlist page,
  the player's now-playing art and the queue thumbnails use the Release cover,
  and playlist rows also show Artist · Release context.
- **`GET /api/v1/tracks` no longer rejects MeloAmp sort changes with
  `400 invalid_sort`.** The page and typed client use only the four values the
  1.7.0 contract accepts, and a contract guard compares both enums.
- **Search uses one debounce instead of two.** The app bar and the search page
  shared a 200 ms navigation timer and a 350 ms request timer, so a query could
  navigate, reset the page timer, and issue requests for terms the user had
  already replaced. A single settled-value debounce now drives both the URL and
  the results. A timer that was in flight when the URL changed can no longer
  commit the superseded term, and a character typed immediately after clearing
  the field is preserved.
- **My Library song rows show their Artist and Release.** The native list
  endpoints (`/favorites` and `/mql/execute`) return bare Track summaries with
  no Artist or Release, so every filter rendered "Unknown Artist". Each row now
  resolves its primary Artist credit and canonical Release membership from
  `GET /tracks/{id}`, with a session cache and at most six concurrent requests;
  a failed detail leaves the bare row instead of failing the page.
- **My Library Albums and Artists tabs are implemented.** Artist likes and
  ratings read `/favorites/artists` and `/ratings/artists`; Release ratings read
  `/ratings/releases` (Top Rated asks for 4+). The API has no Release-favorites
  or dislike list, so those tabs page the ids from `/user-state/export` and
  resolve them through the Release/Artist detail endpoints with the same bounded,
  cached reads used for tracks. The "not available in this view yet" message is
  gone.
- **A development build no longer repoints the installed app's server.** The
  unpackaged shell and the packaged app shared Electron's `userData` directory
  and its `http://localhost:3001` localStorage, so signing a dev build into a
  different Melodee server silently replaced the installed app's server and
  device credential. Development runs now use `meloamp-dev` (override with
  `MELOAMP_USER_DATA`), leaving the packaged profile intact.

## [2.0.0] - 2026-12-06

### Added
- **Listener statistics in My Library.** The page now has **Play Statistics**
  (plays, hours, distinct Artists, distinct Releases) and a **My Statistics**
  section with liked/disliked/pinned/rated Artist, Release and Track counts,
  owned playlist count, and clickable most-played Artist and Release cards.
  Counts come from the account's `GET /user-state/export` document; play totals
  and the most-played rows come from `GET /stats/listening`.
- **Pinned section on the Dashboard.** Pinned Artists and Releases from the
  listener's portable state render in a **Pinned** section directly under the
  catalog cards.
- **Dashboard catalog-card visibility setting.** Settings gained
  **Show catalog statistics on the dashboard**, on by default. Turning it off
  hides the instance-wide cards without affecting the rest of the Dashboard.
- **Random play from the catalog.** A dice button in the app bar and a
  labelled **Play random tracks** button on the dashboard queue up to 50 random
  Tracks from the new `GET /tracks/random`. The server samples only Tracks
  eligible for automatic playback (playable preferred asset, excluded genres
  and disliked Tracks), so the client performs no sampling. The action reports
  how many Tracks it queued, an empty eligible library, or a failed request.

### Changed
- **Melodee contract 1.3.0 and catalog-detail listener state.** The vendored
  OpenAPI artifact is now 1.3.0. Artist, release and track detail responses
  carry the caller's `listenerState` (favorite, rating, dislike and pin), so the
  detail pages initialize their controls from one response instead of a second
  listener-state request. Artist and release pages now expose the native
  favorite, rating, dislike and pin mutations, and the track page gains a pin
  control.
- **Dependencies refreshed to their latest compatible releases.** `src/ui` uses
  MUI 9.6, Vite 8.4, Vitest 5.1.2, React Router 7.18.7, axios 1.22 and the
  current typescript-eslint toolchain; `src/electron` uses Electron 45.6.1.
  Transitive pins (`brace-expansion`, `undici`, `tar`, `xml2js`, `source-map-js`
  and friends) were advanced within their allowed ranges. TypeScript remains on
  6.0.x because typescript-eslint still requires `<6.1.0`.
- **The UI production build splits vendor code** into `vendor-react`,
  `vendor-mui`, `vendor-i18n` and `vendor` chunks instead of raising Vite's
  `chunkSizeWarningLimit`, so the default chunk-size warning is resolved rather
  than suppressed.
- **The desktop client now reads the native CMA catalog.** Dashboard, artist /
  release / track browse and detail pages, the playlist list and the playlist
  picker use `melodee/api.ts` (`/artists`, `/releases`, `/tracks`, `/playlists`,
  listener state) instead of the previous API paths. Cursor-paged catalogs use a
  Load more control. Cards and detail views render covers from the API's
  owner-addressable artwork route for artist, release, track and playlist
  owners. Release summaries now publish their Track count, total duration and
  favorite state, and Track summaries publish their primary-Release position,
  so lists no longer render zero counts or `#0`. The remaining pages are tracked
  in `src/ui/src/melodee/README.md`.
- **Album/Song terminology is now Release/Track throughout the UI.** Navigation,
  headings, cards, empty states, import/export summaries, search labels and the
  nine shipped locales use the Melodee rewrite vocabulary. Internal API model
  names and URL paths are unchanged.
- **Version 2.0.0.** The major bump marks the move to Melodee's native CMA
  catalog API and the Release/Track vocabulary in the UI. Both packages
  (`src/ui`, `src/electron`) report `2.0.0`; they share a single version number
  since 1.3.0.

### Fixed
- **Release detail Tracks show their real duration** instead of `--:--`, and
  Release cards on Artist detail and the Releases page show the Release's Track
  count and total length instead of `0 songs`/`0 tracks`.
- **Favorited Releases show an active heart** on the Artist detail release
  cards.
- **The Tracks view shows the real Track number** (e.g. `4:36 | #3`) instead of
  `#0`, and omits the number when a bare Track has no Release position.
- **A completed listen appears in History immediately.** The player reports the
  full Track duration on `ended` even when the media element resets
  `currentTime`, and History waits for in-flight play reports and reloads when
  an accepted report arrives.
- **Dashboard cards show instance-wide totals again.** The five cards read the
  new `GET /stats/catalog`: active Artists, Releases and Tracks, the sum of
  known preferred durations, and the number of qualified plays recorded across
  every account. They previously showed the signed-in listener's 30-day
  distinct-play counts, so a fresh account saw zeros even though the catalog
  had content.
- **Completed listens are recorded as plays.** The player used to report an
  in-progress listen as an `unknown` completion as soon as it passed the play
  policy; the server stores that as unknown coverage that never counts, and the
  occurrence was marked reported, suppressing the real `completed` event. The
  player now reports when the track ends or the listen is interrupted.
- Cached artwork no longer becomes a 502 Bad Gateway error when Melodee answers
  `304 Not Modified`. The desktop relay preserves cache validation responses and
  their validators while continuing to refuse redirects.
- Artwork keeps the server's cache freshness and variation headers through the
  relay and uses Chromium's persistent image cache. Covers in lists lazy-load
  and decode asynchronously. A real Electron cache check verifies reuse across
  restarts, conditional requests, changed ETags, and private `no-store` responses.
- Removed remaining legacy API calls from My Library, search, genres, analytics,
  playlist details and queue saving, smart playlists and shares. Native playlist
  edits use entry IDs and revisions; dynamic playback follows evaluation cursors.
  Public shares play through their scoped media routes without account credentials.
  Themes and equalizer presets work locally; unsupported server features explain
  their availability instead of making requests to retired endpoints.
- Charts read the native curated-chart endpoints (`GET /api/v1/charts` and
  `/charts/{slug}`) instead of the removed `/charts` path (403). A chart is an
  ordered collection of Releases: the page lists chart cards and shows each
  chart's ranked releases, with the linked Release opening from its artwork.
  The API gained the `chart`/`chart_item` schema and read endpoints, so charts
  must be curated/seeded on the server before the list is non-empty.
- Recommendations read `GET /api/v1/playback/autoplay` (history-seeded when no
  track seed is given) instead of the removed `/recommendations` path (403).
  The page lists the recommended tracks with the usual card actions and a
  Play all control.
- History reads `GET /api/v1/history` instead of the removed `/user/last-played`
  path (403 against the CMA server). The page lists the account's **qualified**
  plays, cursor-paged with Load more; per the server's play policy a play is
  recorded after at least 30 seconds and 50% of the track, so shorter auditions
  do not appear.
- The now-playing rating and favorite controls save through the native
  listener-state endpoints. They still called the removed `/songs/setrating` and
  `/songs/starred` paths (403 against the CMA server), so clicking two stars or
  the heart appeared to do nothing. The player also reads the track's current
  listener state when a track becomes current instead of trusting the queue
  snapshot.
- Desktop startup tries another allowed port when the preferred port is occupied.
- **First connection to a Melodee server no longer fails before sign-in.** The
  reachability probe read `GET /api/v1/capabilities`, which requires a bearer,
  so a compliant server answered 401 and the setup screen could never reach the
  device flow. The probe now identifies the server from the public
  `GET /api/v1/auth/capabilities` document and reads the authenticated
  capabilities document only when a credential exists.
- **A self-hosted server with an unverifiable TLS certificate is no longer
  reported as unreachable.** The relay classifies the failure, returns the
  certificate's subject, issuer, validity and SHA-256 fingerprint, and the setup
  screen offers an explicit per-server trust decision; it is cleared when the
  server address changes.
- The setup screen now distinguishes an unreachable server, a non-Melodee
  address, an incompatible API version and an untrusted certificate instead of
  showing one message for all of them.
- **Approving a device code no longer sends the app straight back to a new
  code.** The not-yet-migrated pages run through the axios transport, which
  dropped the device credential on any 403 as well as a 401. Melodee answers 403
  for a valid credential that lacks an endpoint's role or scope (the dashboard's
  administrator-only `/system/stats` is the first call after sign-in), so the app
  signed itself out immediately and requested a fresh device code. Only a 401 now
  clears the credential; a 403 is reported to the page that asked.
- Media keys, tray controls, and MPRIS use the preload bridge's payload-only callbacks.
- Search inputs stay editable on the search page; canceled requests cannot restore stale results or queries.
- Expired sessions and logout display the login form immediately, including on the dashboard.
- **Signing out forgets the selected server so another one can be chosen.** Log
  out dropped the device credential but kept the server address, so the gate
  immediately requested a new code for the server the user had just left and
  offered no way back to server selection. Sign-out now revokes the device
  credential at the server, forgets the server selection and its certificate
  decision, and returns to the server step. A lost or expired credential still
  returns to sign-in for the same server.
- Queue additions, removals, ratings, and played flags survive disabling shuffle. Undo keeps a valid current track and preserves shuffle order.
- M3U imports resolve library IDs or artist/title/album metadata, preserve repeated entries, and report unmatched tracks. Empty matches no longer create empty playlists; exports include song IDs for reliable round trips.

### Security
- **All 49 open Dependabot security advisories are resolved.** The UI and
  Electron dependency trees now force `cross-spawn` 7.1.2, `tar` 8.1.3, `glob`
  14.0.7 and `minimatch` 11.0.10. `tar` 8 and `glob` 14 required small Yarn
  patches for `node-gyp` and `@electron/asar`; both are committed under each
  package's `.yarn/patches` directory. `yarn npm audit --recursive` reports no
  security advisories for either package. Three non-security deprecation
  notices remain in Electron's transitive tree (`abstract-socket`, `boolean`
  and `lodash.isequal`); they are not Dependabot security alerts.

## [1.5.0] - 2026-11-11

### Changed
- **UI build tooling: create-react-app → Vite 8.** `react-scripts` is gone.
  - `vite.config.ts` handles dev/build/test config; `index.html` moved to the
    Vite root; assets build to `build/` as before.
  - Tests run on **Vitest 5 + jsdom** (`vi.*` instead of `jest.*`,
    `@testing-library/jest-dom/vitest`, `vi.hoisted` for mock factories).
    All 281 tests pass; coverage is 45% lines (unchanged).
  - ESLint moved to a flat config (`eslint.config.mjs`) with ESLint 10,
    typescript-eslint, react-hooks and testing-library plugins.
  - `REACT_APP_API_URL` remains supported; `VITE_API_URL` is preferred.
- **All direct dependencies updated to their latest releases** (React 19.3,
  MUI 9.5, axios 1.21, i18next 27, react-i18next 18, react-router 7.18,
  zustand 5.1, react-window 2.5, Electron 45.3, electron-builder 26.18,
  electron-updater 6.8, Express 5.3, Vite 8.3, Vitest 5.1).
### Fixed
- **Theme changes now visibly restyle the app chrome.** The header and nav
  drawer were painted with `background.paper` (white for nearly every light
  theme), and dark mode replaced every theme's background with the same
  `#121212/#1e1e1e`. Chrome now uses each theme's `background.default` plus a
  primary-coloured accent/active item (`themes/chrome.ts`), and `applyMode`
  preserves the theme's designed palette. The active theme is also exposed as
  `document.documentElement.dataset.theme` for debugging/tests.
- **Desktop app could not reach a local/remote Melodee server** because the
  Electron shell loaded the UI from `http://127.0.0.1:<port>`, while Melodee's
  CORS allowlist only permits `http://localhost:3000`, `:3001`, and `:8080`.
  The shell now loads `http://localhost:<port>` (still bound to loopback) and
  only tries CORS-allowed ports. The login screen also normalises
  `https://host` → `https://host/api/v1` and reports CORS/network failures with
  an actionable message.
- **electron-builder config** moved `nsis`/`portable` options to the build root
  (they were under `build.win`, which electron-builder 26.18 rejects) and
  dropped the redundant `directories.app`. Verified with a real
  `electron-builder --linux dir` package run.

- Node baseline raised to **22.12+** (required by Vite 8, Vitest 5, Electron 45);
  CI now uses Node 22. Root `.yarnrc.yml` enables dependency build scripts so
  Electron's binary postinstall runs.
- TypeScript is pinned to **6.0.3** rather than 7.0.2: the latest
  `typescript-eslint` (8.72) supports `<6.1.0`. Remove the pin once
  typescript-eslint supports TS 7.

### Security
- **All 284 open Dependabot alerts resolved** (4 critical, 152 high,
  104 medium, 24 low) across both lockfiles.
  - Removing `react-scripts` eliminated webpack-dev-server, postcss <8.5.12,
    svgo, launch-editor, shell-quote, websocket-driver, node-forge, serialized
    JavaScript and Babel/rollup advisories from `src/ui`.
  - Upgrading Electron 43 → 45.3.1 cleared the Electron advisories.
  - Patched transitives are pinned with `resolutions` (brace-expansion,
    undici, tar, js-yaml, fast-uri, form-data, @xmldom/xmldom, xml2js,
    browserslist, baseline-browser-mapping, source-map-js).
  - `scripts/check.py repo` now fails if `react-scripts` returns or the Node
    engine range drops below 22.12.


## [1.4.0] - 2026-11-11

### Fixed
- **MPRIS/desktop integration restored** (`src/electron/main.js`)
  - `formatArtUrl` was deleted while two call sites remained, so album-art
    caching, MPRIS metadata, and track-change notifications always threw.
    The helper now lives in `src/electron/helpers.js` and is unit-tested.
  - MPRIS `seek`/`position` values were converted from microseconds twice,
    making media-widget seeking a no-op. Main sends seconds; the renderer
    consumes seconds.
  - A D-Bus error no longer permanently detaches the playback IPC listeners
    (`teardownMpris` only closes the player).
- **Settings no longer clobber each other.** `theme`, `language`,
  `repeatMode`/`shuffleEnabled`, and `equalizerGains` were written by four
  independent `localStorage` writers; App's write dropped the other keys on
  every launch. All writers now go through the merging `src/settings.ts` API,
  backed by one validated `UserSettings` shape.
- **Single theme registry.** `App.tsx` and `index.tsx` each declared a theme
  map and a high-contrast theme, with different defaults. Both now use
  `src/themes/registry.ts` (one default, one high-contrast implementation).
- **Player layout.** The fixed player bar ignored the sidebar offset because
  both the wrapper and the player were `position: fixed`. The player now owns
  its positioning and respects the drawer width.
- **Packaging artifacts no longer collide.** `artifactName` includes
  `${os}`/`${arch}`, and Windows `nsis`/`portable` targets have distinct names
  (previously both produced `meloamp-<version>.exe`, and macOS x64/arm64
  overwrote each other).
- **Windows builds work.** Inline POSIX env vars in package scripts were
  replaced with `src/ui/scripts/run-cra.js`; `build-windows.ps1` no longer
  rewrites `.gitignore` (which it never restored).
- **Committed merge conflicts resolved** in `src/ui/package.json` and
  `src/ui/yarn.lock`; the lockfile is Yarn-4 immutable-install clean again.

### Security
- Stream JWTs are injected at playback time and never persisted in queue
  state (queue URLs previously kept stale tokens and localStorage held them).
- Electron shell: strict CSP + `no-referrer` on the local server, loopback-only
  binding, `sandbox: true`, navigation/window-open handlers, capped and
  timed-out artwork downloads, accelerator allowlist, and preload callbacks
  no longer receive raw IPC events.
- Media-key accelerators supplied by the renderer are validated against an
  allowlist (including blocking Alt+F4/Ctrl+Alt+Del).

### Changed
- API response handling is centralised (`unwrapApiResponse` /
  `unwrapApiPage`); pages no longer guess between three envelope shapes.
- List pages share `usePaginatedList`, and data effects use `useApiEffect`
  so requests are aborted on unmount/dependency change.
- Queue songs derive from the API `Song` type; shuffle restore tracks the
  current song by identity, `toMinimal` keeps `userStarred`, and persistence
  side effects moved out of Zustand updaters.
- Removed the unused next-track preload element/hook (it re-downloaded every
  track without providing gapless playback) and the duplicated theme JSON
  files.
- Electron native surfaces (tray, dialogs, notifications) now use
  `src/electron/strings.js` with dictionaries for all nine supported locales,
  and standard menu roles for OS-localised File/Edit/View menus.
- Missing `en.json` keys added (131), hardcoded JSX/native strings routed
  through `t()`; `scripts/check.py` now fails on missing keys, orphaned locale
  keys, and hardcoded JSX text.

### Added
- `scripts/do-prechecks.py` + `scripts/check.py`: fail-fast pre-push gates for
  whitespace, repository hygiene, i18n, Electron syntax/tests, typecheck,
  lint, UI tests with coverage, and the production build.
- Unit tests for settings, theme registry, error/stream helpers, paginated
  data loading, Electron helpers/strings, and smoke tests for previously
  untested pages. Coverage gates raised from ~25% to a 39% line ratchet.


## [1.3.0] - 2026-07-14

### Added
- **Visual local theme gallery** (`src/ui/src/pages/LocalThemeGallery.tsx`)
  - Replaces the server-dependent ThemesPage at `/themes` with a local gallery
    of all 18 built-in themes, categorized as Classic, Dark, Colorful, and Wild.
  - Each theme card displays live color swatches (primary, secondary, paper
    background, text), the theme's border radius, and a light/dark mode badge.
  - One-click apply persists to localStorage with no server dependency.
  - Hover lift animation and active theme indicator for clear feedback.

### Fixed
- **Queue playback not advancing to next track** (`src/ui/src/pages/Player.tsx`)
  - Added `onEnded` handler to the `<audio>` element that auto-advances to
    the next track, wraps to the start (repeat-all), restarts (repeat-one),
    or stops at the end of the queue.
- **`got.stream is not a function` crash in album art caching**
  (`src/electron/main.js`)
  - Replaced `got` (v14, ESM-only, no `got.stream` function) with native
    Node.js `https`/`http` modules in `cacheArtUrl`, eliminating the
    ESM/CJS compatibility issue and the runtime crash on track change.

### Changed
- All version references bumped to `1.3.0` (UI and Electron packages now
  share a single version number).

## [1.2.0] - 2026-06-10

### Added
- **API hardening**
  - 401-response interceptor that automatically calls `/auth/refresh`,
    deduplicates concurrent refreshes, retries the original request with the
  new token, and only clears the JWT when the refresh itself fails.
  - Auth-endpoint allowlist (`/auth/authenticate`, `/auth/refresh`,
    `/auth/password-reset/*`, `/auth/revoke`, `/auth/logout`) to prevent
    refresh loops on legitimate auth failures.
  - New `src/ui/src/storage.ts` centralizing JSON read/write of the `user`
    blob across `localStorage` and `sessionStorage`; reused by `api.ts`,
    `App.tsx`, and `LoginPage.tsx`.
  - 11 new unit tests covering the refresh-on-401 path, the clear-on-final-
    failure path, and every `storage` helper.

- **Player refactor (`src/ui/src/pages/Player.tsx`)**
  - 1,361-line monolith split into a 440-line orchestrator plus seven focused
    custom hooks:
    - `useEqualizer` — Web Audio peaking-filter chain with EQ band persistence.
    - `useScrobble` — debounced `NOW_PLAYING` / `PLAYED` scrobble timer.
    - `useMediaSession` — Media Session metadata + action handlers.
    - `usePlaybackBridge` — MPRIS, global media-key, and window-custom-event
      bridges with proper listener cleanup.
    - `useNextTrackPreload` — gapless next-track preloading.
    - `usePlaybackErrorRecovery` — retry / skip / stop logic with bounded
      consecutive-failure counter.
    - `useTrayUpdate` — now-playing payload pushed to the Electron tray.

- **Electron main process hardening (`src/electron/main.js`)**
  - MPRIS handlers hoisted to named module-scope functions
    (`handleMprisPlaybackInfo`, `handleMprisPositionUpdate`) so
    `teardownMpris` removes only the specific listener reference instead of
    calling `removeAllListeners`.
  - Tray menu now rebuilds reactively on `mainWindow` `show` / `hide` events;
    the recursive `updateTrayMenu` self-call in the click handler is gone.
  - `dialog.showMessageBox` calls route through a new `showOwnerSafeDialog`
    helper that passes `undefined` as owner when `mainWindow` is destroyed
    (tray-only mode).
  - `index.html` served with `Cache-Control: no-cache, no-store,
    must-revalidate` so packaged users receive the latest shell after an
    auto-update.
  - Dead `formatArtUrl` helper removed; `format` debug-log block in the
    MPRIS metadata path trimmed.

- **Tooling**
  - TypeScript `target` raised from `es5` to `es2020` for smaller bundles.
  - `jest` coverage thresholds raised (global 25% lines / 25% statements /
    20% functions / 17% branches) with per-file targets: `api.ts` ≥ 80%,
    `queueStore.ts` ≥ 80% branches + 90% lines, `storage.ts` ≥ 80%.

### Changed
- `useKeyboardShortcuts` `formatShortcut` uses
  `navigator.userAgentData?.platform` with `navigator.userAgent` fallback
  instead of the deprecated `navigator.platform`.
- `MinimalSong` in `queueStore` is now derived from `Song` via `Pick<>` so
  the persisted shape cannot drift from the runtime type.
- `App.tsx` replaces a hand-rolled inline SVG `CircularProgress` with the
  real MUI component.
- Suppress the "browserslist caniuse-lite data is 6 months old" warning via
  `BROWSERSLIST_IGNORE_OLD_DATA=1` on all `react-scripts` scripts. The bundled
  `caniuse-lite@1.0.30001797` data lags upstream and the warning is not
  actionable from the project; it is silenced in dev, test, and CI builds.


### Fixed
- `ArtistCard.test.tsx` no longer imports a non-existent `ArtistCardProps`
  named export and uses `container.querySelector` for the click test,
  eliminating two pre-existing build-time TS errors.
- `queueStore.test.ts` `mockSong` now returns a fully-typed `Song` (with
  `as any` for `Artist`/`Album` shape), resolving the cascading TS errors
  the production build surfaced.
- Pre-existing test-side `act(...)` warnings are unchanged but no longer
  cause `tsc --noEmit` failures that block `yarn build`.

## [1.1.0] - 2026-05-11

### Added
- **Yarn 4 migration and Electron infrastructure overhaul**
  - Repository switched to Yarn 4.14.1 with per-package immutable lockfiles.
  - `scripts/build-linux.sh` gains deterministic install behavior with
    `.yarn-state.yml` freshness check, `CLEAN=1` and `SKIP_PACKAGE=1` flags,
    and `electron-cache` / `electron-builder-cache` warmup.
  - Internal Express static server (port 3001) gains dynamic port fallback
    (3001-3003, then 0) and a secure `shell.openExternal` IPC handler exposed
    through `preload.js`.
  - CI workflow (`.github/workflows/build.yml`) fans out to Linux / Windows /
    macOS packaging jobs and uploads a `coverage-report` artifact.
  - `AGENTS.md` added as the canonical local-development reference.
  - Jest coverage reporting (text, lcov, json-summary) configured for the
    UI package; `node_modules` and `setupTests.ts` excluded from coverage.

- **Feature pages**
  - **Analytics** dashboard, **Advanced Search**, and **Admin Users** pages
    (admin-only route).
  - **Recommendations**, **Shares**, **Smart Playlists**, and **Themes**
    pages with full functionality (create, share, vote, theme switcher).
  - Browse views support per-entity filtering on Favorites.
  - New shared `EmptyState`, `ErrorState`, and `LoadingState` components
    used across list views for consistent UX.

- **UI hardening**
  - Hook stability improvements: `useEffect` dependency arrays audited
    across `App.tsx`, `SearchPage`, `LoginPage`, and `Player`.
  - `react-i18next` locales and `theme` system extended with several new
    palettes (aurora, berryTwilight, monoContrast, retroWave, spaceFunk,
    acidPop, fiesta, scarlett, winAmp).

- **Test infrastructure**
  - 50+ new unit tests across `App`, `Navigation`, `Player`,
    `Search`, `StateComponents`, `i18n`, `debug`, and `queueStore`,
    using `axios-mock-adapter` via the shared `setupApiMock()` helper.
  - Per-file coverage thresholds (api, queueStore) defined.
  - `npm-check-updates` / `ncu` added to devDependencies for audit runs.

### Changed
- **CI**: `setup-node` no longer uses Yarn cache (avoids stale lockfile
  issues with immutable installs). `electron-builder --publish never`
  enforced for all build jobs.
- API endpoints migrated from plural `users` to singular `user` for
  authentication / me routes.
- README rewritten with feature matrix, repository structure, prerequisites,
  step-by-step developer onboarding, and troubleshooting section.
- `package.json` files list trimmed to drop `node_modules` from packaged
  Electron artifacts.

### Fixed
- `BrowseArtists` sort change no longer triggers default form submission.
- ESLint warnings about missing navigation effect dependencies in
  `SearchPage` resolved.

## [1.0.0] - 2025-12-18

First feature-complete release. Cross-platform desktop client for the
[Melodee](https://melodee.org) API.

### Added

- **Frontend (`src/ui`)** — React 19 + MUI 7 + Zustand SPA built with CRA.
  - **Authentication**: JWT login flow with `/auth/authenticate`,
    password-reset request / confirm endpoints, session revocation.
  - **Browsing**: artists, albums, songs, playlists, favorites, genres
    (with detail route), search (basic + advanced), charts, history,
    requests, and artist lookup.
  - **Playback**: queue with shuffle, repeat (off/all/one), play-next /
    add-to-queue, drag-and-drop reorder via `@hello-pangea/dnd`, undo
    for remove and clear, equalizer (60 Hz – 10 kHz bands), volume and
    progress controls, keyboard shortcuts (`space`, `Ctrl+K`,
    `Ctrl+Shift+P`, `Ctrl+←/→`, `Ctrl+Q`, `Ctrl+,`), command palette.
  - **Library management**: playlist CRUD, share, import, public-share
    playback route. Star / rate tracks, add to favorites.
  - **Themes**: 17+ visual themes (classic, ocean, sunset, forest, dark,
    modernMinimal, rainbow, candy, bubblegum, aurora, berryTwilight,
    monoContrast, retroWave, spaceFunk, acidPop, fiesta, scarlett, winAmp)
    with light / dark mode and high-contrast variant.
  - **i18n**: 9 locales (en, de, es, fr, it, ja, pt, ru, zh-CN) via
    `react-i18next`.
  - **Scrobbling**: client-side `NOW_PLAYING` (after 10 s) and `PLAYED`
    (after 70% of duration) reports.
  - **State**: Zustand `useQueueStore` with `MinimalSong` projection for
    localStorage persistence (debounced 1 s).

- **Electron shell (`src/electron`)** — Electron 40 + Express 5 with
  internal static server on port 3001 serving the CRA build.
  - **MPRIS** integration on Linux for OS-level media controls (D-Bus
    session bus auto-detected, gracefully disabled when unavailable).
  - **Global media keys** (`MediaPlayPause`, `MediaNextTrack`, etc.)
    registered via Electron `globalShortcut`.
  - **System tray** with now-playing tooltip, show / hide window toggle,
    and play / pause / next / previous controls.
  - **Desktop notifications** on track change.
  - **Auto-updater** via `electron-updater` with GitHub release channel
    (opt-in download prompt, install-on-quit).
  - **Packaging**: `electron-builder` config for AppImage + tar.gz on
    Linux, NSIS + portable + zip on Windows, dmg + zip on macOS (x64
    and arm64). Application icon, product name, app id
    `org.melodee.meloamp`.

- **Build / tooling**
  - CRA 5 (`react-scripts`) with TypeScript 5, ES2020 target,
    `resolveJsonModule`, `isolatedModules`.
  - `react-app` ESLint preset; Jest + React Testing Library.
  - `scripts/build-linux.sh` for one-command Linux packaging.
  - GitHub Actions workflow building and uploading Linux, Windows, and
    macOS artifacts and publishing a GitHub release on `v*` tags.

### Notes
- This is the initial public release; the `package.json` versions
  (`ui@1.2.0` / `electron@1.1.0`) reflect in-development iteration labels;
  from 1.3.0 onward both packages share a single version number.
  that predate this changelog.
- The 80+ commits before `1.0.0` are squashed here; see `git log` for
  the full pre-release history.
