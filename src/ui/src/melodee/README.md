# Melodee connection layer

Everything MeloAmp needs to talk to one Melodee server: where the relay lives,
how a device signs in, how the credential reaches the relay, and the typed
surface for the API. Pages consume this; nothing here renders UI except the gate.

## The one door

```
renderer ──/relay/api/v1/...──▶ loopback relay ──https──▶ Melodee server
             (same origin)         (Electron shell /
                                    `vite dev` plugin)
```

The renderer never contacts the server directly and never sends a cross-origin
request. `relay.ts` is the single definition of the relay's address.

| Route | Purpose |
| --- | --- |
| `GET/POST /relay/configure` | Which Melodee base URL the relay forwards to (`GET` for diagnostics) |
| `PUT/DELETE /relay/session` | Hand the bearer to the relay / withdraw it — this is what authenticates `<audio>`, which cannot send headers |
| `GET /relay/session` | Whether the relay currently holds a credential (for diagnostics) |
| `/relay/api/v1/*` | Everything else, forwarded verbatim after a path rewrite |

The relay refuses non-loopback plain-HTTP targets, cloud metadata addresses,
credentials in the URL, cross-origin requests, and does not forward cookies. It
answers with the Melodee error envelope so the renderer has one error path.
Replies use plain `http.ServerResponse` methods so the same router runs under the
Electron Express server and under Vite.

## Sign-in (OAuth 2.0 Device Authorization Grant)

`session.ts` is the state machine. MeloAmp never sees a password.

```
startSignIn() ──▶ POST /auth/device/code ──▶ userCode + verificationUri
        poll /auth/device/token  (authorization_pending | slow_down)
        approved ──▶ bearer + expiry stored ──▶ notify() ──▶ relay
```

- Storage: `melodee.serverUrl` (localStorage), `melodee.deviceToken` +
  `melodee.tokenExpiresAtMillis` (localStorage), the in-flight device code
  (sessionStorage) so a window reload resumes polling instead of issuing a
  second code.
- Every state change dispatches `SESSION_CHANGED_EVENT`. Read state through the
  accessors **in a subscriber callback** — reading `getChallenge()` only during
  render misses updates that leave the stage unchanged.
- Melodee reports a still-pending grant as an OAuth error body
  (`{"error":{"code":"authorization_pending"}}`), and an error envelope carries
  `error.code`, never `error.error`.

## Modules

| File | Role |
| --- | --- |
| `relay.ts` | Relay address + control paths |
| `server.ts` | Configured server, capabilities probe, relay target sync |
| `session.ts` | Device flow, credential storage, session events, sign-out |
| `http.ts` | `fetch` transport (bearer, 8 MiB response cap, error envelopes) |
| `routes.ts` | Every `/api/v1` path, from `api/openapi/v1/openapi.json` |
| `wire.ts` | Wire types, field-for-field from the OpenAPI components |
| `capabilities.ts` | The capabilities document |
| `api.ts` | Typed calls — new code calls this, not the transport |
| `view.ts` | Wire → card/queue mappers used by the shared components |
| `catalogView.ts` | Wire → `Album`/`Artist`/`Song` card models |
| `trackDetails.ts` | Bounded, cached `GET /tracks/{id}` enrichment for bare rows |
| `libraryDetails.ts` | Bounded Release/Artist resolution for id-only lists |
| `playlistTracks.ts` | Static playback plus bounded dynamic evaluations |
| `contract.test.ts` | Contract guard: wire shapes, routes and query enums |
| `index.ts` | `initMelodee()`: keep the relay's target and bearer in sync |

`http.ts` attaches the device bearer and Melodee answers **401** for a refused
credential vs **403** for a valid credential without the account role or scope.
A 403 is reported to the caller and never signs the user out — doing that turned
every dashboard 403 into a fresh device code.

## Gate

`components/MelodeeGate.tsx` renders Server → Sign in → Ready and mounts the
application only when a credential exists, so no page can fire a request that
would answer 401. `pages/MelodeeSetupPage.tsx` changes the server, re-authenticates
and signs out.

## Native API coverage

All application screens use `melodee/api.ts`. The retired route table and the
axios compatibility transport (`../api.ts`, `usePaginatedList`) have been
removed, and the contract tests reject screen imports of them, raw `fetch` calls,
and axios.

- Catalog, search and genres use `/artists`, `/releases`, `/tracks`, `/search`
  and `/genres`, with wire-to-card conversion in `catalogView.ts`.
- Artist, release and track details read the caller's nested `listenerState` and
  mutate favorite, rating, dislike and pin through the matching native routes.
- Random play reads `/tracks/random`, which returns a bounded uniformly random
  selection of Tracks eligible for automatic playback (playable asset, excluded
  genres, disliked policy). The client does not sample; it queues the rows.
