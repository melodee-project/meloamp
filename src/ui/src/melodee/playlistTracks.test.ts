import { cleanupApiMock, setupApiMock } from '../test/apiMock';
import { mockPlaylist, mockTrack } from '../test/melodeeFixtures';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { readPlaylists, readPlaylistTracks } from './playlistTracks';

beforeEach(() => setupApiMock());
afterEach(() => cleanupApiMock());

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
});

test('dynamic playback follows opaque evaluation cursors', async () => {
  const relay = setupRelayFetchMock({
    'GET /playlists/p1': (_init, path) =>
      relayJson(200, {
        ...mockPlaylist({ kind: 'dynamic' }),
        entries: [],
        evaluated: path?.includes('cursor=')
          ? { items: [mockTrack({ id: 't2' })] }
          : { items: [mockTrack({ id: 't1' })], nextCursor: 'next' },
      }),
  });
  const result = await readPlaylistTracks('p1');
  expect(result.songs.map((song) => song.id)).toEqual(['t1', 't2']);
  expect(relay.requests[1]?.path).toBe('/relay/api/v1/playlists/p1?limit=100&cursor=next');
});

test('a revision change during evaluation rejects an inconsistent playback snapshot', async () => {
  setupRelayFetchMock({
    'GET /playlists/p1': (_init, path) =>
      relayJson(200, {
        ...mockPlaylist({ kind: 'dynamic', revision: path?.includes('cursor=') ? 2 : 1 }),
        entries: [],
        evaluated: { items: [], nextCursor: 'next' },
      }),
  });
  await expect(readPlaylistTracks('p1')).rejects.toMatchObject({ status: 409, code: 'revision_conflict' });
});

test('repeated evaluation and inventory cursors fail instead of looping', async () => {
  setupRelayFetchMock({
    'GET /playlists/p1': () =>
      relayJson(200, {
        ...mockPlaylist({ kind: 'dynamic' }),
        entries: [],
        evaluated: { items: [], nextCursor: 'same' },
      }),
    'GET /playlists': () => relayJson(200, { items: [], nextCursor: 'same' }),
  });
  await expect(readPlaylistTracks('p1')).rejects.toMatchObject({ code: 'invalid_cursor' });
  await expect(readPlaylists()).rejects.toMatchObject({ code: 'invalid_cursor' });
});
