import { cleanupApiMock, setupApiMock } from '../test/apiMock';
import { mockPlaylist, mockTrack, mockTrackDetail } from '../test/melodeeFixtures';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { readPlaylists, readPlaylistTracks } from './playlistTracks';
import type { WireDynamicPlaylistDefinitionDocument, WirePlaylistEvaluationPage } from './wire';

beforeEach(() => setupApiMock());
afterEach(() => cleanupApiMock());

const definition = (
  overrides: Partial<WireDynamicPlaylistDefinitionDocument> = {},
): WireDynamicPlaylistDefinitionDocument => ({
  schema: 'melodee-dynamic-playlist/1',
  source: { namespace: 'melodee', instance: 'test', id: 'p1' },
  title: 'Smart mix',
  kind: 'dynamic',
  visibility: 'private',
  isActive: true,
  mqlVersion: 'mql/1',
  mqlQuery: 'preference.favorite',
  resultPolicy: { order: 'random', maxTracks: 50 },
  ...overrides,
});

const evaluationPage = (
  overrides: Partial<WirePlaylistEvaluationPage> = {},
): WirePlaylistEvaluationPage => ({
  evaluationId: 'eval-1',
  evaluatedAtMillis: 1,
  expiresAtMillis: 2,
  mode: 'explicit',
  appliedPolicy: { order: 'random', maxTracks: 50 },
  resultCount: 2,
  hasMoreMatches: true,
  knownDurationMillis: 0,
  unknownDurationCount: 0,
  items: [
    { occurrenceId: 'occ-1', ordinal: 1, trackId: 't1', title: 'First', available: true },
  ],
  nextCursor: 'next',
  sourcePlaylistId: 'p1',
  revision: 1,
  draftDigest: null,
  ...overrides,
});

test('static playback preserves duplicate entries and skips unavailable tracks', async () => {
  setupRelayFetchMock({
    'GET /playlists/p1': () =>
      relayJson(200, {
        ...mockPlaylist(),
        entries: [
          { id: 'e1', trackId: 't1', title: 'First', available: true },
          { id: 'e2', trackId: 't1', title: 'Repeated', available: true },
          { id: 'e3', trackId: 't2', title: 'Unavailable', available: false },
        ],
      }),
  });
  const result = await readPlaylistTracks('p1');
  expect(result.songs.map((song) => [song.id, song.title])).toEqual([
    ['t1', 'First'],
    ['t1', 'Repeated'],
  ]);
  expect(result.evaluation).toBeNull();
  expect(result.resultPolicyRequired).toBe(false);
});

test('a policy-backed dynamic playlist starts a bounded evaluation and follows its cursors', async () => {
  const relay = setupRelayFetchMock({
    'GET /playlists/p1': () => relayJson(200, { ...mockPlaylist({ kind: 'dynamic' }), entries: [] }),
    'GET /playlists/p1/definition': () => relayJson(200, definition()),
    'POST /playlists/p1/evaluations': () => relayJson(201, evaluationPage()),
    'GET /playlist-evaluations/eval-1': (_init, path) =>
      relayJson(
        200,
        path?.includes('cursor=next')
          ? evaluationPage({
            items: [{ occurrenceId: 'occ-2', ordinal: 2, trackId: 't2', title: 'Second', available: true }],
            nextCursor: null,
            hasMoreMatches: false,
          })
          : evaluationPage(),
      ),
  });

  const result = await readPlaylistTracks('p1');

  expect(result.songs.map((song) => song.id)).toEqual(['t1', 't2']);
  expect(result.evaluation?.items).toHaveLength(2);
  expect(result.resultPolicyRequired).toBe(false);

  const evaluationPost = relay.requests.find((request) => request.path.endsWith('/playlists/p1/evaluations'));
  expect(evaluationPost?.method).toBe('POST');
  expect(evaluationPost?.body).toEqual({ revision: 1, mode: 'explicit', pageSize: 100 });
  expect(relay.requests.some((request) => request.path.includes('/playlist-evaluations/eval-1?pageSize=100&cursor=next'))).toBe(true);
});