- My Library reads `/favorites` for Track likes, `/ratings/tracks` for Rated and
  Top Rated (Top Rated asks for `minRating=4`), and `/mql/execute` only for
  Track dislikes (Melodee publishes no dislikes list). The Albums and Artists
  tabs read `/ratings/releases`, `/ratings/artists` and `/favorites/artists`;
  the API has no Release-favorites or dislike list, so those pages use the ids
  in `/user-state/export` and resolve each one through the Release/Artist detail
  endpoint with the bounded, cached helpers in `libraryDetails.ts`. Its **Play
  Statistics** and **My Statistics** cards read `/stats/listening` and the
  portable document, which is also the only source for Release-favorites,
  dislikes and pins. The Track list endpoints publish bare summaries, so My
  Library resolves each row's primary Artist and Release through
  `GET /tracks/{id}` (`trackDetails.ts`) instead of rendering "Unknown Artist".
  A membership carries no Release year, so each card's year comes from a
  bounded, session-cached `GET /releases/{id}` read. Advanced Search uses
  native MQL validation and execution, including continuation cursors.
- Playlists use native details, entry IDs, revisions, order and import calls.
  Static playlists preserve repeated Tracks. A policy-backed dynamic playlist
  starts a bounded `POST /playlists/{id}/evaluations` session and follows every
  evaluation cursor before playback or export; a legacy null-policy definition
  opens from its embedded result and is guided to add a `resultPolicy`. Smart
  Playlists manage `/playlists/definitions`, preview unsaved drafts through
  `/playlists/preview`, activate/retire through `/playlists/{id}/active`, and
  expose the revision-guarded community-rating consent. Playlist detail,
  evaluation and legacy rows publish only bare Track summaries, and Melodee
  registers cover art on the Release, so every row is resolved through the same
  bounded, session-cached `trackDetails.ts` read as My Library; otherwise each
  row and each queued song would address `/artworks/track/{id}` and render the
  built-in "Not Found" placeholder.
- Analytics reads timestamp ranges and millisecond totals from `/stats/listening`.
  The dashboard reads `/stats/catalog` for the instance-wide card totals (active
  Artists, Releases and Tracks, the sum of preferred durations, and the count of
  qualified live plays across every account) and `/user-state/export` for the
  **Pinned** Artists and Releases section. The instance cards honor the
  `showCatalogStats` listener setting.
- Release summaries carry only `{id, title, kind, classification, originalYear,
  revision, mainArtist}`; Track summaries carry no Release position, and a
  Release detail's Track references are `{id, title}`. Cards therefore hide an
  unknown count/duration (`-1`/empty) instead of showing `0 tracks`, `#0` or
  `--:--`. A Release detail derives its count from `tracks.length` and reads
  the Release's own favorite/rating from its `listenerState`. Each membership is
  only `{id, title}`, so per-Track duration and favorite/rating come from a
  bounded (max 6), abort-aware, session-cached `GET /tracks/{id}` pass
  (`trackDetailsFor`); a failed detail leaves only that row's duration and
  listener state unknown.
- Shares use native target kinds, expiry days and revocation. Share tokens are
  shown only at creation, are never persisted, and cannot be reconstructed from
  inventory rows. The copied link is the server's headless public-share API
  URL; **Open in MeloAmp** opens the local recipient player. Public playback
  stays in the share's scope and does not receive the account bearer or enter
  the private queue.
- Themes come from `themes/registry.ts`. Equalizer gains use `settings.ts` and
  update the player's Web Audio graph; named presets are stored locally.

Artist, release and track details expose the authenticated caller's favorite,
rating, dislike and pin facts in their nested `listenerState`, and each detail
page mutates them through the matching native routes. Artist pages display
verified Artist Relationships from `GET /artists/{id}/relationships` (members,
founders, side projects, collaborators and successors), with retired related
artists marked and non-navigable. My Library implements the liked, disliked, top
rated and rated filters for Tracks, Releases and Artists. Settings exposes the
portable listener-state export/import and unresolved-reference workflows. The
client still does not offer a music-request workflow, external artist-lookup
search, a remote playback-backend API, server theme packs or an equalizer-preset
API. Account administration and playlist artwork are managed in the Melodee web
administration interface; device sign-ins do not bypass interactive
authorization requirements.

## Artwork caching

Artwork uses stable relay URLs and Electron's persistent Chromium HTTP cache.
While a response is fresh under the server's `Cache-Control` policy, Chromium
reuses its bytes without contacting the relay or Melodee, including after an app
restart on the same shell origin. Once stale, it sends `If-None-Match`; a `304`
reuses the stored bytes, while a changed ETag and `200` replace them. MeloAmp
preserves `ETag`, `Last-Modified`, `Cache-Control`, `Date`, `Age`, `Expires` and
`Vary` through the relay. Explicit reload cache directives are forwarded too.

Melodee's current owner artwork routes advertise a five-minute freshness window;
revision-addressed public variants can be immutable. The client honors the
server's policy, including `private, no-store` for private playlist artwork.
List covers lazy-load as they approach the viewport and decode asynchronously.

`cd src/electron && yarn test:cache` launches the installed Electron runtime with
an isolated temporary profile and fixture server. It checks persistent cache hits
across restarts, ETag revalidation without re-downloading the image, changed
artwork, and `no-store`. On Linux it uses the headless Ozone platform; Electron's
system libraries must be installed. Ordinary `yarn test` and the Electron
precheck run the relay's pure Node regression tests without a display server.
