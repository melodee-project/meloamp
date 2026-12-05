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
| `http.ts` | `fetch` transport (bearer, 1 MiB response cap, error envelopes) |
| `routes.ts` | Every `/api/v1` path, from `api/openapi/v1/openapi.json` |
| `wire.ts` | Wire types, field-for-field from the OpenAPI components |
| `capabilities.ts` | The capabilities document |
| `api.ts` | Typed calls — new code calls this, not the transport |
| `view.ts` | Wire → view mappers (`/view` endpoints) |
| `index.ts` | `initMelodee()`: keep the relay's target and bearer in sync |

`../api.ts` is the relay-backed axios transport the not-yet-migrated pages use;
it attaches the device bearer and drops the session on a **401** only. A 403 is a
valid credential without the account role or scope for that endpoint (Melodee
answers 403 for administrator-only routes), so it is reported to the caller and
never signs the user out — doing that turned every dashboard 403 into a fresh
device code.

## Gate

`components/MelodeeGate.tsx` renders Server → Sign in → Ready and mounts the
application only when a credential exists, so no page can fire a request that
would answer 401. `pages/MelodeeSetupPage.tsx` changes the server, re-authenticates
and signs out.

## Migration status

Migrated onto `melodee/api.ts` (no legacy paths):

- `pages/Dashboard.tsx` — catalog lists plus `/stats/listening`.
- `pages/BrowseArtists.tsx`, `BrowseAlbums.tsx`, `BrowseSongs.tsx` — cursor-paged
  `/artists`, `/releases` and `/tracks`, with a Load more control.
- `detailViews/ArtistDetailView.tsx`, `AlbumDetailView.tsx`, `SongDetailView.tsx`
  — `/artists/{id}`, `/releases/{id}`, `/tracks/{id}` and listener state.
- `pages/PlaylistManager.tsx` (list), `pages/HistoryPage.tsx`,
  `pages/RecommendationsPage.tsx`, `pages/ChartsPage.tsx` and
  `components/PlaylistPickerDialog.tsx`.
- Listener actions in `SongCard`, `MiniSongCard`, `AlbumCard`.

`catalogView.ts` maps wire rows onto the cards' existing models. Covers come from
the API's owner-addressable artwork route (`/api/v1/artworks/{owner_kind}/{owner_id}`,
added to the native API for artist, release, track and playlist owners); the
client reaches it through the relay as `/relay/api/v1/artworks/...`. Catalog
counts and sort parameters are still not published, so `Songs` rows show no
artist or release names from a bare `/tracks` row.

Still on the previous API vocabulary (`../api.ts`, `../apiRoutes.ts`):
`PlaylistDetailView`, `SearchPage`, `SearchAdvancedPage`, `FavoritesPage`,
`GenresPage`,
`SmartPlaylistsPage`, `SharesPage`, `RequestsPage`, `AdminUsersPage`,
`ArtistLookupPage`, `PlaybackToolsPage`, `EqualizerPage`, `ThemesPage` and
`PublicSharePage`. Several of those (equalizer presets, themes, playback
backends, requests, admin accounts) have no public CMA equivalent; they need a
product decision rather than a mechanical rewrite.