test('a dynamic evaluation row addresses the Release cover, not the Track placeholder', async () => {
  setupRelayFetchMock({
    'GET /playlists/p1': () => relayJson(200, { ...mockPlaylist({ kind: 'dynamic' }), entries: [] }),
    'GET /playlists/p1/definition': () => relayJson(200, definition()),
    'POST /playlists/p1/evaluations': () =>
      relayJson(201, evaluationPage({ nextCursor: null, hasMoreMatches: false })),
    'GET /tracks/t1': () => relayJson(200, mockTrackDetail({ id: 't1', title: 'First' })),
  });

  const result = await readPlaylistTracks('p1');

  expect(result.songs[0].imageUrl).toBe('/relay/api/v1/artworks/release/release-1');
  expect(result.songs[0].album).toMatchObject({ id: 'release-1', name: 'Test Album' });
  expect(result.songs[0].artist).toMatchObject({ id: 'artist-1', name: 'Test Artist' });
});

test('a static playlist row addresses the Release cover, not the Track placeholder', async () => {
  setupRelayFetchMock({
    'GET /playlists/p1': () =>
      relayJson(200, {
        ...mockPlaylist(),
        entries: [{ id: 'e1', trackId: 'track-1', title: 'First', available: true }],
      }),
  });

  const result = await readPlaylistTracks('p1');

  expect(result.songs[0].imageUrl).toBe('/relay/api/v1/artworks/release/release-1');
  expect(result.songs[0].album).toMatchObject({ id: 'release-1', name: 'Test Album' });
});

test('a legacy null-policy playlist opens from its embedded evaluation and reports the missing policy', async () => {
  setupRelayFetchMock({
    'GET /playlists/p1': () =>
      relayJson(200, {
        ...mockPlaylist({ id: 'p1', kind: 'dynamic' }),
        entries: [],
        evaluated: { items: [mockTrack({ id: 'legacy-1', title: 'Legacy track' })], nextCursor: null },
      }),
    'GET /playlists/p1/definition': () =>
      relayJson(409, {
        error: { code: 'result_policy_required', message: 'This playlist needs a result policy.' },
      }),
  });

  const result = await readPlaylistTracks('p1');

  expect(result.songs.map((song) => song.title)).toEqual(['Legacy track']);
  expect(result.evaluation).toBeNull();
  expect(result.resultPolicyRequired).toBe(true);
});

test('a 409 result_policy_required is reported instead of failing the page', async () => {
  setupRelayFetchMock({
    'GET /playlists/p1': () => relayJson(200, { ...mockPlaylist({ kind: 'dynamic' }), entries: [] }),
    'POST /playlists/p1/evaluations': () =>
      relayJson(409, {
        error: { code: 'result_policy_required', message: 'This playlist needs a result policy.' },
      }),
  });

  const result = await readPlaylistTracks('p1');

  expect(result.resultPolicyRequired).toBe(true);
  expect(result.songs).toEqual([]);
});

test('a repeated evaluation cursor fails instead of looping', async () => {
  setupRelayFetchMock({
    'GET /playlists/p1': () => relayJson(200, { ...mockPlaylist({ kind: 'dynamic' }), entries: [] }),
    'GET /playlists/p1/definition': () => relayJson(200, definition()),
    'POST /playlists/p1/evaluations': () => relayJson(201, evaluationPage({ nextCursor: 'same' })),
    'GET /playlist-evaluations/eval-1': () => relayJson(200, evaluationPage({ nextCursor: 'same' })),
  });
  await expect(readPlaylistTracks('p1')).rejects.toMatchObject({ code: 'invalid_cursor' });
});

test('a revision change during a legacy evaluation rejects an inconsistent snapshot', async () => {
  setupRelayFetchMock({
    'GET /playlists/p1': (_init, path) =>
      relayJson(200, {
        ...mockPlaylist({ id: 'p1', kind: 'dynamic', revision: path?.includes('cursor=') ? 2 : 1 }),
        entries: [],
        evaluated: { items: [], nextCursor: 'next' },
      }),
  });
  await expect(readPlaylistTracks('p1')).rejects.toMatchObject({ status: 409, code: 'revision_conflict' });
});

test('repeated inventory cursors fail instead of looping', async () => {
  setupRelayFetchMock({
    'GET /playlists': () => relayJson(200, { items: [], nextCursor: 'same' }),
  });
  await expect(readPlaylists()).rejects.toMatchObject({ code: 'invalid_cursor' });
});
